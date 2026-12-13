import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { defaultEvent } from './defaults.mjs';
import { fail } from './image.mjs';

export async function createDemoStore(root) {
  await mkdir(join(root, 'images'), { recursive: true });
  const file = join(root, 'state.json');
  let state;
  try { state = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = { event: { ...defaultEvent }, photos: [] };
  }
  let writes = Promise.resolve();
  const save = () => {
    const snapshot = JSON.stringify(state);
    writes = writes.then(async () => { await writeFile(`${file}.tmp`, snapshot); await rename(`${file}.tmp`, file); });
    return writes;
  };
  const quotas = new Map();
  return {
    async event() { return { ...state.event }; },
    async settings(values) { Object.assign(state.event, values); await save(); return this.event(); },
    async list(admin = false) { const rows = state.photos.filter(p => p.status !== 'deleted' && (admin || p.status === 'approved')).slice().reverse(); return admin ? rows : rows.slice(0, 500); },
    async urls(rows) { return rows.map(p => ({ ...p, url: `/api/photo/${p.id}` })); },
    async quota(key, limit, seconds) {
      const now = Date.now();
      if (quotas.size > 10000) for (const [k, v] of quotas) if (v.reset <= now) quotas.delete(k);
      let entry = quotas.get(key);
      if (!entry || entry.reset <= now) { entry = { count: 0, reset: now + seconds * 1000 }; quotas.set(key, entry); }
      return ++entry.count <= limit;
    },
    async add(image, status, generation) {
      const id = randomUUID();
      await writeFile(join(root, 'images', `${id}.jpg`), image.data);
      if (state.event.paused || state.event.generation !== generation) { await unlink(join(root, 'images', `${id}.jpg`)); fail(423, 'The wall is paused or has been reset. Try again soon.'); }
      const row = { id, event_id: defaultEvent.id, object_path: `${id}.jpg`, status: state.event.moderation ? 'pending' : 'approved', width: image.width, height: image.height, created_at: new Date().toISOString() };
      state.photos.push(row); await save(); return row;
    },
    async asset(image) {
      const id = randomUUID();
      await writeFile(join(root, 'images', `${id}.jpg`), image.data);
      return `/api/asset/${id}.jpg`;
    },
    async readAsset(path) { return readFile(join(root, 'images', path)); },
    async approve(id) { const row = state.photos.find(p => p.id === id && p.status === 'pending'); if (row) { row.status = 'approved'; await save(); } return row; },
    async remove(id) {
      const row = state.photos.find(p => p.id === id);
      if (!row) fail(404, 'Photo not found.');
      row.status = 'deleted'; await save();
      await unlink(join(root, 'images', row.object_path)).catch(e => { if (e.code !== 'ENOENT') throw e; });
    },
    async reset() {
      for (const p of [...state.photos]) await this.remove(p.id);
      state.photos = []; state.event.generation++; await save(); return this.event();
    },
    async download(row) { return readFile(join(root, 'images', row.object_path)); },
    async photo(id, admin) {
      const row = state.photos.find(p => p.id === id && p.status !== 'deleted' && (admin || p.status === 'approved'));
      if (!row) fail(404, 'Photo not found.');
      return this.download(row);
    },
  };
}
