import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import { randomUUID } from 'node:crypto';
import { defaultEvent } from './defaults.mjs';
import { fail } from './image.mjs';

export function createSupabaseStore(env) {
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { transport: WebSocket },
  });
  const check = (result) => {
    if (result.error) throw result.error;
    return result.data;
  };
  const bucket = db.storage.from('snapwall');
  return {
    async event() { return check(await db.from('events').select('*').eq('id', defaultEvent.id).single()); },
    async settings(values) {
      let query = db.from('events').update(values).eq('id', defaultEvent.id);
      if (values.paused === false) query = query.eq('resetting', false);
      const result = check(await query.select().maybeSingle());
      if (!result) fail(409, 'Reset cleanup is still running. Retry the reset before resuming.');
      return result;
    },
    async list(admin = false) {
      const rows = [];
      for (let from = 0; ; from += 500) {
        let query = db.from('photos').select('*').eq('event_id', defaultEvent.id).neq('status', 'deleted').order('created_at', { ascending: false }).order('id').range(from, from + 499);
        if (!admin) query = query.eq('status', 'approved');
        const batch = check(await query); rows.push(...batch);
        if (!admin || batch.length < 500) return rows;
      }
    },
    async urls(rows) {
      if (!rows.length) return [];
      const urls = [];
      for (let i = 0; i < rows.length; i += 100) urls.push(...check(await bucket.createSignedUrls(rows.slice(i, i + 100).map(p => p.object_path), 1800)));
      return rows.map((p, i) => ({ ...p, url: urls[i].signedUrl }));
    },
    async quota(key, limit, seconds) {
      return check(await db.rpc('consume_upload_quota', { p_key: key, p_limit: limit, p_seconds: seconds }));
    },
    async add(image, status, generation) {
      const id = randomUUID();
      const object_path = `${defaultEvent.id}/photos/${id}.jpg`;
      check(await bucket.upload(object_path, image.data, { contentType: 'image/jpeg', cacheControl: '0', upsert: false }));
      const result = await db.rpc('finalize_photo', { p_id: id, p_event: defaultEvent.id, p_path: object_path, p_width: image.width, p_height: image.height, p_generation: generation });
      if (result.error) {
        await bucket.remove([object_path]);
        if (result.error.message.includes('paused or has been reset')) fail(423, 'The wall is paused or has been reset. Try again soon.');
        throw result.error;
      }
      return Array.isArray(result.data) ? result.data[0] : result.data;
    },
    async asset(image) {
      const path = `${defaultEvent.id}/branding/${randomUUID()}.jpg`;
      check(await bucket.upload(path, image.data, { contentType: 'image/jpeg', cacheControl: '0' }));
      // Branding is served through our endpoint, rather than an expiring URL.
      return `/api/asset/${path}`;
    },
    async readAsset(path) {
      const blob = check(await bucket.download(path));
      return Buffer.from(await blob.arrayBuffer());
    },
    async approve(id) {
      return check(await db.from('photos').update({ status: 'approved' }).eq('id', id).eq('event_id', defaultEvent.id).eq('status', 'pending').select().maybeSingle());
    },
    async remove(id) {
      const row = check(await db.from('photos').update({ status: 'deleted' }).eq('id', id).eq('event_id', defaultEvent.id).select().maybeSingle());
      if (!row) fail(404, 'Photo not found.');
      check(await bucket.remove([row.object_path]));
    },
    async reset() {
      // Tombstones allow retries if storage cleanup fails. Uploads must be paused first.
      check(await db.rpc('begin_wall_reset', { p_event: defaultEvent.id }));
      for (;;) {
        const rows = check(await db.from('photos').select('id,object_path').eq('event_id', defaultEvent.id).eq('status', 'deleted').limit(100));
        if (!rows.length) break;
        check(await bucket.remove(rows.map(p => p.object_path)));
        check(await db.from('photos').delete().in('id', rows.map(p => p.id)));
      }
      return this.settings({ resetting: false });
    },
    async admin(token) {
      if (!token) return false;
      const { data, error } = await db.auth.getUser(token);
      if (error || !data.user) return false;
      const result = await db.from('admin_members').select('user_id').eq('user_id', data.user.id).maybeSingle();
      return !result.error && !!result.data;
    },
    async download(row) { return this.readAsset(row.object_path); },
  };
}
