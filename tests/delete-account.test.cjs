const { test } = require('node:test');
const assert = require('node:assert/strict');
async function setup(overrides = {}) {
  const { deletionHandler } = await import('../supabase/functions/delete-account/handler.mjs');
  const deleted = [], passwords = [], signedOut = [];
  const handler = deletionHandler({
    env: name => ({ ALLOWED_ORIGINS: 'http://localhost:8765', SUPABASE_URL: 'https://test.invalid', SUPABASE_ANON_KEY: 'public', SUPABASE_SERVICE_ROLE_KEY: 'server-only' })[name],
    createClient: (url, key) => ({ auth: {
      getUser: async token => ({ data: { user: { id: 'A', email: 'a@example.test' } }, error: overrides.authError }),
      signInWithPassword: async credentials => { passwords.push(credentials); return { data: { user: { id: overrides.verifiedId || 'A' } }, error: overrides.passwordError }; },
      signOut: async options => { signedOut.push(options); return {}; },
      admin: { deleteUser: async id => { assert.equal(key, 'server-only'); deleted.push(id); return { error: overrides.deleteError }; } }
    } })
  });
  const request = (body = { password: 'secret', confirmation: '계정 삭제', user_id: 'B', email: 'b@example.test' }, headers = {}, method = 'POST') => handler(new Request('https://test.invalid/delete-account', {
    method, headers: { origin: 'http://localhost:8765', authorization: 'Bearer valid', ...headers }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {})
  }));
  return { request, deleted, passwords, signedOut };
}
test('deletes only the verified caller after server-side password verification', async () => {
  const h = await setup(), result = await h.request();
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), { deleted: true });
  assert.deepEqual(h.deleted, ['A']); assert.deepEqual(h.passwords, [{ email: 'a@example.test', password: 'secret' }]);
  assert.deepEqual(h.signedOut, [{ scope: 'local' }]);
});
for (const [label, options, status] of [['invalid token', { authError: true }, 401], ['wrong password', { passwordError: true }, 403], ['different identity', { verifiedId: 'B' }, 403]]) {
  test(label + ' cannot delete any account', async () => { const h = await setup(options); assert.equal((await h.request()).status, status); assert.deepEqual(h.deleted, []); });
}
test('failed deletion reports failure and clears temporary session', async () => {
  const h = await setup({ deleteError: { message: 'secret internal details' } }); const result = await h.request();
  assert.equal(result.status, 503); assert.doesNotMatch(await result.text(), /secret/); assert.equal(h.signedOut.length, 1);
});
test('rejects unconfirmed, malformed, oversized, unauthenticated and cross-origin requests', async () => {
  const h = await setup();
  assert.equal((await h.request({ password: 'secret' })).status, 400);
  assert.equal((await h.request('{')).status, 400);
  assert.equal((await h.request('a'.repeat(4097))).status, 413);
  assert.equal((await h.request({}, { authorization: '' })).status, 401);
  assert.equal((await h.request({}, { origin: 'https://evil.invalid' })).status, 403);
  assert.equal((await h.request({}, {}, 'GET')).status, 405);
  assert.equal((await h.request({}, {}, 'OPTIONS')).status, 204);
  assert.deepEqual(h.deleted, []);
});
