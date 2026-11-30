const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function harness(client) {
  const nodes = new Map(), timers = [], alerts = [];
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { innerHTML: '', textContent: '', dataset: {}, classList: { add() {}, remove() {} },
      close() {}, reset() {}, replaceChildren() { this.innerHTML = ''; }, removeAttribute() {}, setAttribute() {}, addEventListener() {} });
    return nodes.get(id);
  };
  const context = { console, Promise, structuredClone, URL, Date, crypto, navigator: { onLine: true },
    window: { addEventListener() {} }, document: { getElementById: node, addEventListener() {}, querySelectorAll: () => [], body: node('body') },
    setTimeout: fn => timers.push(fn), alert: text => alerts.push(text), confirm: () => true };
  vm.createContext(context);
  let source = fs.readFileSync('app.js', 'utf8').replace(/^import[^\n]+\n/, '').replace(/init\(\);\s*$/, '');
  vm.runInContext(source + `
    this.api = { enter, authChanged, persist, defaults,
      connect: client => { supa=client; },
      own: (id,version) => { user={id};workspace=defaults();cloudVersion=version; },
      read: () => ({user,workspace,cloudVersion,sessionEpoch,accountTransition}),
      appVisible: () => !accountTransition
    };`, context);
  context.api.connect(client);
  return { api: context.api, nodes, timers, alerts };
}
function query(result) { return { select() { return this; }, eq() { return this; }, maybeSingle: () => result() }; }
test('a late account A response cannot replace account B after an auth transition', async () => {
  let current='A', releaseA, queriedA;
  const started = new Promise(resolve => queriedA=resolve);
  const h=harness({ auth: { getUser: async()=>({data:{user:{id:current,email:current+'@example.test'}}}) }, from: table => {
    const owner=current;
    return query(async()=>{
      if(table==='entitlements')return {data:null};
      if(owner==='A'){queriedA();await new Promise(resolve=>releaseA=resolve);}
      const data=h.api.defaults();data.settings.semester=owner;
      return {data:{data,updated_at:owner+'-version'}};
    });
  }});
  const first=h.api.enter();await started;
  current='B';h.api.authChanged('SIGNED_IN',{user:{id:'B'}});await h.timers.shift()();
  assert.equal(h.api.read().user.id,'B');
  releaseA();await first;
  assert.equal(h.api.read().user.id,'B');assert.equal(h.api.read().workspace.settings.semester,'B');
  assert.equal(h.api.read().cloudVersion,'B-version');
});
test('signout waits for a pending save then clears account state without adopting its late version', async () => {
  let release, started;
  const writing=new Promise(resolve=>started=resolve);
  const h=harness({from:()=>({update:()=>query(async()=>{started();await new Promise(resolve=>release=resolve);return {data:{updated_at:'late'}};})})});
  h.api.own('A','original');const saving=h.api.persist();await writing;
  h.api.authChanged('SIGNED_OUT',null);const signout=h.timers.shift()();release();
  assert.equal(await saving,false);await signout;
  assert.equal(h.api.read().user,null);assert.equal(h.api.read().cloudVersion,null);
  assert.equal(h.api.read().workspace.tasks.length,0);assert.deepEqual(h.alerts,[]);
});
