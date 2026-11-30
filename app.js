import {createClient} from "@supabase/supabase-js";
const cfg=window.UNIVERSITY_OS_CONFIG||{};
const $=id=>document.getElementById(id);
const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const defaults=()=>({settings:{semester:"",start:"",end:"",theme:"sage",dark:false},courses:[],tasks:[],journals:[],materials:[]});
const caps={journals:20};
let supa=null,user=null,plan="free",planExpiresAt=null,workspace=defaults(),page="home",busy=false,editing=null,journalQuery="",materialQuery="";
const isPro=()=>plan==="pro"&&!!planExpiresAt&&new Date(planExpiresAt)>new Date();
const uid=()=>crypto.randomUUID();
const cur=()=>new Date().toLocaleDateString("sv-SE");
function message(text,type="error"){const el=$("message");if(el){el.textContent=text;el.className=type;}}
function authView(){const ready=!!(cfg.supabaseUrl&&cfg.supabaseAnonKey);
 $("app").classList.add("hidden");$("auth").classList.remove("hidden");
 $("auth").innerHTML='<div class="card"><h1>✳ University OS</h1><p class="muted">나만의 대학 생활을 한곳에서 관리하세요.</p>'+(ready?'<form id="authform"><label class="field">이메일<input id="email" type="email" required autocomplete="email"></label><label class="field">비밀번호<input id="password" type="password" minlength="6" required autocomplete="current-password"></label><div class="actions"><button class="btn" type="submit" value="login">로그인</button><button class="btn alt" type="button" id="signup">회원가입</button><button class="btn alt" type="button" id="resetPassword">비밀번호 재설정</button></div></form><p class="muted">회원가입 시 이메일 확인이 필요할 수 있습니다.</p>':'<p class="notice">아직 서비스 설정이 완료되지 않았습니다. 운영자가 Supabase 연결 정보를 등록하면 회원가입과 로그인을 이용할 수 있습니다.</p>')+'<p id="message" aria-live="polite"></p></div>';
 if(authNotice)message(authNotice,"success");
 if(!ready)return;
 $("authform").onsubmit=async e=>{e.preventDefault();await authenticate(false);};
 $("signup").onclick=()=>authenticate(true);
 $("resetPassword").onclick=async()=>{if(authBusy)return;const email=$("email").value.trim();if(!email||!$("email").checkValidity()){message("올바른 이메일 주소를 먼저 입력해 주세요.");return;}authBusy=true;const button=$("resetPassword");button.disabled=true;try{const {error}=await supa.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});if(error)throw error;message("계정이 있다면 비밀번호 재설정 안내 메일이 발송됩니다.","success");}catch(err){message("메일 발송 실패: "+err.message);}finally{authBusy=false;button.disabled=false;}};
}
let authBusy=false,sessionEpoch=0,accountTransition=false,recovering=false,authNotice='';
let uiQueue=Promise.resolve(),uiBusy=false,saveFailed=false,dirty=false;
function formDrafts(){return [...document.querySelectorAll('#content form')].map(form=>({id:form.id,fields:[...form.elements].filter(x=>x.name).map(x=>({name:x.name,value:x.value,checked:x.checked}))}));}
function restoreDrafts(drafts){for(const draft of drafts){const form=$(draft.id);if(!form)continue;for(const field of draft.fields){const el=form.elements.namedItem(field.name);if(!el)continue;el.value=field.value;if(el.type==='checkbox')el.checked=field.checked;}}const body=$('journalBody');if(body&&$('journalPreview'))$('journalPreview').innerHTML=previewMarkdown(body.value);}
function runUI(fn){
 if(uiBusy||accountTransition)return Promise.resolve();
 const drafts=formDrafts(),epoch=sessionEpoch;uiBusy=true;saveFailed=false;
 uiQueue=(async()=>{try{const result=fn();$('content').inert=true;$('app').setAttribute('aria-busy','true');await result;if(saveFailed&&epoch===sessionEpoch)restoreDrafts(drafts);}catch(err){alert('작업 실패: '+err.message);if(epoch===sessionEpoch)restoreDrafts(drafts);}finally{uiBusy=false;$('content').inert=false;$('app').removeAttribute('aria-busy');}})();
 return uiQueue;
}
function clearAccount(){
 user=null;workspace=defaults();plan='free';planExpiresAt=null;cloudVersion=null;editing=null;page='home';
 selectedJournalCourse=null;selectedMaterialCourse=null;journalFormOpen=false;materialFormOpen=false;
 journalQuery='';materialQuery='';monthOffset=0;newTaskKind='task';newTaskDate=null;
 dirty=false;saveFailed=false;cloudConflict=false;syncState='idle';
 $('deleteDialog').close();$('deleteForm').reset();$('deleteMessage').textContent='';
 $('content').replaceChildren();$('nav').replaceChildren();document.body.removeAttribute('data-theme');document.body.removeAttribute('data-dark');
}
async function authenticate(create){
 if(authBusy)return;
 authNotice='';
 const email=$('email').value.trim(),password=$('password').value;
 if(!$('email').checkValidity()||password.length<(create?8:6)){message('이메일과 '+(create?'8':'6')+'자 이상 비밀번호를 입력해 주세요.');return;}
 authBusy=true;const buttons=[...$('authform').querySelectorAll('button')];buttons.forEach(x=>x.disabled=true);
 try{const {data,error}=create?await supa.auth.signUp({email,password}):await supa.auth.signInWithPassword({email,password});
 if(error)throw error;
 if(create&&!data.session)message('가입 요청이 접수되었습니다. 이메일 인증 메일을 확인해 주세요.','success');
 }catch(err){message('인증 실패: '+err.message);}finally{authBusy=false;buttons.forEach(x=>x.disabled=false);}
}
function showRecovery(){
 $('app').classList.add('hidden');$('auth').classList.remove('hidden');
 $('auth').innerHTML='<div class="card"><h1>비밀번호 변경</h1><form id="recoveryForm"><label class="field">새 비밀번호<input id="recoveryPassword" type="password" minlength="8" autocomplete="new-password" required></label><label class="field">새 비밀번호 확인<input id="recoveryConfirm" type="password" minlength="8" autocomplete="new-password" required></label><button class="btn">비밀번호 변경</button></form><p id="message" aria-live="polite"></p></div>';
 $('recoveryForm').onsubmit=async e=>{e.preventDefault();if(authBusy)return;const pwd=$('recoveryPassword').value;
 if(pwd.length<8||pwd!==$('recoveryConfirm').value){message('8자 이상의 비밀번호를 동일하게 입력해 주세요.');return;}
 authBusy=true;const button=e.target.querySelector('button');button.disabled=true;
 try{const {error}=await supa.auth.updateUser({password:pwd});if(error)throw error;
 const result=await supa.auth.signOut({scope:'local'});if(result.error)throw result.error;
 recovering=false;authNotice='비밀번호가 변경되었습니다. 다시 로그인해 주세요.';authView();
 }catch(err){message('비밀번호 변경 실패: '+err.message);}finally{authBusy=false;button.disabled=false;}};
}
async function enter(epoch=sessionEpoch){
 await uiQueue;await writeQueue.catch(()=>{});
 if(epoch!==sessionEpoch||recovering)return;
 const {data:{user:u},error:authError}=await supa.auth.getUser();
 if(epoch!==sessionEpoch)return;
 if(authError||!u)throw Error('로그인이 만료되었습니다. 다시 로그인해 주세요.');
 const {data:space,error}=await supa.from('workspaces').select('data,updated_at').eq('user_id',u.id).maybeSingle();
 if(epoch!==sessionEpoch)return;
 if(error)throw Error('데이터 조회 실패: '+error.message);
 // Invalid stored data must never silently become an empty workspace and overwrite the server.
 const loaded=space?validateBackupFile({version:2,data:space.data},true):defaults();
 const {data:ent,error:entError}=await supa.from('entitlements').select('plan,expires_at').eq('user_id',u.id).maybeSingle();
 if(epoch!==sessionEpoch)return;
 if(entError)throw Error('구독 상태를 확인할 수 없습니다.');
 user=u;workspace=loaded;cloudVersion=space?.updated_at??null;
 planExpiresAt=ent?.expires_at||null;
 plan=ent?.plan==="pro"&&(!!ent.expires_at&&new Date(ent.expires_at)>new Date())?"pro":"free";
 accountTransition=false;cloudConflict=false;dirty=false;syncState=space?'saved':'idle';
 $('auth').classList.add('hidden');$('app').classList.remove('hidden');render();updateSyncStatus();
}
function authChanged(event,session){
 if(event==='TOKEN_REFRESHED'||event==='USER_UPDATED')return;
 if(event==='INITIAL_SESSION'&&recovering)return;
 if(event==='PASSWORD_RECOVERY')recovering=true;
 else if(event==='SIGNED_OUT')recovering=false;
 else if(!['INITIAL_SESSION','SIGNED_IN'].includes(event))return;
 if(event==='SIGNED_IN'&&session?.user?.id===user?.id&&!recovering)return;
 const epoch=++sessionEpoch;accountTransition=true;$('app').classList.add('hidden');
 // Supabase auth callbacks stay synchronous: calling auth methods inside them can deadlock.
 setTimeout(async()=>{try{await uiQueue;await writeQueue.catch(()=>{});if(epoch!==sessionEpoch)return;clearAccount();
 if(recovering){accountTransition=false;showRecovery();return;}
 if(!session){accountTransition=false;authView();return;}
 await enter(epoch);
 }catch(err){if(epoch!==sessionEpoch)return;clearAccount();accountTransition=false;authView();message(err.message);}},0);
}
let writeQueue=Promise.resolve(),cloudVersion=null;
let pendingWrites=0,syncState='idle',cloudConflict=false;
function updateSyncStatus(){const el=$('syncStatus');if(!el)return;
 const offline=typeof navigator!=='undefined'&&!navigator.onLine;
 el.textContent=offline?'오프라인 · 연결 후 다시 저장해 주세요':({idle:'클라우드 연결됨',saving:'저장 중…',saved:'클라우드 저장 완료',error:'저장 실패 · 입력 내용을 확인하고 다시 저장해 주세요',conflict:'다른 기기에서 변경됨 · 백업 후 최신 데이터 불러오기'})[syncState];
 el.dataset.state=offline?'error':syncState;const reload=$('reloadCloud');if(reload)reload.hidden=!cloudConflict;
}
async function persist(){const snap=structuredClone(workspace),owner=user?.id;if(!owner)return false;
 const epoch=sessionEpoch;pendingWrites++;syncState='saving';updateSyncStatus();
 const job=writeQueue.catch(()=>{}).then(async()=>{
 if(user?.id!==owner||epoch!==sessionEpoch)throw Error('계정이 변경되었습니다.');
 if(cloudConflict)throw Error('최신 데이터를 먼저 불러와 주세요.');
 validateBackupFile({version:2,data:snap},true);
 if(!navigator.onLine)throw Error('오프라인입니다. 연결 후 다시 저장해 주세요.');
 const query=cloudVersion===null?supa.from('workspaces').insert({user_id:owner,data:snap}):supa.from('workspaces').update({data:snap}).eq('user_id',owner).eq('updated_at',cloudVersion);
 const {data,error}=await query.select('updated_at').maybeSingle();
 if(epoch!==sessionEpoch)throw Error('계정이 변경되었습니다.');
 if(error){if(error.code==='23505')cloudConflict=true;throw error;}
 if(!data){cloudConflict=true;throw Error('다른 기기에서 데이터가 변경되었습니다. 현재 데이터를 백업한 후 최신 데이터를 불러와 주세요.');}
 cloudVersion=data.updated_at;syncState='saved';dirty=false;return true;
 });writeQueue=job.catch(()=>{});
 try{return await job;}catch(err){saveFailed=true;syncState=cloudConflict?'conflict':'error';if(epoch===sessionEpoch)alert('저장 실패: '+err.message);return false;}finally{pendingWrites--;updateSyncStatus();}
}
const limits=(k)=>isPro()||!(k in caps)?"무제한":caps[k];
const atLimit=k=>!isPro()&&(k in caps)&&workspace[k].length>=caps[k];
function gate(k){if(atLimit(k)){alert("FREE "+({courses:"과목",tasks:"과제",journals:"강의 기록",materials:"자료"}[k])+"은 최대 "+caps[k]+"개입니다. PRO에서 제한을 해제할 수 있습니다.");page="plans";render();return false;}return true;}
function nav(){return [["home","홈"],["courses","과목·시간표"],["tasks","일정 관리"],["journals","강의 기록"],["materials","자료실"],["calendar","캘린더"],["settings","설정"],["plans","요금제"]].map(([k,t])=>'<button class="nav '+(k===page?'active':'')+'" data-page="'+k+'">'+t+'</button>').join("");}
function title(t,sub){$("heading").textContent=t;$("eyebrow").textContent=sub||"";}
function courseName(id){return workspace.courses.find(x=>x.id===id)?.name||"기타";}
const choices=(selected)=>'<option value="">과목 없음 (선택)</option>'+workspace.courses.map(c=>'<option value="'+safe(c.id)+'" '+(selected===c.id?'selected':'')+'>'+safe(c.name)+'</option>').join("");
const action=(name,id,label,warning=false)=>'<button class="btn '+(warning?'warn':'alt')+'" data-action="'+name+'" data-id="'+safe(id)+'">'+label+'</button>';
function render(){
 if(accountTransition)return;
 document.body.dataset.theme=workspace.settings.theme||"sage";document.body.dataset.dark=!!workspace.settings.dark;
 $("nav").innerHTML=nav();$("plan").textContent=isPro()?"PRO":"FREE";
 const pages={home,courses,tasks,journals,materials,calendar,settings,plans};
 $("content").innerHTML=(pages[page]||home)();
 updateSyncStatus();
}

function localDay(n){const d=new Date(n+"T12:00:00");return d.getDay();}
function plusDays(n,offset){const d=new Date(n+"T12:00:00");d.setDate(d.getDate()+offset);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function occursOn(task,date){
 if(task.date>date)return false;
 if(task.repeat==="daily")return true;
 if(task.repeat==="weekly")return localDay(task.date)===localDay(date);
 return task.date===date;
}
function occurrenceDone(task,date){return task.repeat&&task.repeat!=="none"?!!(task.doneDates||{})[date]:!!task.done;}
function datedTasks(date){return workspace.tasks.filter(t=>occursOn(t,date)).map(t=>({...t,occurrenceDate:date,occurrenceComplete:occurrenceDone(t,date)}));}
function nextOccurrenceDate(task,start){if(!task.repeat||task.repeat==="none")return task.date;let day=task.date>start?task.date:start;if(task.repeat==="weekly"){for(let i=0;i<7&&!occursOn(task,day);i++)day=plusDays(day,1);}return day;}
function pendingUpcoming(start,count=14){const out=[];for(const task of workspace.tasks.filter(t=>t.kind!=="event")){if((!task.repeat||task.repeat==="none")&&task.date<start&&!task.done)out.push({...task,occurrenceDate:task.date,occurrenceComplete:false});}for(let i=0;i<count;i++){const date=plusDays(start,i);for(const task of datedTasks(date))if(task.kind!=="event"&&!task.occurrenceComplete)out.push(task);}return out.sort((a,b)=>a.occurrenceDate.localeCompare(b.occurrenceDate));}

function home(){
 title("My University","오늘의 학업 현황");
 const pending=pendingUpcoming(cur(),21);
 const todayDay=new Date().getDay();
 const todayClasses=workspace.courses.flatMap(c=>(c.meetings||[]).filter(m=>m.day===todayDay).map(m=>({name:c.name,room:c.room,start:m.start,end:m.end}))).sort((a,b)=>a.start.localeCompare(b.start));
 return '<div class="cards"><div class="card"><h3>이번 학기</h3><p>'+safe(workspace.settings.semester||"학기를 설정해 주세요")+'</p></div><div class="card"><h3>등록한 과목</h3><p>'+workspace.courses.length+'개</p></div><div class="card"><h3>미완료 과제</h3><p>'+datedTasks(cur()).filter(x=>x.kind!=="event"&&!x.occurrenceComplete).length+'개</p></div></div><div class="cards"><section class="card"><h3>오늘 수업</h3>'+ (todayClasses.map(c=>'<div class="item"><div><b>'+safe(c.name)+'</b><p class="muted">'+safe(c.start+"–"+c.end)+' · '+safe(c.room||"강의실 미설정")+'</p></div></div>').join("")||'<p class="muted">오늘 등록된 수업이 없습니다.</p>')+'</section><section class="card"><h3>마감 임박 · 미완료</h3>'+ (pending.slice(0,6).map(t=>'<div class="item"><div><b>'+safe(t.title)+'</b><p class="'+(t.occurrenceDate<cur()?"error":"muted")+'">'+(t.occurrenceDate<cur()?"기한 지남 · ":"")+safe(t.occurrenceDate)+' · '+safe(courseName(t.course_id))+'</p></div>'+action("toggle",t.id+"@"+t.occurrenceDate,"완료")+'</div>').join("")||'<p class="muted">미완료 일정이 없습니다.</p>')+'</section></div><div class="actions"><button class="btn" data-page="tasks">+ 과제 등록</button><button class="btn alt" data-page="courses">과목 설정</button></div>';
}
function courses(){
 title("과목 및 시간표","과목을 등록하면 주간 시간표에 자동으로 표시됩니다");
 const days=["일","월","화","수","목","금","토"];
 const weekdayOptions=[1,2,3,4,5,6,0].map(d=>'<option value="'+d+'">'+days[d]+'요일</option>').join("");
 const editor='<section class="card"><h3>새 과목 등록 · '+workspace.courses.length+'/'+limits("courses")+'</h3><form id="courseForm"><div class="course-form"><label class="field">과목 이름<input name="name" required maxlength="60" placeholder="예: 미적분학"></label><label class="field">강의실<input name="room" maxlength="100" placeholder="선택사항"></label><label class="field">수업 요일<select name="day" required>'+weekdayOptions+'</select></label><label class="field">시작 시간<input name="start" type="time" required value="09:00"></label><label class="field">종료 시간<input name="end" type="time" required value="10:15"></label></div><p class="muted">주 2회 이상 수업이라면 과목을 등록한 뒤 아래에서 수업 시간을 추가하세요.</p><button class="btn" type="submit">+ 과목 및 시간표 등록</button></form></section>';
 const list='<section class="card"><h3>내 과목</h3>'+(workspace.courses.map(c=>'<div class="item"><div><b>'+safe(c.name)+'</b><p class="muted">'+safe(c.room||"강의실 미설정")+'</p>'+(c.meetings||[]).map((m,i)=>'<div class="meeting-line">'+safe(days[m.day]+'요일 '+m.start+'–'+m.end)+' '+action("editmeeting",c.id+":"+i,"시간 수정")+' '+action("delmeeting",c.id+":"+i,"×",true)+'</div>').join("")+'</div><div class="actions">'+action("meeting",c.id,"+ 시간 추가")+action("editcourse",c.id,"과목명 수정")+action("delcourse",c.id,"삭제",true)+'</div></div>').join("")||'<p class="muted">아직 등록된 과목이 없습니다.</p>')+'</section>';
 return editor+timetableView()+list;
}
function timetableView(){
 const days=[1,2,3,4,5,6,0],names=["일","월","화","수","목","금","토"];
 const entries=workspace.courses.flatMap((c,i)=>(c.meetings||[]).map((m,j)=>({course:c,meeting:m,index:j,color:["#d8e9dd","#dce8f8","#f1ddeb","#f8e7d6","#e3ddf3","#e4eee1","#f6e6df"][i%7]})));
 const toMin=t=>{const p=String(t).split(":").map(Number);return p[0]*60+p[1];};
 const valid=entries.filter(x=>Number.isInteger(x.meeting.day)&&/^\d\d:\d\d$/.test(x.meeting.start)&&/^\d\d:\d\d$/.test(x.meeting.end)&&toMin(x.meeting.end)>toMin(x.meeting.start));
 const first=valid.length?Math.max(6,Math.floor(Math.min(...valid.map(x=>toMin(x.meeting.start)))/60)):9;
 const last=valid.length?Math.min(24,Math.ceil(Math.max(...valid.map(x=>toMin(x.meeting.end)))/60)):18;
 const height=(last-first)*64;
 const hours=Array.from({length:last-first+1},(_,i)=>'<div class="tt-hour" style="top:'+i*64+'px">'+String(first+i).padStart(2,"0")+':00</div>').join("");
 const collisions=new Set();
 for(let i=0;i<valid.length;i++)for(let j=i+1;j<valid.length;j++){
  const a=valid[i],b=valid[j];
  if(a.meeting.day===b.meeting.day&&toMin(a.meeting.start)<toMin(b.meeting.end)&&toMin(b.meeting.start)<toMin(a.meeting.end)){
   collisions.add(a.course.id+":"+a.index);collisions.add(b.course.id+":"+b.index);
  }
 }
 const collisionNotice=collisions.size?'<p class="notice" role="status">시간이 겹치는 수업이 '+collisions.size+'개 있습니다. 시간표에서 붉은 테두리로 표시했습니다.</p>':"";
 const columns=days.map(d=>'<div class="tt-column"><div class="tt-day">'+names[d]+'</div><div class="tt-lane" style="height:'+height+'px">'+
 valid.filter(x=>x.meeting.day===d).map(x=>{const top=(toMin(x.meeting.start)-first*60)*64/60,len=(toMin(x.meeting.end)-toMin(x.meeting.start))*64/60;return '<div class="tt-event" style="top:'+top+'px;height:'+Math.max(26,len-2)+'px;background:color-mix(in srgb, var(--accent-soft) var(--event-blend), '+x.color+');border-left-color:'+(collisions.has(x.course.id+":"+x.index)?"#bd3e4b":"var(--accent)")+'" title="'+safe(x.course.name+' · '+x.meeting.start+'–'+x.meeting.end)+'"><b>'+safe(x.course.name)+'</b><small>'+safe(x.meeting.start+'–'+x.meeting.end)+'</small><small>'+safe(x.course.room||"")+'</small></div>';}).join("")+
 '</div></div>').join("");
 return '<section class="card"><h3>주간 시간표</h3><p class="muted">등록한 수업이 요일과 시간에 맞게 배치됩니다. 모바일에서는 좌우로 스크롤하세요.</p>'+collisionNotice+'<div class="tt-scroll"><div class="tt-layout"><div class="tt-times"><div class="tt-day">시간</div><div class="tt-time-lane" style="height:'+height+'px">'+hours+'</div></div>'+columns+'</div></div></section>';
}
let newTaskKind="task",newTaskDate=null;
function tasks(){
 title("일정 관리","과제·시험·기타 일정을 등록하고 관리하세요");
 const entry=editing?.kind==="tasks"?workspace.tasks.find(t=>t.id===editing.id):null;
 const kinds=[["task","과제"],["exam","시험"],["event","기타 일정"]];const repeats=[["none","반복 안 함"],["weekly","매주"],["daily","매일"]];
 return '<section class="card"><h3>'+(entry?"일정 수정":"새 일정")+' · '+workspace.tasks.length+'/'+limits("tasks")+'</h3><form id="taskForm"><div class="field"><label>제목<input name="title" required maxlength="120" value="'+safe(entry?.title||"")+'"></label></div><div class="cards"><label class="field">과목<select name="course_id">'+choices(entry?.course_id)+'</select></label><label class="field">날짜<input name="date" type="date" required value="'+safe(entry?.date||newTaskDate||cur())+'"></label><label class="field">구분<select name="kind">'+kinds.map(([v,t])=>'<option value="'+v+'" '+((entry?.kind||newTaskKind)===v?"selected":"")+'>'+t+'</option>').join("")+'</select></label><label class="field">반복<select name="repeat">'+repeats.map(([v,t])=>'<option value="'+v+'" '+((entry?.repeat||"none")===v?"selected":"")+'>'+t+'</option>').join("")+'</select></label></div><div class="actions"><button class="btn">'+(entry?"변경 저장":"일정 추가")+'</button>'+(entry?'<button type="button" class="btn alt" data-action="cancelEdit">취소</button>':"")+'</div></form></section><section class="card"><h3>등록한 일정</h3>'+ (workspace.tasks.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(t=>'<div class="item"><div><b style="'+(t.kind!=="event"&&t.done?'text-decoration:line-through':'')+'">'+safe(t.title)+'</b><p class="muted">'+safe(t.date)+' · '+safe(t.course_id?courseName(t.course_id):"과목 없음")+' · '+(t.kind==="event"?"기타 일정":t.kind==="exam"?"시험":"과제")+(t.repeat&&t.repeat!=="none"?" · "+(t.repeat==="weekly"?"매주 반복":"매일 반복"):"")+'</p></div><div class="actions">'+(t.kind==="event"?"":action("toggle",t.id+"@"+(t.repeat&&t.repeat!=="none"?nextOccurrenceDate(t,cur()):t.date),occurrenceDone(t,t.repeat&&t.repeat!=="none"?nextOccurrenceDate(t,cur()):t.date)?"미완료":"완료"))+action("edittask",t.id,"수정")+action("deltask",t.id,"삭제",true)+'</div></div>').join("")||'<p class="muted">아직 등록한 일정이 없습니다.</p>')+'</section>';
}

function previewMarkdown(raw){
 const lines=String(raw||"").split("\n");
 return lines.map(line=>{
  let out=safe(line);
  out=out.replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/(?<!\*)\*([^*]+)\*(?!\*)/g,"<em>$1</em>").replace(/==(.+?)==/g,"<mark>$1</mark>");
  if(out.startsWith("### "))return "<h4>"+out.slice(4)+"</h4>";
  if(out.startsWith("- "))return "<div>• "+out.slice(2)+"</div>";
  return "<div>"+(out||"&nbsp;")+"</div>";
 }).join("");
}

function subjectPicker(kind,selected){
 const records=workspace[kind],label=kind==="journals"?"강의 기록":"자료";
 const options=[...workspace.courses.map(c=>({id:c.id,name:c.name})),{id:"",name:"기타 · 과목 없음"}];
 return '<div class="subject-grid">'+options.map(c=>'<button type="button" class="subject-card" data-action="selectSubject" data-kind="'+kind+'" data-id="'+safe(c.id)+'"><span class="subject-card-name">'+safe(c.name)+'</span><span class="muted">'+records.filter(r=>(r.course_id||"")===c.id).length+'개 '+label+'</span></button>').join("")+'</div>';
}
function subjectToolbar(kind,selected,open){
 const label=kind==="journals"?"기록":"자료";
 return '<div class="subject-toolbar"><button type="button" class="btn alt subject-back" data-action="backSubjects" data-kind="'+kind+'" '+(selected===null?'hidden':'')+'>← 과목 선택</button><button type="button" class="btn alt subject-add" data-action="addSubjectRecord" data-kind="'+kind+'">'+(open?'닫기':'+ '+label+' 추가')+'</button></div>';
}
function journals(){
 title("Lecture Journal","과목별 강의 기록");
 const entry=editing?.kind==="journals"?workspace.journals.find(j=>j.id===editing.id):null;
 const selected=selectedJournalCourse;
 const formOpen=journalFormOpen||!!entry;
 const search=journalQuery.trim().toLowerCase();
 const matches=workspace.journals.filter(j=>(j.course_id||"")===selected&&(!search||[j.title,j.body,j.date].some(x=>String(x||"").toLowerCase().includes(search)))).slice().sort((a,b)=>b.date.localeCompare(a.date));
 const form='<section class="card"><h3>'+(entry?"강의 기록 수정":"강의 기록 추가")+' · '+workspace.journals.length+'/'+limits("journals")+'</h3><form id="journalForm"><div class="cards"><label class="field">과목<select name="course_id">'+choices(entry?.course_id||selectedJournalCourse||"")+'</select></label><label class="field">날짜<input name="date" type="date" required value="'+safe(entry?.date||cur())+'"></label></div><label class="field">제목<input name="title" maxlength="100" required value="'+safe(entry?.title||"")+'"></label><label class="field">내용<div class="editor-bar"><button class="btn alt" type="button" data-action="journalFormat" data-format="bold"><b>B</b></button><button class="btn alt" type="button" data-action="journalFormat" data-format="italic"><i>I</i></button><button class="btn alt" type="button" data-action="journalFormat" data-format="heading">제목</button><button class="btn alt" type="button" data-action="journalFormat" data-format="bullet">목록</button><button class="btn alt" type="button" data-action="journalFormat" data-format="highlight">강조</button></div><textarea id="journalBody" name="body" required>'+safe(entry?.body||"")+'</textarea></label><div class="field"><b>미리보기</b><div id="journalPreview" class="editor-preview">'+previewMarkdown(entry?.body||"")+'</div></div><div class="actions"><button class="btn">'+(entry?"변경 저장":"기록 저장")+'</button>'+(entry?'<button type="button" class="btn alt" data-action="cancelEdit">취소</button>':"")+'</div></form></section>';
 return subjectToolbar("journals",selected,formOpen)+(selected===null&&!formOpen?subjectPicker("journals",selected):"")+(formOpen?form:"")+(selected!==null?'<section class="card"><h3>'+safe(courseName(selected))+' · '+matches.length+'개 기록</h3><label class="field">기록 검색<input id="journalSearch" placeholder="제목·본문·날짜 검색" value="'+safe(journalQuery)+'"></label>'+(matches.length?matches.map(j=>'<div class="item"><div><b>'+safe(j.title)+'</b><p class="muted">'+safe(j.date)+'</p><p style="white-space:pre-wrap">'+safe(j.body)+'</p></div><div class="actions">'+action("editjournal",j.id,"수정")+action("deljournal",j.id,"삭제",true)+'</div></div>').join(""):'<p class="muted">아직 등록된 강의 기록이 없습니다.</p>')+'</section>':"");
}
function materials(){
 title("Materials","과목별 강의 자료실");
 const entry=editing?.kind==="materials"?workspace.materials.find(m=>m.id===editing.id):null;
 const selected=selectedMaterialCourse;
 const formOpen=materialFormOpen||!!entry;
 const search=materialQuery.trim().toLowerCase();
 const matches=workspace.materials.filter(m=>(m.course_id||"")===selected&&(!search||[m.title,m.url].some(x=>String(x||"").toLowerCase().includes(search)))).slice().reverse();
 const form='<section class="card"><h3>'+(entry?"자료 수정":"자료 링크 추가")+' · '+workspace.materials.length+'/'+limits("materials")+'</h3><form id="materialForm"><label class="field">자료명<input name="title" required maxlength="120" value="'+safe(entry?.title||"")+'"></label><label class="field">링크<input name="url" type="url" required placeholder="https://" value="'+safe(entry?.url||"")+'"></label><label class="field">과목<select name="course_id">'+choices(entry?.course_id||selectedMaterialCourse||"")+'</select></label><div class="actions"><button class="btn">'+(entry?"변경 저장":"자료 등록")+'</button>'+(entry?'<button type="button" class="btn alt" data-action="cancelEdit">취소</button>':"")+'</div></form></section>';
 return subjectToolbar("materials",selected,formOpen)+(selected===null&&!formOpen?subjectPicker("materials",selected):"")+(formOpen?form:"")+(selected!==null?'<section class="card"><h3>'+safe(courseName(selected))+' · '+matches.length+'개 자료</h3><label class="field">자료 검색<input id="materialSearch" placeholder="자료명·링크 검색" value="'+safe(materialQuery)+'"></label>'+(matches.length?matches.map(m=>'<div class="item"><div><b>'+safe(m.title)+'</b><p class="muted">'+safe(courseName(m.course_id))+'</p><a target="_blank" rel="noopener noreferrer" href="'+safe(validResourceUrl(m.url)?m.url:"#")+'">자료 열기</a></div><div class="actions">'+action("editmaterial",m.id,"수정")+action("delmaterial",m.id,"삭제",true)+'</div></div>').join(""):'<p class="muted">아직 등록된 자료가 없습니다.</p>')+'</section>':"");
}
let selectedJournalCourse=null,selectedMaterialCourse=null,journalFormOpen=false,materialFormOpen=false;
let monthOffset=0;
function calendar(){
 title("Calendar","수업 시간표를 제외한 과제·시험·기타 일정을 확인하세요");
 const now=new Date(),first=new Date(now.getFullYear(),now.getMonth()+monthOffset,1),last=new Date(first.getFullYear(),first.getMonth()+1,0);
 const month=String(first.getMonth()+1).padStart(2,"0"),year=first.getFullYear();
 const days=Array.from({length:(first.getDay()+6)%7},()=>'<div></div>');
 for(let d=1;d<=last.getDate();d++){
  const date=year+'-'+month+'-'+String(d).padStart(2,'0');
  const entries=datedTasks(date);
  days.push('<div class="day '+(date===cur()?'today':'')+'"><button type="button" class="calendar-date-button" data-action="addCalendarDate" data-id="'+date+'" aria-label="'+date+' 일정 추가">'+d+'</button>'+entries.map(t=>'<div class="'+(t.kind==="event"?"cal-event":"cal-task")+'">'+(t.kind==="event"?"":t.occurrenceComplete?"✓ ":"• ")+action("edittask",t.id,safe(t.title))+'</div>').join('')+'</div>');
 }
 return '<section class="card"><div class="actions" style="justify-content:space-between"><h3>'+year+'년 '+(first.getMonth()+1)+'월</h3><div class="actions"><button class="btn alt" data-action="prevMonth">←</button><button class="btn alt" data-action="todayMonth">이번 달</button><button class="btn alt" data-action="nextMonth">→</button></div></div><p class="muted">과제·시험·기타 일정만 표시합니다. 정규 수업은 시간표에서 확인하세요.</p><div class="tt-scroll"><div class="calendar-grid" style="min-width:600px">'+["월","화","수","목","금","토","일"].map(x=>'<b>'+x+'</b>').join("")+days.join("")+'</div></div><div class="actions" style="margin-top:14px"><button class="btn alt" data-page="tasks" data-new-kind="event">+ 일정 등록</button></div></section>';
}
function settings(){title("설정","학기·개인화·데이터");return '<section class="card"><h3>내 학기</h3><form id="settingsForm"><label class="field">학기 이름<input name="semester" maxlength="100" required value="'+safe(workspace.settings.semester)+'" placeholder="예: 2027년 1학기"></label><div class="cards"><label class="field">시작일<input type="date" name="start" value="'+safe(workspace.settings.start)+'"></label><label class="field">종료일<input type="date" name="end" value="'+safe(workspace.settings.end)+'"></label></div><label class="field">테마<select name="theme">'+["sage","rose","peach","lavender","blue","mono"].filter(x=>isPro()||["sage","mono"].includes(x)).map(x=>'<option '+(workspace.settings.theme===x?'selected':'')+' value="'+x+'">'+({sage:"Sage Mint",rose:"Soft Rose",peach:"Peach Cream",lavender:"Misty Lavender",blue:"Cloud Blue",mono:"Monotone"}[x])+'</option>').join("")+'</select></label><label><input type="checkbox" name="dark" '+(workspace.settings.dark?'checked':'')+'> 다크 모드</label><p><button class="btn">설정 저장</button></p></form></section><section class="card"><h3>데이터 백업</h3><p class="muted">내 데이터를 JSON 파일로 저장합니다. 중요한 기록은 별도로 보관하세요.</p><div class="actions"><button class="btn alt" id="export">JSON 내보내기</button><label class="btn alt" for="importfile">JSON 가져오기</label><input type="file" id="importfile" accept="application/json" hidden></div></section><section class="card"><h3>내 학습 데이터 관리</h3><p class="muted">학습 데이터 전체를 초기화합니다. 계정 자체는 유지되며 복구할 수 없습니다. 먼저 JSON 백업을 권장합니다.</p><button class="btn warn" id="wipeWorkspace">학습 데이터 전체 삭제</button></section><section class="card"><h3>계정</h3><p class="muted">'+safe(user?.email)+'</p><button class="btn warn" id="deleteaccount">계정 영구 삭제</button></section>';}
function plans(){title("FREE / PRO","내게 맞는 이용 방식");return '<div class="cards"><section class="card"><h2>FREE · 0원</h2><p>과목·시간표·과제·시험·자료 링크 무제한 · 강의 기록 20개</p><p>테마 2개 · 백업/복원 제공</p></section><section class="card"><h2>PRO · 연 '+Number(cfg.priceKrw||7900).toLocaleString('ko-KR')+'원</h2><p>모든 항목 개수 제한 해제 · 테마 6종</p><button class="btn" id="checkout" '+(!cfg.paymentEnabled?'disabled':'')+'>PRO 구매</button><p class="muted">'+(cfg.paymentEnabled?"결제 페이지로 이동합니다.":"결제 서비스 설정 후 구매할 수 있습니다.")+'</p></section></div>';}
async function change(kind,entry,del=false){const previous=workspace[kind].slice();if(del)workspace[kind]=workspace[kind].filter(x=>x.id!==entry.id);else workspace[kind].push(entry);
 const saved=await persist();if(!saved)workspace[kind]=previous;render();return saved;}
document.addEventListener("click",e=>{if(!e.target.closest("[data-page],[data-action]"))return;return runUI(async()=>{
 const pg=e.target.closest("[data-page]");if(pg){if(dirty&&!confirm("저장하지 않은 입력을 버리고 이동할까요?"))return;dirty=false;editing=null;newTaskKind=pg.dataset.newKind==="event"?"event":"task";newTaskDate=null;page=pg.dataset.page;if(page==="journals"){selectedJournalCourse=null;journalFormOpen=false;journalQuery="";}if(page==="materials"){selectedMaterialCourse=null;materialFormOpen=false;materialQuery="";}render();return;}
 const el=e.target.closest("[data-action]");if(!el)return;const act=el.dataset.action,id=el.dataset.id;
 if(act==="selectSubject"){if(el.dataset.kind==="journals"){selectedJournalCourse=id;journalFormOpen=false;journalQuery="";}else{selectedMaterialCourse=id;materialFormOpen=false;materialQuery="";}editing=null;render();return;}
 if(act==="backSubjects"){if(el.dataset.kind==="journals"){selectedJournalCourse=null;journalFormOpen=false;}else{selectedMaterialCourse=null;materialFormOpen=false;}editing=null;render();return;}
 if(act==="addSubjectRecord"){if(el.dataset.kind==="journals"){journalFormOpen=!journalFormOpen;editing=null;}else{materialFormOpen=!materialFormOpen;editing=null;}render();return;}
 if(act==="cancelEdit"){editing=null;if(page==="journals")journalFormOpen=false;if(page==="materials")materialFormOpen=false;render();return;}
 if(act==="addCalendarDate"){if(!/^\d{4}-\d{2}-\d{2}$/.test(id))return;editing=null;newTaskKind="event";newTaskDate=id;page="tasks";render();window.scrollTo(0,0);return;}
 if(act==="journalFormat"){const ta=$("journalBody");if(!ta)return;const a=ta.selectionStart,b=ta.selectionEnd,selection=ta.value.slice(a,b)||"내용";const fmt=el.dataset.format;let chunk=selection;if(fmt==="bold")chunk="**"+selection+"**";else if(fmt==="italic")chunk="*"+selection+"*";else if(fmt==="heading")chunk="### "+selection;else if(fmt==="bullet")chunk="- "+selection;else if(fmt==="highlight")chunk="=="+selection+"==";ta.setRangeText(chunk,a,b,"select");$("journalPreview").innerHTML=previewMarkdown(ta.value);ta.focus();return;}
 if(act==="prevMonth"||act==="nextMonth"||act==="todayMonth"){monthOffset=act==="todayMonth"?0:monthOffset+(act==="prevMonth"?-1:1);render();return;}
 if(["edittask","editjournal","editmaterial"].includes(act)){editing={kind:act==="edittask"?"tasks":act==="editjournal"?"journals":"materials",id};page=editing.kind;if(page==="journals"){journalFormOpen=true;selectedJournalCourse=workspace.journals.find(x=>x.id===id)?.course_id||"";}if(page==="materials"){materialFormOpen=true;selectedMaterialCourse=workspace.materials.find(x=>x.id===id)?.course_id||"";}render();window.scrollTo(0,0);return;}
 const kind=act.includes("course")||act.includes("meeting")?"courses":act.includes("task")||act==="toggle"?"tasks":act.includes("journal")?"journals":"materials";
 const item=workspace[kind]?.find(x=>x.id===id.split(":")[0].split("@")[0]);if(!item)return;
 if(act==="toggle"){if(item.kind==="event")return;const date=id.split("@")[1]||cur();const before=structuredClone(item);if(item.repeat&&item.repeat!=="none"){item.doneDates={...(item.doneDates||{}),[date]:!occurrenceDone(item,date)};}else item.done=!item.done;if(!(await persist()))Object.assign(item,before);render();return;}
 if(act==="meeting"||act==="editmeeting"||act==="delmeeting"){
 const parts=id.split(":"),target=workspace.courses.find(x=>x.id===parts[0]),index=Number(parts[1]);if(!target)return;
 if(act==="delmeeting"){if(!confirm("이 수업 시간만 삭제할까요?"))return;const before=structuredClone(target.meetings);target.meetings.splice(index,1);if(!(await persist()))target.meetings=before;render();return;}
 const prev=act==="editmeeting"?target.meetings[index]:{day:1,start:"09:00",end:"10:15"};
 if(!prev)return;
 const day=prompt("요일 (0=일, 1=월, ..., 6=토)",String(prev.day));
 if(day===null)return;
 const start=prompt("시작 시간 (HH:MM)",prev.start);if(start===null)return;
 const end=prompt("종료 시간 (HH:MM)",prev.end);if(end===null)return;
 if(!/^[0-6]$/.test(day)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(end)||end<=start){alert("요일 또는 시작·종료 시간을 확인하세요.");return;}
 if(act==="meeting"&&target.meetings.length>=50){alert("과목별 수업 시간은 50개까지 등록할 수 있습니다.");return;}
 if(act==="editmeeting")target.meetings[index]={day:Number(day),start,end};
 else target.meetings=[...(target.meetings||[]),{day:Number(day),start,end}];
 if(!(await persist())){if(act==="meeting"&&target.meetings.length>=50){alert("과목별 수업 시간은 50개까지 등록할 수 있습니다.");return;}
 if(act==="editmeeting")target.meetings[index]=prev;else target.meetings.pop();}render();return;
 }
 if(act.startsWith("del")){if(!confirm("정말 삭제할까요?"))return;editing=null;await change(kind,item,true);return;}
 if(act==="editcourse"){const name=prompt("과목 이름",item.name);if(name===null)return;if(!name.trim()||name.trim().length>60){alert("과목 이름을 1~60자로 입력해 주세요.");return;}const room=prompt("강의실 (선택)",item.room||"");if(room===null)return;if(room.length>100){alert("강의실은 100자 이하여야 합니다.");return;}const old={name:item.name,room:item.room};item.name=name.trim();item.room=room.trim();if(!(await persist()))Object.assign(item,old);render();}
});});
document.addEventListener("input",e=>{if(e.target.id==="journalBody"){$("journalPreview").innerHTML=previewMarkdown(e.target.value);}});
document.addEventListener("input",e=>{if(e.target.id==="journalSearch"||e.target.id==="materialSearch"){const id=e.target.id,pos=e.target.selectionStart;if(id==="journalSearch")journalQuery=e.target.value;else materialQuery=e.target.value;const activeForm=document.querySelector("#journalForm, #materialForm");const draft=activeForm?Array.from(activeForm.elements).filter(el=>el.name).map(el=>({name:el.name,value:el.value,checked:el.checked})):null;render();if(draft){const restored=document.querySelector("#journalForm, #materialForm");for(const field of draft){const el=Array.from(restored?.elements||[]).find(item=>item.name===field.name);if(!el)continue;el.value=field.value;if(el.type==="checkbox"||el.type==="radio")el.checked=field.checked;}const body=$("journalBody");if(body&&$("journalPreview"))$("journalPreview").innerHTML=previewMarkdown(body.value);}const input=$(id);input?.focus();try{input?.setSelectionRange(pos,pos);}catch{}}});
document.addEventListener("submit",async e=>{const form=e.target;if(!["courseForm","taskForm","journalForm","materialForm","settingsForm"].includes(form.id))return;
 e.preventDefault();return runUI(async()=>{if(form.dataset.saving==="true")return;form.dataset.saving="true";const submitButton=form.querySelector('button[type="submit"],button:not([type])');if(submitButton)submitButton.disabled=true;
 try{const values=Object.fromEntries(new FormData(form).entries());
 if(form.id==="settingsForm"){if(values.start&&!validDate(values.start)||values.end&&!validDate(values.end)||values.start&&values.end&&values.end<values.start){alert("학기 시작일과 종료일을 확인해 주세요.");return;}const old=structuredClone(workspace.settings);workspace.settings={...workspace.settings,...values,dark:!!form.elements.dark.checked};if(!isPro()&&!["sage","mono"].includes(workspace.settings.theme))workspace.settings.theme="sage";if(!(await persist()))workspace.settings=old;render();return;}
 const kind=({courseForm:"courses",taskForm:"tasks",journalForm:"journals",materialForm:"materials"})[form.id];
 const current=editing?.kind===kind?workspace[kind].find(x=>x.id===editing.id):null;
 if(!current&&!gate(kind))return;
 if(kind==="courses"){const {day,start,end}=values;if(!/^[0-6]$/.test(day)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(end)||end<=start){alert("수업 시간을 확인해 주세요.");return;}}
 if(kind==="tasks"&&!["none","weekly","daily"].includes(values.repeat||"none")){alert("올바른 반복 설정을 선택해 주세요.");return;}
 if(kind==="materials"&&!validResourceUrl(values.url)){alert("http 또는 https 링크만 등록할 수 있습니다.");return;}
 if(kind==="tasks"&&!["task","exam","event"].includes(values.kind)){alert("일정 종류를 확인해 주세요.");return;}
 if(kind==="tasks"&&!validDate(values.date)){alert("올바른 날짜를 입력해 주세요.");return;}
 if(kind==="journals"&&!validDate(values.date)){alert("올바른 날짜를 입력해 주세요.");return;}
 if(kind==="materials"&&values.url.length>2000){alert("자료 링크는 2000자 이하여야 합니다.");return;}
 if(kind==="journals"&&values.body.length>100000){alert("강의 기록은 100,000자 이하여야 합니다.");return;}
 if(current){const before=structuredClone(current);Object.assign(current,values);if(kind==="tasks"&&(before.date!==values.date||before.repeat!==values.repeat))current.doneDates={};const saved=await persist();if(!saved)Object.assign(current,before);else {editing=null;if(kind==="journals"){journalFormOpen=false;selectedJournalCourse=values.course_id||"";}if(kind==="materials"){materialFormOpen=false;selectedMaterialCourse=values.course_id||"";}}render();return;}
 const created=await change(kind,{id:uid(),...values,...(kind==="courses"?{meetings:[{day:Number(values.day),start:values.start,end:values.end}]}:{}),...(kind==="tasks"?{done:false,doneDates:{}}:{})});if(created){if(kind==="journals"){journalFormOpen=false;selectedJournalCourse=values.course_id||"";}if(kind==="materials"){materialFormOpen=false;selectedMaterialCourse=values.course_id||"";}render();}
 }finally{delete form.dataset.saving;if(submitButton)submitButton.disabled=false;}});});
document.addEventListener("click",e=>{if(!["logout","wipeWorkspace","export","deleteaccount","checkout"].includes(e.target.id))return;return runUI(async()=>{
 if(e.target.id==="logout"){if(dirty&&!confirm("저장하지 않은 입력을 버리고 로그아웃할까요?"))return;await writeQueue.catch(()=>{});const {error}=await supa.auth.signOut();if(error){alert("로그아웃 실패: "+error.message);return;}clearAccount();authView();}
 if(e.target.id==="wipeWorkspace"){const typed=prompt("모든 수업·과제·기록·자료를 삭제하려면 '삭제'라고 입력해 주세요.");if(typed!=="삭제")return;const owner=user?.id;await writeQueue.catch(()=>{});if(!owner||owner!==user?.id)return;if(cloudVersion===null){alert("저장된 데이터가 없습니다. 다시 로그인해 주세요.");return;}const {data,error}=await supa.from("workspaces").delete().eq("user_id",owner).eq("updated_at",cloudVersion).select("user_id").maybeSingle();if(error){alert("삭제 실패: "+error.message);return;}if(!data){alert("다른 기기에서 데이터가 변경되었습니다. 다시 로그인해 주세요.");return;}cloudVersion=null;workspace=defaults();editing=null;page="home";render();alert("학습 데이터가 삭제되었습니다.");}
 if(e.target.id==="export"){const blob=new Blob([JSON.stringify({version:2,data:workspace},null,2)],{type:"application/json"});const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="university-os-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 if(e.target.id==="deleteaccount")$("deleteDialog").showModal();
 if(e.target.id==="checkout"){if(!cfg.paymentEnabled)return;const {data,error}=await supa.functions.invoke("create-checkout",{body:{}});if(error||!data?.checkoutUrl){alert("결제 시작 실패: "+(error?.message||"설정 확인 필요"));return;}location.href=data.checkoutUrl;}
});});

function validDate(value){if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const parsed=new Date(value+"T12:00:00Z");return !Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;}
function validResourceUrl(value){try{const url=new URL(value);return ["http:","https:"].includes(url.protocol)&&!!url.hostname&&!url.username&&!url.password;}catch{return false;}}
function validateBackupFile(raw,pro=false){
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||raw.version!==2)throw Error("지원하지 않는 백업 형식입니다.");
 const d=raw.data;
 if(!d||typeof d!=="object"||Array.isArray(d)||!d.settings||typeof d.settings!=="object"||Array.isArray(d.settings))throw Error("설정 데이터가 누락되었습니다.");
 const keys=["courses","tasks","journals","materials"],ids=new Set();
 for(const k of keys){
  if(!Array.isArray(d[k])||d[k].length>20000)throw Error("잘못된 "+k+" 목록입니다.");
  for(const x of d[k]){
   if(!x||typeof x!=="object"||Array.isArray(x)||typeof x.id!=="string"||!x.id||x.id.length>100||ids.has(x.id))throw Error("잘못되거나 중복된 데이터 ID가 있습니다.");
   ids.add(x.id);
  }
 }
 const str=(x,max)=>typeof x==="string"&&x.length<=max;
 const date=x=>{if(!str(x,10)||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;const parsed=new Date(x+"T12:00:00Z");return !Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===x;};
 const time=x=>str(x,5)&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
 if(!str(d.settings.semester||"",100)||!str(d.settings.start||"",10)||!str(d.settings.end||"",10)||typeof d.settings.dark!=="boolean")throw Error("학기 설정이 올바르지 않습니다.");
 if(d.settings.start&&!date(d.settings.start)||d.settings.end&&!date(d.settings.end))throw Error("학기 날짜가 올바르지 않습니다.");
 if(d.settings.start&&d.settings.end&&d.settings.end<d.settings.start)throw Error("학기 종료일이 시작일보다 빠릅니다.");
 if(!["sage","rose","peach","lavender","blue","mono"].includes(d.settings.theme))throw Error("올바르지 않은 테마입니다.");
 if(!pro&&(d.journals.length>20||!["sage","mono"].includes(d.settings.theme)))throw Error("FREE 이용 범위 밖의 기록 또는 테마가 포함되어 있습니다.");
 for(const c of d.courses){
  if(!str(c.name,60)||!c.name.trim()||!str(c.room||"",100)||!Array.isArray(c.meetings)||c.meetings.length>50)throw Error("과목 정보가 올바르지 않습니다.");
  for(const m of c.meetings){if(!m||!Number.isInteger(m.day)||m.day<0||m.day>6||!time(m.start)||!time(m.end)||m.start>=m.end)throw Error("잘못된 수업 시간입니다.");}
 }
 for(const t of d.tasks){if(!str(t.title,120)||!t.title.trim()||!date(t.date)||!["task","exam","event"].includes(t.kind)||!["none","weekly","daily",undefined].includes(t.repeat)||typeof t.done!=="boolean"||!str(t.course_id||"",100)||t.doneDates&&(!t.doneDates||typeof t.doneDates!=="object"||Array.isArray(t.doneDates)||Object.entries(t.doneDates).some(([day,done])=>!date(day)||typeof done!=="boolean")))throw Error("과제·시험 데이터가 올바르지 않습니다.");}
 for(const j of d.journals){if(!str(j.title,100)||!j.title.trim()||!str(j.body,100000)||!date(j.date)||!str(j.course_id||"",100))throw Error("강의 기록 데이터가 올바르지 않습니다.");}
 for(const m of d.materials){if(!str(m.title,120)||!m.title.trim()||!str(m.url,2000)||!validResourceUrl(m.url)||!str(m.course_id||"",100))throw Error("자료 링크가 올바르지 않습니다.");}
 return {settings:{semester:d.settings.semester||"",start:d.settings.start||"",end:d.settings.end||"",theme:d.settings.theme,dark:!!d.settings.dark},courses:d.courses,tasks:d.tasks,journals:d.journals,materials:d.materials};
}

document.addEventListener("change",e=>{if(e.target.id!=="importfile")return;return runUI(async()=>{const file=e.target.files[0];if(!file)return;try{if(file.size>2*1024*1024)throw Error("백업 파일이 2MB를 초과합니다.");const parsed=JSON.parse(await file.text()),d=validateBackupFile(parsed,isPro());if(!confirm("현재 데이터를 백업 데이터로 바꿀까요?"))return;const old=workspace;workspace=d;if(!(await persist()))workspace=old;render();}catch(err){alert(err.message)}});});
document.addEventListener('input',e=>{if(e.target.closest('#content form'))dirty=true;});
window.addEventListener('beforeunload',e=>{if(pendingWrites||uiBusy||dirty){e.preventDefault();e.returnValue='';}});
window.addEventListener('online',updateSyncStatus);window.addEventListener('offline',updateSyncStatus);
$('reloadCloud').onclick=async()=>{if(uiBusy||accountTransition)return;if(!confirm('저장하지 않은 입력은 사라집니다. 필요한 내용을 복사하거나 JSON 백업한 뒤 최신 데이터를 불러올까요?'))return;authChanged('INITIAL_SESSION',{user});};
$('cancelDelete').onclick=()=>{if(uiBusy)return;$('deleteForm').reset();$('deleteDialog').close();};
$('deleteDialog').addEventListener('cancel',e=>{if(uiBusy)e.preventDefault();else $('deleteForm').reset();});
$('deleteForm').onsubmit=e=>{e.preventDefault();return runUI(async()=>{
 if($('deleteConfirmation').value!=='계정 삭제'){return;}
 const owner=user?.id;if(!owner)return;
 const password=$('deletePassword').value;$('deletePassword').value='';
 const button=$('confirmDelete');button.disabled=true;$('deleteMessage').textContent='계정 삭제 중…';
 try{await writeQueue.catch(()=>{});if(owner!==user?.id)throw Error('계정이 변경되었습니다.');
 const {data,error}=await supa.functions.invoke('delete-account',{body:{password,confirmation:'계정 삭제'}});
 if(error||!data?.deleted)throw Error('삭제하지 못했습니다. 비밀번호와 연결 상태를 확인해 주세요. 문제가 계속되면 운영자에게 문의해 주세요.');
 // Deletion has succeeded even if session revocation returns an already-deleted-user error.
 await supa.auth.signOut({scope:'local'}).catch(()=>{});
 clearAccount();$('deleteDialog').close();$('deleteForm').reset();authNotice='계정과 클라우드 학습 데이터가 삭제되었습니다.';authView();
 }catch(err){$('deleteMessage').textContent=err.message;}finally{button.disabled=false;}
 });};
async function init(){if(!cfg.supabaseUrl||!cfg.supabaseAnonKey){authView();return;}try{
 supa=createClient(cfg.supabaseUrl,cfg.supabaseAnonKey);
 supa.auth.onAuthStateChange(authChanged);
 }catch(err){authView();message(err.message);}}
init();
