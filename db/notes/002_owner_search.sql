begin;
create schema if not exists notes_internal;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create table notes_internal.owner_setup (
 key boolean primary key default true check(key),
 email text not null,
 token_hash bytea not null,
 expires_at timestamptz not null
);
revoke all on schema notes_internal from public, anon, authenticated;
create function public.notes_claim_owner(activation_code text) returns boolean
language plpgsql security definer set search_path='' as $$
declare verified_email text;
begin
 select email into verified_email from auth.users where id=auth.uid() and email_confirmed_at is not null and not is_anonymous;
 if verified_email is null or activation_code is null or length(activation_code)<>48 then return false; end if;
 delete from notes_internal.owner_setup
 where lower(email)=lower(verified_email) and expires_at > now()
 and token_hash=extensions.digest(activation_code,'sha256');
 if not found then return false; end if;
 insert into public.notes_owners(user_id) values(auth.uid()) on conflict do nothing;
 return true;
end $$;
revoke all on function public.notes_claim_owner(text) from public,anon,authenticated;
grant execute on function public.notes_claim_owner(text) to authenticated;
alter table public.notes_docs add column search_body text not null default '' check(length(search_body)<=120000);
alter table public.notes_docs add column search_vector tsvector generated always as
 (to_tsvector('simple'::regconfig, title || ' ' || course || ' ' || description || ' ' || search_body)) stored;
create index notes_search_index on public.notes_docs using gin(search_vector);
commit;
