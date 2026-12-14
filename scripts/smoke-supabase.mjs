// Exercises a configured project using a generated synthetic photo only.
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createSupabaseStore } from '../server/store.mjs';

dotenv.config({ path: '.env.local' });
const origin = process.env.SMOKE_APP_URL || 'http://localhost:5173';
const access = await readFile('.local/ADMIN_ACCESS.txt', 'utf8');
const email = /^Email: (.+)$/m.exec(access)?.[1];
const password = /^Password: (.+)$/m.exec(access)?.[1];
assert.ok(email && password, 'Local administrator credentials are required.');
const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }, realtime: { transport: WebSocket },
});
const guest = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }, realtime: { transport: WebSocket },
});
const store = createSupabaseStore(process.env);
let token, channel, original, photoId;
const request = async (path, method = 'GET', data) => {
  const response = await fetch(`${origin}/api${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined });
  assert.ok(response.headers.get('content-type')?.includes('application/json'), `${path}: expected JSON, received HTTP ${response.status}`);
  const body = await response.json(); assert.ok(response.ok, `${path}: ${response.status} ${body.error || ''}`); return body;
};
try {
  const config = await request('/config'); assert.equal(config.mode, 'supabase');
  assert.ok(!JSON.stringify(config).includes(process.env.SUPABASE_SERVICE_ROLE_KEY)); console.log('PASS: production runtime configuration contains no server secret');
  const signIn = await client.auth.signInWithPassword({ email, password }); if (signIn.error) throw signIn.error;
  token = signIn.data.session.access_token; await request('/admin/session'); console.log('PASS: real Supabase admin authentication and membership');
  assert.equal((await fetch(`${origin}/api/admin/session`)).status, 401);
  const denied = await guest.from('photos').insert({ id: randomUUID() }); assert.ok(denied.error); console.log('PASS: anonymous admin access and direct database writes denied');
  original = (await request('/state')).event;
  await request('/admin/settings', 'PATCH', { moderation: true, paused: false });
  let resolveChange;
  const changed = new Promise(resolve => { resolveChange = resolve; });
  channel = guest.channel(`snapwall-smoke-${randomUUID()}`).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'photos' }, payload => {
    if (payload.new.id === photoId && payload.new.status === 'approved') resolveChange();
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Realtime subscription timed out')), 20000);
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') { clearTimeout(timeout); resolve(); }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timeout); reject(error || new Error(status)); }
    });
  });
  const bytes = await sharp({ create: { width: 480, height: 480, channels: 3, background: '#c7eea3' } }).jpeg().toBuffer();
  const upload = await fetch(`${origin}/api/upload`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Device-Id': randomUUID() }, body: bytes });
  const uploaded = await upload.json(); assert.equal(upload.status, 201, uploaded.error); assert.equal(uploaded.status, 'pending'); photoId = uploaded.id;
  assert.ok(!(await request('/state')).photos.some(p => p.id === photoId));
  const pending = (await request('/admin/photos')).photos.find(p => p.id === photoId); assert.ok(pending);
  assert.ok((await guest.storage.from('snapwall').download(pending.object_path)).error);
  assert.equal((await fetch(pending.url)).status, 200); console.log('PASS: validated upload and private pending Storage; admin preview is accessible');
  await request(`/admin/photos/${photoId}`, 'PATCH');
  let timeout;
  try { await Promise.race([changed, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Realtime approval notification timed out')), 15000); })]); }
  finally { clearTimeout(timeout); }
  const visible = (await request('/state')).photos.find(p => p.id === photoId); assert.ok(visible); assert.equal((await fetch(visible.url)).status, 200);
  console.log('PASS: approval delivered through public Supabase Realtime and appeared in wall state');
  await request(`/admin/photos/${photoId}`, 'DELETE');
  assert.ok(!(await request('/state')).photos.some(p => p.id === photoId));
  // Previously fetched URLs can remain at the CDN briefly after deletion.
  // A fresh Storage origin request must reject access to the deleted object.
  await assert.rejects(store.readAsset(pending.object_path));
  // CDN responses are not an origin-existence check, even with a new query
  // string. Assert source removal above; edge invalidation is asynchronous.
  photoId = null;
  console.log('PASS: deletion removes the image from wall state and private Storage');
} finally {
  if (photoId) await store.remove(photoId);
  if (original) await store.settings({ moderation: original.moderation, paused: original.paused });
  if (channel) await guest.removeChannel(channel);
  await client.auth.signOut({ scope: 'local' }); guest.realtime.disconnect(); client.realtime.disconnect();
}
console.log('Live Supabase smoke test completed. Original event settings restored.');
