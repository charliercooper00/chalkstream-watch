-- Private photos for trips. Each file is saved as <owner>/<trip>_<photo>.jpg, and only the owner can reach that folder.
-- The app shrinks photos first; the size limit is a backstop.
begin;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('trip-photos', 'trip-photos', false, 1000000, array['image/jpeg']);
create policy trip_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'trip-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy trip_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-photos' and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}_[0-9a-f-]{36}\.jpg$');
create policy trip_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'trip-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
commit;
