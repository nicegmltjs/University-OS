const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
const start=source.indexOf('let writeQueue=Promise.resolve()');
const end=source.indexOf('const limits=',start);
assert.ok(start>=0&&end>start,'Cloud persistence function must exist');
const code=source.slice(start,end)+'\nthis.persist=persist;this.setVersion=x=>{cloudVersion=x};';
function harness(write){
 const calls=[],alerts=[];
 const ctx={sessionEpoch:0,saveFailed:false,dirty:false,navigator:{onLine:true},$:()=>null,validateBackupFile:()=>{},Promise,structuredClone,workspace:{tasks:[]},user:{id:'owner-A'},alert:x=>alerts.push(x),
 supa:{from:table=>{assert.equal(table,'workspaces');const query=(method,payload)=>{
 const filters={};return {eq(k,v){filters[k]=v;return this;},select(columns){assert.equal(columns,'updated_at');return this;},async maybeSingle(){calls.push({method,payload,filters});return write(calls.length);}};
 };return {insert:p=>query('insert',p),update:p=>query('update',p)};}}};
 vm.createContext(ctx);vm.runInContext(code,ctx);return {ctx,calls,alerts};
}
const success=n=>({data:{updated_at:'v'+n},error:null});
test('cloud persistence snapshots data and chains server versions',async()=>{
 let release;const wait=new Promise(r=>{release=r});
 const h=harness(async n=>{await wait;return success(n)});
 const first=h.ctx.persist();h.ctx.workspace.tasks.push({id:'later'});const second=h.ctx.persist();release();
 assert.equal(await first,true);assert.equal(await second,true);assert.equal(h.calls.length,2);
 assert.equal(h.calls[0].method,'insert');assert.equal(h.calls[0].payload.user_id,'owner-A');
 assert.equal(h.calls[0].payload.data.tasks.length,0);assert.equal(h.calls[1].payload.data.tasks.length,1);
 assert.equal(h.calls[1].method,'update');assert.equal(h.calls[1].filters.user_id,'owner-A');assert.equal(h.calls[1].filters.updated_at,'v1');
});
test('failed cloud write does not block subsequent saves',async()=>{
 const h=harness(async n=>n===1?{error:new Error('network')}:success(n));
 assert.equal(await h.ctx.persist(),false);assert.equal(await h.ctx.persist(),true);assert.equal(h.calls.length,2);
});
test('conflict never advances the version or falls back to insert',async()=>{
 const h=harness(async()=>({data:null,error:null}));h.ctx.setVersion('original');
 assert.equal(await h.ctx.persist(),false);assert.equal(await h.ctx.persist(),false);
 assert.equal(h.calls.length,1);for(const c of h.calls){assert.equal(c.method,'update');assert.equal(c.filters.updated_at,'original');}
 assert.equal(h.alerts.length,2);
});
test('unauthenticated save is rejected',async()=>{
 const h=harness(async n=>success(n));h.ctx.user=null;
 assert.equal(await h.ctx.persist(),false);assert.equal(h.calls.length,0);
});
