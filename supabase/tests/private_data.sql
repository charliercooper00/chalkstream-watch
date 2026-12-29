begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
insert into auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'a@example.test', '', now(), now()),
       ('00000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'b@example.test', '', now(), now());
insert into public.fishing_trips (id, user_id, fishing_date, river, notes)
values ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', '2026-01-01', 'Nadder', 'private');
insert into public.favourites (user_id, station_key) values ('00000000-0000-0000-0000-000000000002', 'private-station');
insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-000000000002', 'B');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
select is((select count(*) from public.fishing_trips), 0::bigint, 'A cannot read B trips');
select is((select count(*) from public.favourites), 0::bigint, 'A cannot read B favourites');
select is((select count(*) from public.profiles), 0::bigint, 'A cannot read B profile');
select throws_ok($$insert into public.fishing_trips (id,user_id,fishing_date,river) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','2026-01-01','Nadder')$$, '42501', null, 'A cannot insert trips for B');
select throws_ok($$insert into public.favourites (user_id,station_key) values ('00000000-0000-0000-0000-000000000002','other')$$, '42501', null, 'A cannot insert favourites for B');
select is_empty($$delete from public.fishing_trips returning id$$, 'A cannot delete B trips');
select is_empty($$delete from public.favourites returning station_key$$, 'A cannot delete B favourites');
select throws_ok($$update public.fishing_trips set notes = 'changed'$$, '42501', null, 'trip updates are not granted');
reset role;
select * from finish();
rollback;
