const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002';
const workspace = (count = 0, theme = 'sage') => ({ settings: { theme, dark: false }, courses: [], tasks: [], journals: Array.from({ length: count }, (_, i) => ({ id: 'j' + i })), materials: [] });
test('actual PostgreSQL schema: RLS, quotas, entitlement protection, version conflict and deletion cascade', async () => {
  const db = new PGlite();
  try {
    // Only the Supabase-owned auth schema is stubbed; execute shipped SQL and policies unchanged.
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth,public to anon,authenticated;
      insert into auth.users values('${A}'),('${B}');`);
    const schema = fs.readFileSync('supabase/schema.sql', 'utf8');
    await db.exec(schema);
    // Supabase projects may grant ALL by default; setup must remove TRUNCATE too.
    await db.exec("grant all on workspaces,entitlements to anon,authenticated");
    await db.exec(schema); // rerunnable setup restores least privilege
    async function as(id, sql, params = []) {
      await db.exec(`set role authenticated; set request.jwt.claim.sub='${id}';`);
      try { return await db.query(sql, params); } finally { await db.exec('reset role'); }
    }
    await as(A, 'insert into workspaces(user_id,data) values($1,$2)', [A, workspace(20)]);
    await as(B, 'insert into workspaces(user_id,data) values($1,$2)', [B, workspace()]);
    await assert.rejects(as(A, 'truncate workspaces'), /permission/);
    await assert.rejects(as(A, 'truncate entitlements'), /permission/);
    const own = await as(A, 'select * from workspaces'); assert.equal(own.rows.length, 1); assert.equal(own.rows[0].user_id, A);
    assert.equal((await as(B, 'update workspaces set data=$1 where user_id=$2 returning user_id', [workspace(), A])).rows.length, 0);
    assert.equal((await as(B, 'delete from workspaces where user_id=$1 returning user_id', [A])).rows.length, 0);
    await assert.rejects(as(B, 'insert into workspaces(user_id,data) values($1,$2)', [A, workspace()]));
    await assert.rejects(as(A, 'update workspaces set data=$1', [workspace(21)]), /limit/);
    await assert.rejects(as(A, 'update workspaces set data=$1', [workspace(20, 'rose')]), /theme/);
    await assert.rejects(as(A, 'insert into entitlements(user_id,plan) values($1,$2)', [A, 'pro']), /permission/);
    await assert.rejects(as(A, 'update workspaces set data=$1', [{ ...workspace(), tasks: null }]), /Invalid workspace/);
    await db.query("insert into entitlements(user_id,plan,expires_at) values($1,'pro',now()+interval '1 day')", [A]);
    await as(A, 'update workspaces set data=$1', [workspace(21, 'rose')]);
    await db.query("update entitlements set expires_at=now()-interval '1 day' where user_id=$1", [A]);
    await as(A, 'update workspaces set data=$1', [workspace(21, 'rose')]); // editing after downgrade
    await assert.rejects(as(A, 'update workspaces set data=$1', [workspace(22, 'rose')]), /limit/);
    const version = (await as(A, 'select updated_at::text from workspaces')).rows[0].updated_at;
    await as(A, 'update workspaces set data=$1', [workspace(20)]);
    assert.equal((await as(A, 'update workspaces set data=$1 where updated_at=$2 returning user_id', [workspace(), version])).rows.length, 0);
    await db.exec('set role anon');
    await assert.rejects(db.query('select * from workspaces'), /permission/); await db.exec('reset role');
    await db.query('delete from auth.users where id=$1', [A]);
    assert.equal((await db.query('select * from workspaces where user_id=$1', [A])).rows.length, 0);
    assert.equal((await db.query('select * from entitlements where user_id=$1', [A])).rows.length, 0);
    assert.equal((await as(B, 'select * from workspaces')).rows.length, 1);
    // A still-unexpired JWT cannot recreate a deleted user's workspace (FK).
    await assert.rejects(as(A, 'insert into workspaces(user_id,data) values($1,$2)', [A, workspace()]), /foreign key/);
  } finally { await db.close(); }
});
