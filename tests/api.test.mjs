import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { createDemoStore } from '../server/demo-store.mjs';
import { createRuntime, handleRequest } from '../server/app.mjs';

let root, server, origin, cookie, photo, runtime;
const upload = (image, device = randomUUID(), type = 'image/jpeg') => fetch(`${origin}/api/upload`, { method: 'POST', headers: { 'Content-Type': type, 'X-Device-Id': device }, body: image });
const admin = (path, method = 'GET', data) => fetch(`${origin}/api/admin${path}`, { method, headers: { Cookie: cookie || '', 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined });
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'snapwall-tests-'));
  const store = await createDemoStore(root);
  runtime = await createRuntime({ DEMO_MODE: 'true', DEMO_ADMIN_PASSWORD: 'test-password' }, store);
  server = createServer(async (req, res) => {
    if (req.headers['x-test-buffered'] === '1') {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      req.body = Buffer.concat(chunks);
    }
    return handleRequest(req, res, runtime);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}`;
  photo = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#c7eea3' } }).jpeg().toBuffer();
});
after(async () => {
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  // root was created by mkdtemp inside the OS temporary directory.
  assert.ok(root.startsWith(join(tmpdir(), 'snapwall-tests-')));
  await rm(root, { recursive: true, force: true });
});
test('public configuration never exposes server credentials', async () => {
  const result = await (await fetch(`${origin}/api/config`)).json();
  assert.equal(result.mode, 'demo'); assert.equal(result.publishableKey, ''); assert.ok(!JSON.stringify(result).includes('test-password'));
  await assert.rejects(createRuntime({ DEMO_MODE: 'true', VERCEL: '1' }), /not configured/);
});
test('admin endpoints deny unauthenticated and cross-origin writes', async () => {
  assert.equal((await admin('/photos')).status, 401);
  assert.equal((await fetch(`${origin}/api/upload`, { method: 'POST', headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await fetch(`${origin}/api/demo/login`, { method: 'POST', body: JSON.stringify({ password: 'wrong' }) })).status, 401);
  const login = await fetch(`${origin}/api/demo/login`, { method: 'POST', body: JSON.stringify({ password: 'test-password' }) });
  assert.equal(login.status, 200); cookie = login.headers.get('set-cookie').split(';')[0];
  assert.ok(login.headers.get('set-cookie').includes('HttpOnly')); assert.equal((await admin('/session')).status, 200);
});
test('valid upload is reencoded and immediately readable; state persists', async () => {
  const response = await upload(photo); assert.equal(response.status, 201); const row = await response.json(); assert.equal(row.status, 'approved');
  const state = await (await fetch(`${origin}/api/state`)).json(); assert.equal(state.photos.length, 1);
  const image = await fetch(`${origin}${state.photos[0].url}`); assert.equal(image.status, 200); assert.equal(image.headers.get('content-type'), 'image/jpeg');
  const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata(); assert.equal(meta.width, 640); assert.equal(meta.exif, undefined);
  const reloaded = await createDemoStore(root); assert.equal((await reloaded.list()).length, 1);
});
test('Vercel rewrites preserve nested API routes and authorization', async () => {
  const url = `${origin}/api/snapwall?__snapwall_path=admin/session`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { Cookie: cookie } })).status, 200);
  const state = await fetch(`${origin}/api/snapwall?__snapwall_path=state`);
  assert.equal(state.status, 200); assert.ok(Array.isArray((await state.json()).photos));
});

test('configured higher-resolution uploads survive the full HTTP and stored image flow', async () => {
  const previous = (await runtime.store.event()).photo_max_edge;
  await runtime.store.settings({ photo_max_edge: 3840 });
  try {
    assert.equal((await (await fetch(`${origin}/api/config`)).json()).photoMaxEdge, 3840);
    const original = await sharp({ create: { width: 3840, height: 2160, channels: 3, background: '#f8ef2c' } }).jpeg({ quality: 96 }).toBuffer();
    const response = await upload(original); assert.equal(response.status, 201);
    const row = await response.json();
    const state = await (await fetch(`${origin}/api/state`)).json();
    const stored = state.photos.find(photo => photo.id === row.id);
    const image = await fetch(`${origin}${stored.url}`);
    const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
    assert.equal(meta.width, 3840); assert.equal(meta.height, 2160); assert.equal(meta.chromaSubsampling, '4:4:4');
  } finally { await runtime.store.settings({ photo_max_edge: previous }); }
});

test('a database without the quality upgrade keeps its existing dimension limit', async () => {
  const previous = (await runtime.store.event()).photo_max_edge;
  await runtime.store.settings({ photo_max_edge: undefined });
  try {
    assert.equal((await (await fetch(`${origin}/api/config`)).json()).photoMaxEdge, 1600);
    const original = await sharp({ create: { width: 3200, height: 1800, channels: 3, background: '#f8ef2c' } }).jpeg().toBuffer();
    const response = await upload(original); assert.equal(response.status, 201);
    const row = await response.json(), stored = (await runtime.store.list()).find(photo => photo.id === row.id);
    assert.equal(stored.width, 1600); assert.equal(stored.height, 900);
  } finally { await runtime.store.settings({ photo_max_edge: previous }); }
});
test('serverless binary uploads work when the platform already parsed the body', async () => {
  const response = await fetch(`${origin}/api/snapwall?__snapwall_path=upload`, {
    method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Device-Id': randomUUID(), 'X-Test-Buffered': '1' }, body: photo,
  });
  assert.equal(response.status, 201); assert.equal((await response.json()).status, 'approved');
});
test('validation rejects unsupported, forged, tiny, and oversized images', async () => {
  assert.equal((await upload(Buffer.from('<svg/>'), randomUUID(), 'image/svg+xml')).status, 415);
  assert.equal((await upload(Buffer.from('not-a-jpeg'))).status, 422);
  const tiny = await sharp({ create: { width: 50, height: 50, channels: 3, background: 'red' } }).jpeg().toBuffer();
  assert.equal((await upload(tiny)).status, 422);
  assert.equal((await upload(Buffer.alloc(4 * 1024 * 1024 + 1))).status, 413);
});
test('simultaneous uploads enforce the server device quota', async () => {
  const device = randomUUID(); const results = await Promise.all(Array.from({ length: 5 }, () => upload(photo, device)));
  assert.equal(results.filter(r => r.status === 201).length, 3); assert.equal(results.filter(r => r.status === 429).length, 2);
  assert.ok(results.find(r => r.status === 429).headers.get('retry-after'));
});
test('moderated photos stay private until approved and deleted images disappear', async () => {
  assert.equal((await admin('/settings', 'PATCH', { moderation: true })).status, 200);
  const row = await (await upload(photo)).json(); assert.equal(row.status, 'pending');
  const state = await (await fetch(`${origin}/api/state`)).json(); assert.ok(!state.photos.some(p => p.id === row.id));
  assert.equal((await fetch(`${origin}/api/photo/${row.id}`)).status, 404);
  assert.equal((await fetch(`${origin}/api/photo/${row.id}`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await admin(`/photos/${row.id}`, 'PATCH')).status, 200);
  assert.equal((await fetch(`${origin}/api/photo/${row.id}`)).status, 200);
  assert.equal((await admin(`/photos/${row.id}`, 'DELETE')).status, 200);
  assert.equal((await fetch(`${origin}/api/photo/${row.id}`)).status, 404);
});
test('branding is validated and public only after assignment', async () => {
  const response = await fetch(`${origin}/api/admin/asset?kind=logo`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'image/jpeg' }, body: photo });
  assert.equal(response.status, 200); const { event } = await response.json();
  assert.equal((await fetch(`${origin}${event.logo_url}`)).status, 200);
  assert.equal((await admin('/settings', 'PATCH', { logo_url: '' })).status, 200);
  assert.equal((await fetch(`${origin}${event.logo_url}`)).status, 404);
  assert.equal((await admin('/settings', 'PATCH', { animation: 'arbitrary', accent: 'javascript:alert(1)' })).status, 400);
  assert.equal((await admin('/settings', 'PATCH', { paused: 'true' })).status, 400);
});
test('live event stream notifies another connected client', async () => {
  const controller = new AbortController(); const stream = await fetch(`${origin}/api/events`, { signal: controller.signal });
  const reader = stream.body.getReader(); await reader.read();
  await admin('/settings', 'PATCH', { hashtag: '#TestingTogether' });
  const timeout = setTimeout(() => controller.abort(), 3000);
  try { assert.match(new TextDecoder().decode((await reader.read()).value), /changed/); }
  finally { clearTimeout(timeout); controller.abort(); }
});
test('pause blocks uploads, reset requires confirmation, and logout revokes access', async () => {
  assert.equal((await admin('/reset', 'POST', { confirm: 'RESET' })).status, 409);
  assert.equal((await admin('/settings', 'PATCH', { paused: true })).status, 200);
  assert.equal((await upload(photo)).status, 423);
  assert.equal((await admin('/reset', 'POST', { confirm: 'yes' })).status, 400);
  const response = await admin('/reset', 'POST', { confirm: 'RESET' }); assert.equal(response.status, 200);
  assert.equal((await (await fetch(`${origin}/api/state`)).json()).photos.length, 0);
  const logout = await fetch(`${origin}/api/demo/logout`, { method: 'POST', headers: { Cookie: cookie } }); assert.equal(logout.status, 200);
  assert.equal((await admin('/session')).status, 401);
});
