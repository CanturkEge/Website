begin;
create table public.notes_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 email text not null,
 status text not null default 'pending' check (status in ('pending','approved','denied')),
 created_at timestamptz not null default now()
);
create table public.notes_owners (user_id uuid primary key references auth.users(id) on delete cascade);
create function public.notes_is_owner() returns boolean
 language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.notes_owners where user_id = auth.uid())
 $$;
create function public.notes_can_read() returns boolean
 language sql stable security definer set search_path = '' as $$
 select public.notes_is_owner() or exists(select 1 from public.notes_members where user_id = auth.uid() and status='approved')
 $$;
create function public.notes_request_access() returns void
 language plpgsql security definer set search_path = '' as $$
 declare confirmed_email text;
 begin
  select email into confirmed_email from auth.users where id=auth.uid() and email_confirmed_at is not null and not is_anonymous;
  if confirmed_email is null then raise exception 'Verified account required'; end if;
  insert into public.notes_members(user_id,email) values(auth.uid(),confirmed_email) on conflict(user_id) do nothing;
 end;
 $$;
create table public.notes_docs (
 id uuid primary key default gen_random_uuid(),
 title text not null check (length(title) between 1 and 200),
 course text not null check (length(course) between 1 and 100),
 description text not null default '' check(length(description)<=600),
 file_path text unique not null check (file_path ~ '^[0-9a-f-]{36}\.pdf$'),
 source_ref text unique check(length(source_ref)<=150),
 updated_at timestamptz not null default now()
);
alter table public.notes_members enable row level security;
alter table public.notes_owners enable row level security;
alter table public.notes_docs enable row level security;
revoke all on public.notes_members, public.notes_owners, public.notes_docs from public,anon,authenticated;
grant select on public.notes_members to authenticated;
grant update(status) on public.notes_members to authenticated;
grant select,insert,update,delete on public.notes_docs to authenticated;
revoke all on function public.notes_is_owner(),public.notes_can_read(),public.notes_request_access() from public,anon,authenticated;
grant execute on function public.notes_is_owner(),public.notes_can_read(),public.notes_request_access() to authenticated;
create policy notes_members_read on public.notes_members for select to authenticated using (user_id=(select auth.uid()) or (select public.notes_is_owner()));
create policy notes_members_admin on public.notes_members for update to authenticated using ((select public.notes_is_owner())) with check ((select public.notes_is_owner()));
create policy notes_docs_read on public.notes_docs for select to authenticated using ((select public.notes_can_read()));
create policy notes_docs_insert on public.notes_docs for insert to authenticated with check ((select public.notes_is_owner()));
create policy notes_docs_update on public.notes_docs for update to authenticated using ((select public.notes_is_owner())) with check ((select public.notes_is_owner()));
create policy notes_docs_delete on public.notes_docs for delete to authenticated using ((select public.notes_is_owner()));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('notes-private','notes-private',false,20971520,array['application/pdf']);
create policy notes_storage_read on storage.objects for select to authenticated using (
 bucket_id='notes-private' and ((select public.notes_is_owner()) or
 ((select public.notes_can_read()) and exists(select 1 from public.notes_docs d where d.file_path=objects.name)))
);
create policy notes_storage_insert on storage.objects for insert to authenticated with check (bucket_id='notes-private' and (select public.notes_is_owner()) and name ~ '^[0-9a-f-]{36}\.pdf$');
create policy notes_storage_delete on storage.objects for delete to authenticated using (bucket_id='notes-private' and (select public.notes_is_owner()));
commit;
