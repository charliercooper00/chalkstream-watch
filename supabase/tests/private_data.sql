begin;
create extension if not exists pgtap with schema extensions;
select plan(40);
insert into auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'a@example.test', '', now(), now()),
       ('00000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'b@example.test', '', now(), now());
insert into public.fishing_trips (id, user_id, fishing_date, river, notes)
values ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', '2026-01-01', 'Nadder', 'private');
insert into public.favourites (user_id, station_key) values ('00000000-0000-0000-0000-000000000002', 'private-station');
insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-000000000002', 'B');

insert into public.app_settings (name, value) values ('help_email', 'help@example.test');

insert into storage.objects (bucket_id, name) values ('trip-photos', '00000000-0000-0000-0000-000000000002/10000000-0000-0000-0000-000000000002_20000000-0000-0000-0000-000000000001.jpg');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
select is((select count(*) from public.fishing_trips), 0::bigint, 'A cannot read B trips');
select is((select count(*) from public.favourites), 0::bigint, 'A cannot read B favourites');
select is((select count(*) from public.profiles), 0::bigint, 'A cannot read B profile');
select throws_ok($$insert into public.fishing_trips (id,user_id,fishing_date,river) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','2026-01-01','Nadder')$$, '42501', null, 'A cannot insert trips for B');
select throws_ok($$insert into public.favourites (user_id,station_key) values ('00000000-0000-0000-0000-000000000002','other')$$, '42501', null, 'A cannot insert favourites for B');
select is_empty($$delete from public.fishing_trips returning id$$, 'A cannot delete B trips');
select is_empty($$delete from public.favourites returning station_key$$, 'A cannot delete B favourites');
select is_empty($$update public.fishing_trips set notes = 'changed' returning id$$, 'A cannot change B trips');
-- A can use their own diary, including the newer rivers and optional times.
select lives_ok($$insert into public.fishing_trips (id,user_id,fishing_date,river,start_time,end_time) values ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','2026-06-01','Test','18:30','21:15')$$, 'A can log a timed trip on the Test');
select lives_ok($$insert into public.fishing_trips (id,user_id,fishing_date,river) values ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','2026-06-02','Itchen')$$, 'A can log an Itchen trip without times');
select throws_ok($$insert into public.fishing_trips (id,user_id,fishing_date,river) values ('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001','2026-06-02','Thames')$$, '23514', null, 'unlisted rivers are rejected');
select is((select count(*) from public.fishing_trips), 2::bigint, 'A reads only their own trips');
select isnt_empty($$update public.fishing_trips set notes = 'corrected', end_time = '21:30' where id = '10000000-0000-0000-0000-000000000003' returning id$$, 'A can correct their own trip');
select throws_ok($$update public.fishing_trips set user_id = '00000000-0000-0000-0000-000000000002' where id = '10000000-0000-0000-0000-000000000003'$$, '42501', null, 'A cannot hand a trip to B');
select throws_ok($$update public.fishing_trips set river = 'Thames' where id = '10000000-0000-0000-0000-000000000003'$$, '23514', null, 'edits cannot use an unlisted river');
select isnt_empty($$update public.fishing_trips set conditions = '{"weather":{"temperature_c":14}}' where id = '10000000-0000-0000-0000-000000000003' returning id$$, 'A can store conditions with their own trip');
select throws_ok($$update public.fishing_trips set conditions = '[]' where id = '10000000-0000-0000-0000-000000000003'$$, '23514', null, 'conditions must be an object');
select throws_ok($$update public.fishing_trips set conditions = jsonb_build_object('x', repeat('y', 5000)) where id = '10000000-0000-0000-0000-000000000003'$$, '23514', null, 'conditions stay small');
select isnt_empty($$update public.fishing_trips set latitude = 51.11, longitude = -1.49 where id = '10000000-0000-0000-0000-000000000003' returning id$$, 'A can pin their own trip');
select throws_ok($$update public.fishing_trips set longitude = null where id = '10000000-0000-0000-0000-000000000003'$$, '23514', null, 'a pin needs both numbers');
select throws_ok($$update public.fishing_trips set latitude = 40 where id = '10000000-0000-0000-0000-000000000003'$$, '23514', null, 'a pin must be near these rivers');
select is_empty($$update public.fishing_trips set latitude = 51.11, longitude = -1.49 where id = '10000000-0000-0000-0000-000000000002' returning id$$, 'A cannot pin B trip');
select isnt_empty($$delete from public.fishing_trips where id = '10000000-0000-0000-0000-000000000003' returning id$$, 'A can delete their own trip');
select is_empty($$delete from public.fishing_trips where id = '10000000-0000-0000-0000-000000000002' returning id$$, 'A cannot delete B trip by its id');
select is((select value from public.app_settings where name = 'help_email'), 'help@example.test', 'signed-in people can read where to report a problem');
select throws_ok($$update public.app_settings set value = 'other@example.test'$$, '42501', null, 'signed-in people cannot change settings');
select throws_ok($$insert into public.app_settings values ('x', 'y')$$, '42501', null, 'signed-in people cannot add settings');
select is((select count(*) from storage.objects), 0::bigint, 'A cannot see B photos');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('trip-photos', '00000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000002_20000000-0000-0000-0000-000000000002.jpg')$$, 'A can add a photo');
select is((select count(*) from storage.objects), 1::bigint, 'A sees only their own photo');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('trip-photos', '00000000-0000-0000-0000-000000000002/10000000-0000-0000-0000-000000000002_20000000-0000-0000-0000-000000000003.jpg')$$, '42501', null, 'A cannot add a photo to B folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('trip-photos', '00000000-0000-0000-0000-000000000001/notes.txt')$$, '42501', null, 'only trip photos can be added');
delete from storage.objects;
reset role;
select is((select string_agg(name, ',') from storage.objects), '00000000-0000-0000-0000-000000000002/10000000-0000-0000-0000-000000000002_20000000-0000-0000-0000-000000000001.jpg', 'A removed only their own photo');
select is((select public from storage.buckets where id = 'trip-photos'), false, 'the photo store is private');
select is((select count(*) from public.fishing_trips where user_id = '00000000-0000-0000-0000-000000000002'), 1::bigint, 'B trip is untouched');
select is((select notes from public.fishing_trips where id = '10000000-0000-0000-0000-000000000002'), 'private', 'B notes are unchanged');
set local role anon;
select is((select count(*) from storage.objects), 0::bigint, 'signed-out visitors cannot see photos');
select throws_ok($$select * from public.app_settings$$, '42501', null, 'signed-out visitors cannot read settings');
select throws_ok($$select * from public.fishing_trips$$, '42501', null, 'signed-out visitors cannot read trips');
select is(public.awake(), true, 'the hourly update can ask whether the database is awake');
reset role;
select * from finish();
rollback;
