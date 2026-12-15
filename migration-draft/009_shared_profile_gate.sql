begin;
create function public.study_rift_create_shared_profile(account_id uuid, chosen_name text)
returns text language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from notes_internal.rift_transition where enabled) then return 'not_open'; end if;
 if chosen_name is null or chosen_name !~ '^[a-z0-9_]{3,24}$' or not exists(
  select 1 from auth.users where id=account_id and not is_anonymous and email_confirmed_at is not null and email like '%@accounts.egecanturk.dev'
 ) then return 'invalid'; end if;
 insert into public.study_rift_profiles(user_id,username,display_name,recovery_enabled)
 values(account_id,chosen_name,chosen_name,false);
 return 'created';
exception when unique_violation then return 'conflict';
end $$;
revoke all on function public.study_rift_create_shared_profile(uuid,text) from public,anon,authenticated;
grant execute on function public.study_rift_create_shared_profile(uuid,text) to service_role;
commit;
