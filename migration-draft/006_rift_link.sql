begin;
-- Staging only: leave disabled while the original game remains writable.
create table notes_internal.rift_transition (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into notes_internal.rift_transition default values;
create table notes_internal.rift_account_links (
 original_user uuid primary key,
 unified_user uuid unique not null references auth.users(id) on delete restrict,
 imported_at timestamptz not null default now()
);
create function public.study_rift_import_verified(
 original_id uuid, unified_id uuid, old_name text, display text,
 payload jsonb, old_revision bigint, saved_at timestamptz
) returns text language plpgsql security definer set search_path='' as $$
declare linked uuid; auth_email text;
begin
 if not exists(select 1 from notes_internal.rift_transition where enabled) then return 'not_open'; end if;
 perform pg_advisory_xact_lock(hashtextextended(original_id::text,0));
 select unified_user into linked from notes_internal.rift_account_links where original_user=original_id;
 if linked=unified_id then return 'already_linked'; end if;
 if linked is not null or exists(select 1 from notes_internal.rift_account_links where unified_user=unified_id)
 then return 'conflict'; end if;
 select email into auth_email from auth.users where id=unified_id and email_confirmed_at is not null and not is_anonymous;
 if auth_email is null or auth_email !~ '^[a-z0-9][a-z0-9-]{2,23}@accounts\.egecanturk\.dev$' then return 'bad_target'; end if;
 if old_name !~ '^[a-z0-9_]{3,24}$' then return 'bad_source'; end if;
 if exists(select 1 from public.study_rift_profiles where user_id=unified_id)
    or exists(select 1 from public.study_rift_saves where user_id=unified_id)
 then return 'new_progress_exists'; end if;
 insert into public.study_rift_profiles(user_id,username,display_name,recovery_enabled)
 values(unified_id,old_name,coalesce(nullif(left(trim(display),24),''),old_name),false);
 if payload is not null then
  insert into public.study_rift_saves(user_id,state,revision,updated_at)
  values(unified_id,payload,greatest(1,old_revision),coalesce(saved_at,now()));
 end if;
 insert into notes_internal.rift_account_links(original_user,unified_user) values(original_id,unified_id);
 return 'linked';
exception when unique_violation then return 'conflict';
end $$;
revoke all on function public.study_rift_import_verified(uuid,uuid,text,text,jsonb,bigint,timestamptz) from public,anon,authenticated;
grant execute on function public.study_rift_import_verified(uuid,uuid,text,text,jsonb,bigint,timestamptz) to service_role;
commit;
