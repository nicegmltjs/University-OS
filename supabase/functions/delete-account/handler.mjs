// Dependency injection lets Node tests exercise the exact deployed request handler.
export function deletionHandler({ createClient, env }) {
  return async request => {
    const origin = request.headers.get('origin');
    const allowed = (env('ALLOWED_ORIGINS') || '').split(',').map(x => x.trim()).filter(Boolean);
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (origin && allowed.includes(origin)) Object.assign(headers, {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS'
    });
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
    if (origin && !allowed.includes(origin)) return reply(403, { error: 'Origin not allowed' });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply(405, { error: 'POST required' });
    const authorization = request.headers.get('authorization') || '';
    if (!/^Bearer \S+$/i.test(authorization)) return reply(401, { error: 'Authentication required' });
    const url = env('SUPABASE_URL'), key = env('SUPABASE_ANON_KEY'), adminKey = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key || !adminKey) return reply(503, { error: 'Account deletion is not configured' });
    try {
      // Stream with a byte cap: reject oversized or malformed requests before auth work.
      const reader = request.body?.getReader();
      if (!reader) return reply(400, { error: 'Body required' });
      const chunks = []; let size = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) { await reader.cancel(); return reply(413, { error: 'Body too large' }); }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      let body;
      try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply(400, { error: 'Invalid JSON' }); }
      if (!body || body.confirmation !== '계정 삭제' || typeof body.password !== 'string' || !body.password || body.password.length > 1024) {
        return reply(400, { error: 'Password and confirmation required' });
      }
      // Never trust an id/email supplied by the caller. Verify the bearer with Auth.
      const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
      const caller = createClient(url, key, options);
      const { data, error } = await caller.auth.getUser(authorization.slice(7));
      if (error || !data.user?.email) return reply(401, { error: 'Authentication required' });
      const verification = await caller.auth.signInWithPassword({ email: data.user.email, password: body.password });
      if (verification.error || verification.data.user?.id !== data.user.id) {
        if (verification.data.session) await caller.auth.signOut({ scope: 'local' }).catch(() => {});
        return reply(403, { error: 'Password verification failed' });
      }
      // A temporary reauthentication session must not remain after a failed deletion.
      try {
        const admin = createClient(url, adminKey, options);
        const result = await admin.auth.admin.deleteUser(data.user.id);
        if (result.error) return reply(503, { error: 'Deletion failed; retry later' });
        // auth.users FK cascades remove workspace and entitlement in the DB transaction.
        return reply(200, { deleted: true });
      } finally {
        await caller.auth.signOut({ scope: 'local' }).catch(() => {});
      }
    } catch {
      // Never include passwords, tokens, emails, or upstream error payloads in logs/responses.
      return reply(503, { error: 'Deletion unavailable; retry later' });
    }
  };
}
