begin;
drop policy notes_storage_read on storage.objects;
create policy notes_storage_owner_read on storage.objects for select to authenticated using (
 bucket_id = 'notes-private' and (select public.notes_is_owner())
);
commit;
