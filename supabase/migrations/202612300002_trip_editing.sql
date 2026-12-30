-- Lets people correct their own trips. The id, owner and creation time cannot be changed.
begin;
grant update (fishing_date, start_time, end_time, river, location, species, catch_count, method, notes)
  on public.fishing_trips to authenticated;
create policy trips_update on public.fishing_trips for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
commit;
