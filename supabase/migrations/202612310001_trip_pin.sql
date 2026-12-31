-- Lets a trip keep a pin on the map. Both numbers or neither, and only around these rivers.
begin;
alter table public.fishing_trips
  add column latitude double precision, add column longitude double precision,
  add constraint fishing_trips_pin check (
    (latitude is null and longitude is null)
    or (latitude is not null and longitude is not null and latitude between 50.5 and 51.6 and longitude between -2.6 and -0.9));
grant update (latitude, longitude) on public.fishing_trips to authenticated;
commit;
