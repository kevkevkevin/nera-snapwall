import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { createSupabaseStore } from './store.mjs';
import { validateImage, MAX_BODY, fail } from './image.mjs';
import { photoEdgeLimit } from '../src/photo-quality.js';

let runtimePromise;
export function createRuntime(env = process.env, suppliedStore) {
  return (async () => {
    const demo = env.DEMO_MODE === 'true' && !env.VERCEL;
    if (!demo && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_PUBLISHABLE_KEY || !env.RATE_LIMIT_SALT)) {
      fail(503, 'SnapWall is not configured. Add the Supabase server environment variables.');
    }
    const store = suppliedStore || (demo
      ? await (await import('./demo-store.mjs')).createDemoStore(join(process.cwd(), '.local'))
      : createSupabaseStore(env));
    return { env, demo, store, sessions: new Map(), listeners: new Set(), salt: env.RATE_LIMIT_SALT || randomBytes(32).toString('hex') };
  })();
}

async function body(req, limit = MAX_BODY) {
  // Some Node serverless runtimes provide an already-consumed binary body.
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > limit) fail(413, 'Request is too large.');
    return req.body;
  }
  // Vercel's body parser is disabled; also accept its parsed JSON in alternate runtimes.
  if (req.body && !Buffer.isBuffer(req.body)) {
    const data = Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
    if (data.length > limit) fail(413, 'Request is too large.');
    return data;
  }
  const parts = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail(413, 'Images must be smaller than 4 MB.');
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
async function json(req) {
  try { return JSON.parse((await body(req, 12000)).toString()); }
  catch (error) { if (error.status) throw error; fail(400, 'Invalid request.'); }
}
function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(value));
}
function image(res, data) {
  res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
}
function broadcast(runtime) { for (const res of runtime.listeners) res.write('data: changed\n\n'); }
function cookie(req) { return /(?:^|;\s*)snapwall_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1]; }
async function isAdmin(req, runtime) {
  if (runtime.demo) {
    const session = runtime.sessions.get(cookie(req));
    return session && session > Date.now();
  }
  return runtime.store.admin(req.headers.authorization?.replace(/^Bearer /, ''));
}
function validateSettings(data) {
  const out = {};
  for (const [key, max] of [['name', 70], ['subtitle', 120], ['hashtag', 40]]) {
    if (key in data) {
      if (typeof data[key] !== 'string' || !data[key].trim() || data[key].length > max) fail(400, `Check the ${key} field.`);
      out[key] = data[key].trim();
    }
  }
  for (const key of ['paused', 'moderation']) {
    if (key in data) { if (typeof data[key] !== 'boolean') fail(400, `Invalid ${key}.`); out[key] = data[key]; }
  }
  if ('animation' in data) {
    if (!['float', 'zoom', 'slide'].includes(data.animation)) fail(400, 'Choose a valid animation.');
    out.animation = data.animation;
  }
  if ('accent' in data) {
    if (!/^#[a-fA-F0-9]{6}$/.test(data.accent)) fail(400, 'Choose a valid accent color.');
    out.accent = data.accent;
  }
  if ('showcase_seconds' in data) {
    if (!Number.isInteger(data.showcase_seconds) || data.showcase_seconds < 2 || data.showcase_seconds > 15) fail(400, 'Showcase duration must be 2–15 seconds.');
    out.showcase_seconds = data.showcase_seconds;
  }
  for (const key of ['logo_url', 'background_url']) if (data[key] === '') out[key] = '';
  return out;
}

export async function route(req, res, runtime) {
  const { store, env, demo } = runtime;
  const url = new URL(req.url, 'http://localhost');
  const rewritten = url.searchParams.get('__snapwall_path') || req.query?.__snapwall_path;
  const pathname = url.pathname === '/api/snapwall' && typeof rewritten === 'string'
    ? `/api/${rewritten.replace(/^\/+/, '')}` : url.pathname;
  const path = pathname.replace(/\/$/, '');
  const method = req.method;
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) fail(405, 'Method not allowed.');
  if (method !== 'GET' && req.headers.origin) {
    const origin = new URL(req.headers.origin).host;
    if (origin !== req.headers.host && req.headers.origin !== env.PUBLIC_APP_URL?.replace(/\/$/, '')) fail(403, 'This origin is not allowed.');
  }
  const ip = env.VERCEL ? (req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() : req.socket.remoteAddress;
  const hash = (value) => createHmac('sha256', runtime.salt).update(value || 'unknown').digest('hex');
  const limit = async (key, count, seconds) => {
    if (!await store.quota(hash(key), count, seconds)) { res.setHeader('Retry-After', String(seconds)); fail(429, 'A little breather. Please try again in a minute.'); }
  };
  if (path === '/api/config' && method === 'GET') {
    const event = await store.event();
    return send(res, 200, { mode: demo ? 'demo' : 'supabase', photoMaxEdge: photoEdgeLimit(event.photo_max_edge), supabaseUrl: demo ? '' : env.SUPABASE_URL, publishableKey: demo ? '' : env.SUPABASE_PUBLISHABLE_KEY, publicUrl: env.PUBLIC_APP_URL || '' });
  }
  if (path === '/api/state' && method === 'GET') {
    const [event, photos] = await Promise.all([store.event(), store.list()]);
    return send(res, 200, { event, photos: await store.urls(photos) });
  }
  if (path === '/api/events' && method === 'GET' && demo) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('data: connected\n\n'); runtime.listeners.add(res);
    const keepalive = setInterval(() => res.write(': heartbeat\n\n'), 20000);
    req.on('close', () => { clearInterval(keepalive); runtime.listeners.delete(res); });
    return;
  }
  if (path === '/api/upload' && method === 'POST') {
    const event = await store.event();
    if (event.paused) fail(423, 'The wall is taking a short break. Try again soon.');
    const device = req.headers['x-device-id'];
    if (typeof device !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(device)) fail(400, 'Refresh the camera page and try again.');
    // Shared Wi-Fi gets a generous IP ceiling; each device gets a stricter atomic quota.
    await limit(`upload-ip:${ip}`, 120, 60);
    await limit(`upload-device:${device}`, 3, 60);
    const data = await validateImage(await body(req), req.headers['content-type']?.split(';')[0], { maxEdge: photoEdgeLimit(event.photo_max_edge) });
    // Recheck after validation so an in-flight request respects a pause/reset.
    if ((await store.event()).paused) fail(423, 'The wall is taking a short break.');
    const row = await store.add(data, event.moderation ? 'pending' : 'approved', event.generation);
    broadcast(runtime); return send(res, 201, { id: row.id, status: row.status });
  }
  if (path === '/api/demo/login' && method === 'POST' && demo) {
    await limit(`login:${ip}`, 8, 60);
    const data = await json(req);
    const a = Buffer.from(String(data.password || '')); const b = Buffer.from(env.DEMO_ADMIN_PASSWORD || 'snapwall-demo');
    if (a.length !== b.length || !timingSafeEqual(a, b)) fail(401, 'The password is incorrect.');
    for (const [key, expires] of runtime.sessions) if (expires < Date.now()) runtime.sessions.delete(key);
    const token = randomBytes(32).toString('hex'); runtime.sessions.set(token, Date.now() + 8 * 3600000);
    const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', `snapwall_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure ? '; Secure' : ''}`);
    return send(res, 200, { ok: true });
  }
  if (path === '/api/demo/logout' && method === 'POST' && demo) {
    runtime.sessions.delete(cookie(req));
    res.setHeader('Set-Cookie', 'snapwall_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    return send(res, 200, { ok: true });
  }
  if (path.startsWith('/api/photo/') && method === 'GET' && demo) {
    const id = path.split('/').pop();
    if (!/^[a-f0-9-]{36}$/.test(id)) fail(404, 'Photo not found.');
    return image(res, await store.photo(id, await isAdmin(req, runtime)));
  }
  if (path.startsWith('/api/asset/') && method === 'GET') {
    const assetPath = path.slice('/api/asset/'.length);
    const event = await store.event();
    if (![event.logo_url, event.background_url].includes(path)) fail(404, 'Asset not found.');
    return image(res, await store.readAsset(assetPath));
  }
  if (path.startsWith('/api/admin')) {
    if (!await isAdmin(req, runtime)) fail(401, 'Please sign in with an authorized admin account.');
    if (path === '/api/admin/session' && method === 'GET') return send(res, 200, { ok: true });
    if (path === '/api/admin/photos' && method === 'GET') {
      const rows = await store.list(true);
      return send(res, 200, { photos: await store.urls(rows) });
    }
    if (path === '/api/admin/settings' && method === 'PATCH') {
      const event = await store.settings(validateSettings(await json(req)));
      broadcast(runtime); return send(res, 200, { event });
    }
    if (path === '/api/admin/asset' && method === 'POST') {
      const field = url.searchParams.get('kind') === 'logo' ? 'logo_url' : url.searchParams.get('kind') === 'background' ? 'background_url' : null;
      if (!field) fail(400, 'Choose a logo or background.');
      const result = await validateImage(await body(req), req.headers['content-type']?.split(';')[0]);
      const value = await store.asset(result);
      const event = await store.settings({ [field]: value }); broadcast(runtime); return send(res, 200, { event });
    }
    const match = /^\/api\/admin\/photos\/([a-f0-9-]{36})$/.exec(path);
    if (match && method === 'PATCH') {
      const photo = await store.approve(match[1]);
      if (!photo) fail(404, 'Pending photo not found.');
      broadcast(runtime); return send(res, 200, { ok: true });
    }
    if (match && method === 'DELETE') { await store.remove(match[1]); broadcast(runtime); return send(res, 200, { ok: true }); }
    if (path === '/api/admin/reset' && method === 'POST') {
      const data = await json(req);
      if (data.confirm !== 'RESET') fail(400, 'Type RESET to confirm.');
      if (!(await store.event()).paused) fail(409, 'Pause submissions before resetting the wall.');
      const event = await store.reset(); broadcast(runtime); return send(res, 200, { event });
    }
  }
  fail(404, 'Endpoint not found.');
}

export async function handleRequest(req, res, suppliedRuntime) {
  try {
    const runtime = suppliedRuntime || await (runtimePromise ||= createRuntime());
    await route(req, res, runtime);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[SnapWall]', error.message);
    if (!res.headersSent) send(res, status, { error: status >= 500 && status !== 503 ? 'Something went wrong. Please try again.' : error.message });
    else res.end();
  }
}
