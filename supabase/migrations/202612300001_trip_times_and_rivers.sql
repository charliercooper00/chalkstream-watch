-- Adds the Test and Itchen, and optional start and finish times (UK clock time) to trips.
-- Safe to run on a project that already holds trips: existing rows keep blank times.
begin;
alter table public.fishing_trips drop constraint fishing_trips_river_check;
alter table public.fishing_trips add constraint fishing_trips_river_check
  check (river in ('Hampshire Avon', 'Nadder', 'Wylye', 'Bourne', 'Ebble', 'Test', 'Itchen'));
alter table public.fishing_trips add column start_time time, add column end_time time;
commit;
