begin;
create table notes_internal.registration_rates (
 scope text not null, window_at timestamptz not null, attempts integer not null default 1,
 primary key(scope,window_at)
);
create function public.notes_registration_allowed(fingerprint text, owner_code text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare bucket timestamptz := date_bin('10 min',now(),timestamptz '2000-01-01'); total integer; attempts_here integer;
begin
 if fingerprint is null or fingerprint !~ '^[a-f0-9]{64}$' then return false; end if;
 delete from notes_internal.registration_rates where window_at < now() - interval '1 day';
 insert into notes_internal.registration_rates as rr(scope,window_at) values('global',bucket)
 on conflict(scope,window_at) do update set attempts=rr.attempts+1 returning attempts into total;
 if total>60 then return false; end if;
 insert into notes_internal.registration_rates as rr(scope,window_at) values(fingerprint,bucket)
 on conflict(scope,window_at) do update set attempts=rr.attempts+1 returning attempts into attempts_here;
 if attempts_here>8 then return false; end if;
 if owner_code is null then return true; end if;
 return length(owner_code)=48 and exists(select 1 from notes_internal.owner_setup
   where email='ege-canturk@accounts.egecanturk.dev' and expires_at>now()
   and token_hash=extensions.digest(owner_code,'sha256'));
end $$;
revoke all on function public.notes_registration_allowed(text,text) from public,anon,authenticated;
grant execute on function public.notes_registration_allowed(text,text) to service_role;
create or replace function public.notes_request_access() returns void
 language plpgsql security definer set search_path = '' as $$
 declare account_name text;
 begin
  select email into account_name from auth.users where id=auth.uid() and email_confirmed_at is not null and not is_anonymous;
  if account_name is null or account_name !~ '^[a-z0-9][a-z0-9-]{2,23}@accounts\.egecanturk\.dev$' then raise exception 'Valid Notes account required'; end if;
  insert into public.notes_members(user_id,email) values(auth.uid(),account_name) on conflict(user_id) do nothing;
 end;
 $$;
commit;
