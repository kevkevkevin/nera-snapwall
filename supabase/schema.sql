-- SnapWall MVP · run once in a fresh Supabase project using the SQL editor.
-- Service credentials belong ONLY on the server. All browser writes are denied.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table public.events (
  id uuid primary key,
  name text not null check (length(name) between 1 and 70),
  photo_max_edge integer not null default 3840 check (photo_max_edge between 1600 and 3840),
  subtitle text not null check (length(subtitle) between 1 and 120),
  hashtag text not null check (length(hashtag) between 1 and 40),
  moderation boolean not null default false,
  paused boolean not null default false,
  animation text not null default 'float' check (animation in ('float','zoom','slide')),
  accent text not null default '#f8ef2c' check (accent ~ '^#[a-fA-F0-9]{6}$'),
  logo_url text not null default '',
  background_url text not null default '',
  showcase_seconds integer not null default 5 check (showcase_seconds between 2 and 15),
  generation integer not null default 0,
  resetting boolean not null default false
);

create table public.admin_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  object_path text not null unique,
  status text not null check (status in ('pending','approved','deleted')),
  width integer not null check (width between 160 and 3840),
  height integer not null check (height between 160 and 3840),
  created_at timestamptz not null default now()
);
create index photos_event_status_time on public.photos(event_id, status, created_at desc);
create index photos_event_time on public.photos(event_id, created_at desc);

create table private.upload_limits (
  key text primary key check (length(key) = 64),
  count integer not null,
  resets_at timestamptz not null
);
create index upload_limits_expiry on private.upload_limits(resets_at);

alter table public.events enable row level security;
alter table public.photos enable row level security;
alter table public.admin_members enable row level security;
alter table private.upload_limits enable row level security;

revoke all on public.events, public.photos, public.admin_members from anon, authenticated;
grant select on public.events, public.photos, public.admin_members to anon, authenticated;
grant all on public.events, public.photos, public.admin_members, private.upload_limits to service_role;

create policy "Public event branding" on public.events for select to anon, authenticated using (true);
create policy "Only approved photo metadata" on public.photos for select to anon, authenticated using (status = 'approved');
create policy "Admins can see their own membership" on public.admin_members for select to authenticated using (user_id = (select auth.uid()));
-- No INSERT / UPDATE / DELETE policies for browser roles. There are deliberately
-- no storage.objects policies: the private bucket is exclusively server-managed.

create function public.consume_upload_quota(p_key text, p_limit integer, p_seconds integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare accepted boolean;
begin
  if p_limit < 1 or p_seconds < 1 or p_seconds > 3600 then raise exception 'Invalid quota'; end if;
  delete from private.upload_limits where resets_at < now() - interval '1 day';
  insert into private.upload_limits as q (key, count, resets_at)
  values (p_key, 1, now() + make_interval(secs => p_seconds))
  on conflict (key) do update set
    count = case when q.resets_at <= now() then 1 else q.count + 1 end,
    resets_at = case when q.resets_at <= now() then now() + make_interval(secs => p_seconds) else q.resets_at end
  returning count <= p_limit into accepted;
  return accepted;
end;
$$;
revoke all on function public.consume_upload_quota(text,integer,integer) from public, anon, authenticated;
grant execute on function public.consume_upload_quota(text,integer,integer) to service_role;

-- Serialize upload finalization against pauses and resets. Moderation is read
-- inside this transaction, never accepted from a guest's request.
create function public.finalize_photo(p_id uuid, p_event uuid, p_path text, p_width integer, p_height integer, p_generation integer)
returns public.photos language plpgsql security invoker set search_path = '' as $$
declare event_row public.events; photo_row public.photos;
begin
  select * into strict event_row from public.events where id = p_event for update;
  if event_row.paused or event_row.resetting or event_row.generation <> p_generation then
    raise exception 'The wall is paused or has been reset';
  end if;
  insert into public.photos(id,event_id,object_path,width,height,status)
  values(p_id,p_event,p_path,p_width,p_height,case when event_row.moderation then 'pending' else 'approved' end)
  returning * into photo_row;
  return photo_row;
end;
$$;
revoke all on function public.finalize_photo(uuid,uuid,text,integer,integer,integer) from public, anon, authenticated;
grant execute on function public.finalize_photo(uuid,uuid,text,integer,integer,integer) to service_role;

create function public.begin_wall_reset(p_event uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare is_paused boolean;
begin
  select paused into strict is_paused from public.events where id = p_event for update;
  if not is_paused then raise exception 'Pause submissions before resetting'; end if;
  update public.events set generation = generation + 1, resetting = true where id = p_event;
  update public.photos set status = 'deleted' where event_id = p_event;
end;
$$;
revoke all on function public.begin_wall_reset(uuid) from public, anon, authenticated;
grant execute on function public.begin_wall_reset(uuid) to service_role;

insert into public.events(id,name,subtitle,hashtag)
values('11111111-1111-4111-8111-111111111111','Fire Up Your Talent!','One room. A thousand perspectives.','#MadeOfMoments');

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('snapwall','snapwall',false,4194304,array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 4194304, allowed_mime_types = array['image/jpeg'];

-- Realtime is a notification mechanism; clients reconcile through /api/state.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.photos, public.events;
  end if;
end;
$$;
commit;

-- AFTER creating an admin in Supabase Authentication → Users, run:
-- insert into public.admin_members(user_id)
-- select id from auth.users where email = 'YOUR_ADMIN_EMAIL';
-- Disable public email signups in Authentication settings.
