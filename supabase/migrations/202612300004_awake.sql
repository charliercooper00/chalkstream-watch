-- A harmless question the hourly update can ask, so a quiet spell does not pause a free project.
-- It reads no tables and always answers true.
begin;
create function public.awake() returns boolean language sql stable set search_path = '' as 'select true';
revoke all on function public.awake() from public;
grant execute on function public.awake() to anon, authenticated;
commit;
