import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

let db;
const event = '11111111-1111-4111-8111-111111111111';
before(async () => {
  db = new PGlite();
  // Minimal Supabase-owned schemas. Application DDL below is the actual schema.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  `);
  await db.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
});
after(async () => db?.close());
async function asRole(role, sql) {
  try { await db.exec(`set role ${role}`); return await db.query(sql); }
  finally { await db.exec('reset role'); }
}
test('every app table has RLS; storage is private', async () => {
  const result = await db.query("select relrowsecurity from pg_class where oid in ('public.events'::regclass,'public.photos'::regclass,'public.admin_members'::regclass,'private.upload_limits'::regclass)");
  assert.equal(result.rows.length, 4); assert.ok(result.rows.every(r => r.relrowsecurity));
  assert.equal((await db.query('select public from storage.buckets')).rows[0].public, false);
});

test('resolution upgrade accepts 4K, preserves existing rows and leaves access controls intact', async () => {
  await db.exec('alter table public.events drop column photo_max_edge');
  await db.exec(`alter table public.photos drop constraint photos_width_check, drop constraint photos_height_check,
    add constraint photos_width_check check(width between 160 and 1600), add constraint photos_height_check check(height between 160 and 1600)`);
  await db.exec(`insert into public.photos(event_id,object_path,status,width,height) values('${event}','quality-existing.jpg','deleted',1600,900)`);
  await assert.rejects(db.exec(`insert into public.photos(event_id,object_path,status,width,height) values('${event}','quality-4k.jpg','deleted',3840,2160)`), /check constraint/);
  await db.exec(await readFile(new URL('../supabase/photo-quality.sql', import.meta.url), 'utf8'));
  assert.equal((await db.query('select photo_max_edge from public.events')).rows[0].photo_max_edge, 3840);
  await db.exec(`insert into public.photos(event_id,object_path,status,width,height) values('${event}','quality-4k.jpg','deleted',3840,2160)`);
  assert.equal((await db.query("select count(*)::int as count from public.photos where object_path like 'quality-%'")).rows[0].count, 2);
  await assert.rejects(db.exec(`insert into public.photos(event_id,object_path,status,width,height) values('${event}','quality-too-large.jpg','deleted',3841,2160)`), /check constraint/);
  await assert.rejects(asRole('anon', `insert into public.photos(event_id,object_path,status,width,height) values('${event}','quality-anon.jpg','approved',3840,2160)`), /permission denied/);
  assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.photos'::regclass")).rows[0].relrowsecurity, true);
});
test('anonymous readers see only approved photos and cannot write or run privileged RPCs', async () => {
  await db.exec(`insert into public.photos(event_id,object_path,status,width,height) values('${event}','approved.jpg','approved',300,300),('${event}','pending.jpg','pending',300,300)`);
  const result = await asRole('anon', 'select * from public.photos'); assert.equal(result.rows.length, 1); assert.equal(result.rows[0].status, 'approved');
  await assert.rejects(asRole('anon', `update public.events set paused=true`), /permission denied/);
  await assert.rejects(asRole('anon', `insert into public.photos(event_id,object_path,status,width,height) values('${event}','evil.jpg','approved',300,300)`), /permission denied/);
  await assert.rejects(asRole('authenticated', `select public.consume_upload_quota('${'a'.repeat(64)}',3,60)`), /permission denied/);
  await assert.rejects(asRole('anon', `select public.begin_wall_reset('${event}')`), /permission denied/);
});
test('membership is visible only to its owner and cannot be self-assigned', async () => {
  const id = '22222222-2222-4222-8222-222222222222';
  await db.exec(`insert into auth.users values('${id}','admin@example.com'); insert into public.admin_members(user_id) values('${id}')`);
  assert.equal((await asRole('anon', 'select * from public.admin_members')).rows.length, 0);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  assert.equal((await asRole('authenticated', 'select * from public.admin_members')).rows.length, 1);
  await assert.rejects(asRole('authenticated', `insert into public.admin_members(user_id) values('${id}')`), /permission denied/);
  await db.exec("select set_config('request.jwt.claim.sub','',false)");
  assert.equal((await asRole('authenticated', 'select * from public.admin_members')).rows.length, 0);
});
test('quota RPC permits exactly three attempts, then expires', async () => {
  const values = [];
  for (let i = 0; i < 6; i++) values.push((await asRole('service_role', `select public.consume_upload_quota('${'b'.repeat(64)}',3,60) as ok`)).rows[0].ok);
  assert.deepEqual(values, [true,true,true,false,false,false]);
  await db.exec("update private.upload_limits set resets_at=now()-interval '1 second'");
  assert.equal((await asRole('service_role', `select public.consume_upload_quota('${'b'.repeat(64)}',3,60) as ok`)).rows[0].ok, true);
});
test('finalization enforces current moderation, pause and reset generation', async () => {
  await db.exec('update public.events set moderation=true');
  const call = `select (public.finalize_photo(gen_random_uuid(),'${event}',gen_random_uuid()::text,300,300,0)).status`;
  assert.equal((await asRole('service_role', call)).rows[0].status, 'pending');
  await db.exec('update public.events set paused=true');
  await assert.rejects(asRole('service_role', call), /paused or has been reset/);
  await asRole('service_role', `select public.begin_wall_reset('${event}')`);
  assert.equal((await db.query('select generation from public.events')).rows[0].generation, 1);
  assert.equal((await asRole('anon', 'select * from public.photos')).rows.length, 0);
  await db.exec('update public.events set resetting=false,paused=false');
  await assert.rejects(asRole('service_role', call), /paused or has been reset/);
});
