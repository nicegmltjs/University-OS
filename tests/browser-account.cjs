// Actual Chromium/WebKit + bundled Supabase SDK; Auth/REST/Edge HTTP is stubbed locally.
// Live Supabase, email delivery, gateway config and physical phones are separate release gates.
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.UOS_TEST_URL || 'http://127.0.0.1:8765';
const api = 'https://uos-test.supabase.co';
const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002';
const empty = () => ({ settings: { semester:'',start:'',end:'',theme:'sage',dark:false }, courses:[],tasks:[],journals:[],materials:[] });
const token = id => [Buffer.from(JSON.stringify({ alg:'HS256',typ:'JWT' })).toString('base64url'),Buffer.from(JSON.stringify({sub:id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600,iat:Math.floor(Date.now()/1000),iss:api+'/auth/v1'})).toString('base64url'),'test-signature'].join('.');
const identify = bearer => { try { return JSON.parse(Buffer.from((bearer||'').replace(/^Bearer /,'').split('.')[1],'base64url')).sub; } catch { return null; } };
async function suite(engine, name) {
 const browser = await engine.launch({headless:true});
 const context = await browser.newContext({viewport:{width:390,height:844}});
 const page = await context.newPage(), errors = [], writes = [], deleted = [], passwordUpdates = [];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>dialog.accept());
 const users = new Map([[A,{id:A,email:'a@example.test'}],[B,{id:B,email:'b@example.test'}]]);
 const spaces = new Map(), versions = new Map();let sequence=0,failWrite=false,delayWrite=false,releaseWrite,failDeletion=false;
 const session = id => ({access_token:token(id),refresh_token:'refresh-'+id,expires_in:3600,token_type:'bearer',user:{...users.get(id),aud:'authenticated',role:'authenticated'}});
 await context.route(base+'/config.js',route=>route.fulfill({contentType:'text/javascript',body:`window.UNIVERSITY_OS_CONFIG={supabaseUrl:${JSON.stringify(api)},supabaseAnonKey:'test-public-key',paymentEnabled:false};`}));
 await context.route(api+'/**',async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method();
  const body=req.postData()?JSON.parse(req.postData()):{};const id=identify(req.headers().authorization);
  const reply=(status,data)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data),headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
  if(method==='OPTIONS')return reply(200,{});
  if(url.pathname==='/auth/v1/token'){
   const found=[...users.values()].find(u=>u.email===body.email);
   return found&&body.password==='password123'?reply(200,session(found.id)):reply(400,{msg:'Invalid credentials'});
  }
  if(url.pathname==='/auth/v1/user'&&method==='PUT'){passwordUpdates.push(body.password);return reply(200,users.get(id));}
  if(url.pathname==='/auth/v1/user')return users.has(id)?reply(200,users.get(id)):reply(401,{msg:'User missing'});
  if(url.pathname==='/auth/v1/logout')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*'}});
  if(url.pathname==='/auth/v1/recover')return reply(200,{});
  if(url.pathname==='/rest/v1/entitlements')return reply(200,[]);
  if(url.pathname==='/rest/v1/workspaces'){
   if(method==='GET')return reply(200,spaces.has(id)?[{data:spaces.get(id),updated_at:versions.get(id)}]:[]);
   writes.push({method,id,body});
   if(delayWrite){delayWrite=false;await new Promise(resolve=>releaseWrite=resolve);}
   if(failWrite){failWrite=false;return reply(503,{message:'Temporary failure',code:'test'});}
   if(method==='PATCH'&&url.searchParams.get('updated_at')!=='eq.'+versions.get(id))return reply(200,[]);
   if(method==='POST'&&spaces.has(id))return reply(409,{message:'duplicate',code:'23505'});
   if(method==='DELETE'){spaces.delete(id);versions.delete(id);return reply(200,[{user_id:id}]);}
   spaces.set(id,body.data);versions.set(id,'2026-11-30T00:00:'+String(++sequence).padStart(2,'0')+'.000000+00:00');
   return reply(200,[{updated_at:versions.get(id)}]);
  }
  if(url.pathname==='/functions/v1/delete-account'){
   if(failDeletion||body.password!=='password123'||body.confirmation!=='계정 삭제')return reply(403,{error:'Verification failed'});
   deleted.push(id);users.delete(id);spaces.delete(id);versions.delete(id);return reply(200,{deleted:true});
  }
  throw Error('Unexpected API request '+method+' '+url.pathname);
 });
 const nav = async section=>{await page.locator(`[data-page="${section}"]`).first().click();};
 const login = async email=>{await page.locator('#email').fill(email);await page.locator('#password').fill('password123');await page.locator('#authform button[type="submit"]').click();await page.locator('#app').waitFor({state:'visible'});};
 const submitTask = async title=>{await page.locator('#taskForm [name="title"]').fill(title);await page.locator('#taskForm [name="date"]').fill('2027-03-15');await page.locator('#taskForm button:not([type]),#taskForm button[type="submit"]').first().click();};
 const saved = ()=>page.waitForFunction(()=>document.querySelector('#syncStatus')?.dataset.state==='saved');
 try{
  await page.goto(base);await login('a@example.test');
  for(const width of [320,390,768,1280]){
   await page.setViewportSize({width,height:844});
   for(const section of ['home','courses','tasks','journals','materials','calendar','settings','plans']){
    await nav(section);
    const size=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
    assert.ok(size[0]<=size[1]+1,`${name}: ${section} page overflow at ${width}: ${size}`);
   }
  }
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator('#checkout').isDisabled(),true);
  await nav('tasks');await submitTask('Account A task');await saved();
  assert.equal(spaces.get(A).tasks.length,1);
  await page.reload();await page.locator('#app').waitFor({state:'visible'});await nav('tasks');
  assert.equal(await page.getByText('Account A task',{exact:true}).count(),1);
  // Failed creates retain input and rollback the local collection before retry.
  failWrite=true;await submitTask('Retry this draft');
  await page.waitForFunction(()=>document.querySelector('#syncStatus').dataset.state==='error');
  assert.equal(await page.locator('#taskForm [name="title"]').inputValue(),'Retry this draft');
  assert.equal(spaces.get(A).tasks.length,1);
  await page.locator('#taskForm button:not([type]),#taskForm button[type="submit"]').first().click();await saved();assert.equal(spaces.get(A).tasks.length,2);
  // Freeze other UI mutations while one save is in flight.
  delayWrite=true;await submitTask('Slow save');await page.waitForFunction(()=>document.querySelector('#syncStatus').dataset.state==='saving');
  await nav('settings');assert.equal(await page.locator('#taskForm').count(),1);
  releaseWrite();await saved();assert.equal(spaces.get(A).tasks.length,3);
  // Offline edits are never reported saved and the draft remains retryable.
  await context.setOffline(true);await submitTask('Offline draft');
  assert.equal(await page.locator('#taskForm [name="title"]').inputValue(),'Offline draft');
  assert.equal(spaces.get(A).tasks.length,3);await context.setOffline(false);
  await page.locator('#taskForm button:not([type]),#taskForm button[type="submit"]').first().click();await saved();
  // Remote version change must block a stale save (including subsequent attempts).
  versions.set(A,'2099-01-01T00:00:00+00:00');await submitTask('Conflict draft');
  await page.locator('#reloadCloud').waitFor({state:'visible'});const writesAtConflict=writes.length;
  await page.locator('#taskForm button:not([type]),#taskForm button[type="submit"]').first().click();
  assert.equal(writes.length,writesAtConflict);assert.equal(await page.locator('#taskForm [name="title"]').inputValue(),'Conflict draft');
  await page.locator('#reloadCloud').click();await page.locator('#app').waitFor({state:'visible'});
  const otherTab=await context.newPage();await otherTab.goto(base);await otherTab.locator('#app').waitFor({state:'visible'});
  await page.bringToFront();await page.locator('#logout').click();await page.locator('#authform').waitFor({state:'visible'});
  await otherTab.bringToFront();await otherTab.locator('#authform').waitFor({state:'visible'});assert.equal(await otherTab.locator('#content').textContent(),'');
  assert.equal(await page.locator('#content').textContent(),'');
  await page.bringToFront();await login('b@example.test');await otherTab.bringToFront();await otherTab.locator('#app').waitFor({state:'visible'});assert.equal(await otherTab.getByText('Account A task',{exact:true}).count(),0);await otherTab.close();await page.bringToFront();await nav('tasks');assert.equal(await page.getByText('Account A task',{exact:true}).count(),0);
  await submitTask('Account B task');await saved();assert.equal(spaces.get(B).tasks.length,1);
  await page.locator('#logout').click();await login('a@example.test');await nav('settings');
  // Validate deletion failure, explicit confirmation, cancel and successful logout.
  await page.locator('#deleteaccount').click();assert.equal(await page.locator('#deleteDialog').isVisible(),true);
  const width=await page.locator('#deleteDialog').evaluate(el=>el.getBoundingClientRect().width);assert.ok(width<=390);
  await page.locator('#deletePassword').fill('wrong');await page.locator('#deleteConfirmation').fill('계정 삭제');await page.locator('#confirmDelete').click();
  await page.waitForFunction(()=>document.querySelector('#deleteMessage').textContent.includes('삭제하지 못했습니다'));
  assert.ok(spaces.has(A));assert.equal(await page.locator('#deletePassword').inputValue(),'');
  await page.locator('#cancelDelete').click();await page.locator('#deleteaccount').click();
  assert.equal(await page.locator('#deleteConfirmation').inputValue(),'');
  await page.locator('#deletePassword').fill('password123');await page.locator('#deleteConfirmation').fill('계정 삭제');await page.locator('#confirmDelete').click();
  await page.locator('#authform').waitFor({state:'visible'});assert.match(await page.locator('#message').textContent(),/삭제되었습니다/);assert.deepEqual(deleted,[A]);assert.equal(spaces.has(A),false);assert.ok(spaces.has(B));
  await page.reload();await page.locator('#authform').waitFor({state:'visible'});
  // Password recovery must not enter the ordinary app before showing its form.
  await page.goto('about:blank');
  await page.goto(base+'/#access_token='+token(B)+'&refresh_token=recovery&expires_in=3600&token_type=bearer&type=recovery');
  await page.locator('#recoveryForm').waitFor({state:'visible'});assert.equal(await page.locator('#app').isVisible(),false);
  await page.locator('#recoveryPassword').fill('newpassword123');await page.locator('#recoveryConfirm').fill('different123');await page.locator('#recoveryForm button').click();
  assert.match(await page.locator('#message').textContent(),/동일/);
  await page.locator('#recoveryConfirm').fill('newpassword123');await page.locator('#recoveryForm button').click();
  await page.locator('#authform').waitFor({state:'visible'});assert.match(await page.locator('#message').textContent(),/변경되었습니다/);assert.deepEqual(passwordUpdates,['newpassword123']);
  // Malformed stored data must be refused, never replaced with an empty workspace.
  spaces.set(B,{courses:[]});await page.locator('#email').fill('b@example.test');await page.locator('#password').fill('password123');await page.locator('#authform button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('설정 데이터'));
  assert.deepEqual(spaces.get(B),{courses:[]});
  assert.deepEqual(errors,[]);
  fs.mkdirSync('test-results',{recursive:true});
  console.log(`${name} passed: all-view responsive layout, real SDK login/persistence, retries/offline/conflicts, account isolation, deletion UI, recovery, invalid cloud data`);
 }catch(error){fs.mkdirSync('test-results',{recursive:true});await page.screenshot({path:`test-results/${name}-failure.png`,fullPage:true});throw error;}
 finally{await context.close();await browser.close();}
}
(async()=>{if(process.env.UOS_BROWSER!=='webkit')await suite(chromium,'chromium');if(process.env.UOS_BROWSER!=='chromium')await suite(webkit,'webkit');})().catch(error=>{console.error(error);process.exitCode=1;});
