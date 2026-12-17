-- Run on an existing SnapWall database to enable up to 3840 px photo uploads.
-- Expands only the image dimensions; RLS, grants and the private 4 MiB bucket stay intact.
begin;
alter table public.photos
  drop constraint photos_width_check,
  drop constraint photos_height_check,
  add constraint photos_width_check check (width between 160 and 3840),
  add constraint photos_height_check check (height between 160 and 3840);
alter table public.events add column if not exists photo_max_edge integer
  not null default 3840 check (photo_max_edge between 1600 and 3840);
commit;

select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.photos'::regclass and conname in ('photos_width_check','photos_height_check');
select id, photo_max_edge from public.events;
