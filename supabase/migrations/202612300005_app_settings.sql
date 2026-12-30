-- Small settings the app may show to people who are signed in, such as where to report a problem.
-- They are typed into the database by hand and never kept in this public repository.
begin;
create table public.app_settings (
  name text primary key check (char_length(name) <= 60),
  value text not null check (char_length(value) <= 300)
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from public, anon, authenticated;
grant select on public.app_settings to authenticated;
create policy app_settings_select on public.app_settings for select to authenticated using (true);
commit;
