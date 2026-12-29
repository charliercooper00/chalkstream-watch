-- Apply only to a private test project first; configure Auth separately.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80)
);
create table public.favourites (
  user_id uuid not null references auth.users(id) on delete cascade,
  station_key text not null check (char_length(station_key) between 1 and 300),
  created_at timestamptz not null default now(),
  primary key (user_id, station_key)
);
create table public.fishing_trips (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  fishing_date date not null,
  river text not null check (river in ('Hampshire Avon', 'Nadder', 'Wylye', 'Bourne', 'Ebble')),
  location text not null default '' check (char_length(location) <= 120),
  species text not null default '' check (char_length(species) <= 100),
  catch_count integer not null default 0 check (catch_count between 0 and 999),
  method text not null default '' check (char_length(method) <= 120),
  notes text not null default '' check (char_length(notes) <= 5000),
  created_at timestamptz not null default now()
);
create index fishing_trips_user_date on public.fishing_trips (user_id, fishing_date desc);

alter table public.profiles enable row level security;
alter table public.favourites enable row level security;
alter table public.fishing_trips enable row level security;
revoke all on public.profiles, public.favourites, public.fishing_trips from public, anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, delete on public.favourites to authenticated;
grant select, insert, delete on public.fishing_trips to authenticated;

create policy profiles_select on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy profiles_insert on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy profiles_update on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy favourites_select on public.favourites for select to authenticated using ((select auth.uid()) = user_id);
create policy favourites_insert on public.favourites for insert to authenticated with check ((select auth.uid()) = user_id);
create policy favourites_delete on public.favourites for delete to authenticated using ((select auth.uid()) = user_id);
create policy trips_select on public.fishing_trips for select to authenticated using ((select auth.uid()) = user_id);
create policy trips_insert on public.fishing_trips for insert to authenticated with check ((select auth.uid()) = user_id);
create policy trips_delete on public.fishing_trips for delete to authenticated using ((select auth.uid()) = user_id);
