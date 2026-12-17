import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createSupabaseStore } from '../server/store.mjs';
import { createRuntime, handleRequest } from '../server/app.mjs';

test('production client initializes without network access on Node 20+', () => {
  const store = createSupabaseStore({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'server-only-test-secret' });
  assert.equal(typeof store.admin, 'function');
});
test('production runtime exposes only publishable configuration and rejects preview authentication', async () => {
  const runtime = await createRuntime({
    DEMO_MODE: 'true', VERCEL: '1', SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SERVICE_ROLE_KEY: 'server-only-test-secret', RATE_LIMIT_SALT: 'private-salt',
  }, { event: async () => ({}) });
  const server = createServer((req, res) => handleRequest(req, res, runtime));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${origin}/api/config`); const config = await response.json();
    assert.equal(config.mode, 'supabase'); assert.equal(config.publishableKey, 'sb_publishable_test');
    assert.equal(config.photoMaxEdge, 1600);
    assert.ok(!JSON.stringify(config).includes('server-only')); assert.ok(!JSON.stringify(config).includes('private-salt'));
    assert.equal((await fetch(`${origin}/api/demo/login`, { method: 'POST' })).status, 404);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
