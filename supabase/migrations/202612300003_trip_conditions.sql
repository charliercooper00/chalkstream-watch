-- Keeps a small summary of the weather and river levels with each trip, filled in by the app.
begin;
alter table public.fishing_trips add column conditions jsonb
  check (conditions is null or (jsonb_typeof(conditions) = 'object' and octet_length(conditions::text) <= 4000));
grant update (conditions) on public.fishing_trips to authenticated;
commit;
