-- D&D account moderation. Soft deletion preserves campaign data and the account ID.
create schema if not exists kadim_moderation_v85;
revoke all on schema kadim_moderation_v85 from public, anon, authenticated;

create table kadim_moderation_v85.restrictions (
  user_id uuid primary key references public.accounts(id) on delete cascade,
  banned boolean not null default false,
  timeout_until timestamptz,
  timeout_minutes integer,
  restriction_reason text,
  deleted_at timestamptz,
  delete_reason text
);
create table kadim_moderation_v85.audit (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  username text not null,
  actor text not null check (actor in ('admin', 'self')),
  action text not null check (action in ('timeout', 'ban', 'lift', 'delete', 'restore')),
  reason text,
  timeout_until timestamptz,
  created_at timestamptz not null
);
create table kadim_moderation_v85.revoked_sessions (
  token_hash text primary key,
  user_id uuid not null references public.accounts(id) on delete cascade,
  expires_at timestamptz not null
);
create index on kadim_moderation_v85.revoked_sessions(user_id);
create index on kadim_moderation_v85.revoked_sessions(expires_at);
alter table kadim_moderation_v85.restrictions enable row level security;
alter table kadim_moderation_v85.audit enable row level security;
alter table kadim_moderation_v85.revoked_sessions enable row level security;

create function kadim_moderation_v85.notice(p_user uuid) returns text
language sql stable set search_path='' as $$
  select case
    when r.deleted_at is not null then
      'Bu hesap silinmiş. ' ||
      case when r.deleted_at + interval '30 days' > now()
        then 'Yönetici ' || to_char((r.deleted_at + interval '30 days') at time zone 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI') ||
          ' (TSİ) tarihine kadar hesabı geri açabilir.'
        else '30 günlük geri alma süresi doldu.' end
    when r.banned then 'Hesabınız süresiz uzaklaştırıldı. Sebep: ' || r.restriction_reason
    when r.timeout_until > now() then
      'Hesabınız ' || r.timeout_minutes || ' dakika süreyle uzaklaştırıldı. Bitiş: ' ||
      to_char(r.timeout_until at time zone 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI') ||
      ' (TSİ). Sebep: ' || r.restriction_reason
  end from kadim_moderation_v85.restrictions r where r.user_id=p_user
$$;

create function kadim_moderation_v85.revoke_sessions(p_user uuid) returns void
language sql set search_path='' as $$
  with revoked as (
    delete from public.account_sessions_v54 where user_id=p_user returning token_hash,user_id,expires_at
  )
  insert into kadim_moderation_v85.revoked_sessions(token_hash,user_id,expires_at)
  select token_hash,user_id,expires_at from revoked where expires_at>now()
  on conflict (token_hash) do nothing
$$;

-- Lock the account while authenticating so a concurrent ban/delete cannot leave a fresh session behind.
create or replace function public.account_login_v54(p_username text,p_password text)
returns table(user_id uuid, display_name text, session_token text)
language plpgsql security definer set search_path='' as $$
declare
  target public.accounts%rowtype;
  message text;
  token text;
begin
  select a.* into target from public.accounts a
    where a.username=lower(trim(p_username)) and a.password_hash=extensions.crypt(p_password,a.password_hash)
    for update;
  if not found then return; end if;
  message:=kadim_moderation_v85.notice(target.id);
  if message is not null then raise sqlstate 'PT403' using message=message; end if;

  delete from public.account_sessions_v54 where expires_at<=now();
  delete from kadim_moderation_v85.revoked_sessions where expires_at<=now();
  token:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.account_sessions_v54(user_id,token_hash)
    values(target.id,encode(extensions.digest(token,'sha256'),'hex'));
  return query select target.id,target.display_name,token;
end
$$;

create or replace function public.account_login(p_username text,p_password text)
returns table(user_id uuid,display_name text)
language sql security definer set search_path='' as $$
  select a.id,a.display_name from public.accounts a
   where a.username=lower(trim(p_username)) and a.password_hash=extensions.crypt(p_password,a.password_hash)
     and kadim_moderation_v85.notice(a.id) is null
$$;

create function public.account_status_v85(p_session_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  hash text:=encode(extensions.digest(coalesce(p_session_token,''),'sha256'),'hex');
  account_id uuid;
  message text;
begin
  select s.user_id into account_id from public.account_sessions_v54 s
    where s.token_hash=hash and s.expires_at>now();
  if found then
    message:=kadim_moderation_v85.notice(account_id);
    if message is null then return jsonb_build_object('active',true); end if;
  else
    select r.user_id into account_id from kadim_moderation_v85.revoked_sessions r
      where r.token_hash=hash and r.expires_at>now();
    message:=kadim_moderation_v85.notice(account_id);
  end if;
  return jsonb_build_object('active',false,'message',coalesce(message,'Oturum sona erdi. Lütfen tekrar giriş yapın.'));
end
$$;

create function public.account_delete_self_v85(p_session_token text,p_password text,p_confirm_username text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  account_id uuid:=public.v66_session_user(p_session_token);
  target public.accounts%rowtype;
  action_at timestamptz;
begin
  select a.* into target from public.accounts a where a.id=account_id for update;
  if not found or public.v66_session_user(p_session_token) is distinct from account_id
     or kadim_moderation_v85.notice(account_id) is not null then
    raise sqlstate 'PT401' using message='Oturum geçersiz. Tekrar giriş yapın.';
  end if;
  if target.password_hash is distinct from extensions.crypt(p_password,target.password_hash)
     or target.username is distinct from lower(trim(p_confirm_username)) then
    raise sqlstate 'PT400' using message='Kullanıcı adı veya şifre yanlış.';
  end if;
  action_at:=clock_timestamp();
  insert into kadim_moderation_v85.restrictions(user_id,deleted_at,delete_reason)
    values(account_id,action_at,'Hesap sahibi istedi.')
    on conflict(user_id) do update set deleted_at=excluded.deleted_at,delete_reason=excluded.delete_reason;
  perform kadim_moderation_v85.revoke_sessions(account_id);
  insert into kadim_moderation_v85.audit(user_id,username,actor,action,reason,created_at)
    values(account_id,target.username,'self','delete','Hesap sahibi istedi.',action_at);
  return true;
end
$$;

create function public.kadim_admin_user_list_v85(p_username text,p_password text,p_search text,p_deleted boolean,p_offset integer)
returns table(id uuid,username text,display_name text,created_at timestamptz,campaign_count bigint,
              dm_count bigint,status text,reason text,timeout_until timestamptz,deleted_at timestamptz,can_restore boolean)
language plpgsql security invoker set search_path='' as $$
begin
  if not public.kadim_admin_valid(p_username,p_password) then raise sqlstate 'PT401' using message='Admin girişi reddedildi'; end if;
  return query
  select a.id,a.username,a.display_name,a.created_at,
    (select count(*) from public.campaign_members m where m.user_id=a.id),
    (select count(*) from public.campaign_members m where m.user_id=a.id and m.role='dm'),
    case when r.deleted_at is not null then 'deleted' when r.banned then 'banned'
         when r.timeout_until>now() then 'timeout' else 'active' end,
    case when r.deleted_at is not null then r.delete_reason
         when r.banned or r.timeout_until>now() then r.restriction_reason end,
    r.timeout_until,r.deleted_at,coalesce(r.deleted_at+interval '30 days'>now(),false)
  from public.accounts a left join kadim_moderation_v85.restrictions r on r.user_id=a.id
  where (r.deleted_at is not null)=coalesce(p_deleted,false)
    and (strpos(lower(a.username),lower(coalesce(p_search,'')))>0
      or strpos(lower(a.display_name),lower(coalesce(p_search,'')))>0)
  order by a.created_at desc nulls last,a.id
  limit 26 offset greatest(0,p_offset);
end
$$;

create function public.kadim_admin_user_audit_v85(p_username text,p_password text,p_offset integer)
returns table(id bigint,user_id uuid,username text,actor text,action text,reason text,
              timeout_until timestamptz,created_at timestamptz,can_restore boolean)
language plpgsql security invoker set search_path='' as $$
begin
  if not public.kadim_admin_valid(p_username,p_password) then raise sqlstate 'PT401' using message='Admin girişi reddedildi'; end if;
  return query
    select l.id,l.user_id,l.username,l.actor,l.action,l.reason,l.timeout_until,l.created_at,
      coalesce(l.action='delete' and l.created_at=r.deleted_at and r.deleted_at+interval '30 days'>now(),false)
    from kadim_moderation_v85.audit l left join kadim_moderation_v85.restrictions r on r.user_id=l.user_id
    order by l.id desc limit 26 offset greatest(0,p_offset);
end
$$;

create function public.kadim_admin_user_action_v85(
  p_username text,p_password text,p_target uuid,p_action text,p_reason text,p_minutes integer,p_deleted_at timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  target public.accounts%rowtype;
  previous kadim_moderation_v85.restrictions%rowtype;
  reason text:=nullif(trim(p_reason),'');
  action_at timestamptz;
  expires timestamptz;
begin
  if not public.kadim_admin_valid(p_username,p_password) then raise sqlstate 'PT401' using message='Admin girişi reddedildi'; end if;
  if p_action is null or p_action not in ('timeout','ban','lift','delete','restore') then
    raise sqlstate 'PT400' using message='Geçersiz işlem.';
  end if;
  if (p_action in ('timeout','ban','delete') and reason is null) or length(reason)>500 then
    raise sqlstate 'PT400' using message='1–500 karakterlik bir sebep yazın.';
  end if;
  if p_action='timeout' and (p_minutes is null or p_minutes not between 1 and 43200) then
    raise sqlstate 'PT400' using message='Uzaklaştırma süresi 1 dakika ile 30 gün arasında olmalı.';
  end if;
  select a.* into target from public.accounts a where a.id=p_target for update;
  if not found then raise sqlstate 'PT404' using message='Hesap bulunamadı.'; end if;
  action_at:=clock_timestamp();
  select r.* into previous from kadim_moderation_v85.restrictions r where r.user_id=p_target;
  if p_action='restore' then
    if previous.deleted_at is null or previous.deleted_at is distinct from p_deleted_at
       or previous.deleted_at+interval '30 days'<=action_at then
      raise sqlstate 'PT409' using message='Bu silme kaydı artık geri alınamaz. Listeyi yenileyin.';
    end if;
    update kadim_moderation_v85.restrictions set deleted_at=null,delete_reason=null where user_id=p_target;
  elsif previous.deleted_at is not null then
    raise sqlstate 'PT409' using message='Bu hesap zaten silinmiş.';
  elsif p_action='delete' then
    insert into kadim_moderation_v85.restrictions(user_id,deleted_at,delete_reason)
      values(p_target,action_at,reason)
      on conflict(user_id) do update set deleted_at=excluded.deleted_at,delete_reason=excluded.delete_reason;
  elsif p_action='lift' then
    if not coalesce(previous.banned or previous.timeout_until>action_at,false) then
      raise sqlstate 'PT409' using message='Bu hesapta kaldırılacak aktif uzaklaştırma yok.';
    end if;
    update kadim_moderation_v85.restrictions set banned=false,timeout_until=null,timeout_minutes=null,restriction_reason=null where user_id=p_target;
  else
    if p_action='timeout' then expires:=action_at+make_interval(mins=>p_minutes); end if;
    insert into kadim_moderation_v85.restrictions(user_id,banned,timeout_until,timeout_minutes,restriction_reason)
      values(p_target,p_action='ban',expires,case when p_action='timeout' then p_minutes end,reason)
      on conflict(user_id) do update set banned=excluded.banned,timeout_until=excluded.timeout_until,
        timeout_minutes=excluded.timeout_minutes,restriction_reason=excluded.restriction_reason;
  end if;
  if p_action in ('timeout','ban','delete') then perform kadim_moderation_v85.revoke_sessions(p_target); end if;
  insert into kadim_moderation_v85.audit(user_id,username,actor,action,reason,timeout_until,created_at)
    values(p_target,target.username,'admin',p_action,reason,expires,action_at);
  return true;
end
$$;

-- Read-only admin RPCs run as the trusted Edge Function role.
grant usage on schema kadim_moderation_v85 to service_role;
grant select on kadim_moderation_v85.restrictions,kadim_moderation_v85.audit to service_role;
revoke all on all functions in schema kadim_moderation_v85 from public,anon,authenticated;
revoke all on function public.account_status_v85(text),public.account_delete_self_v85(text,text,text),
  public.kadim_admin_user_list_v85(text,text,text,boolean,integer),public.kadim_admin_user_audit_v85(text,text,integer),
  public.kadim_admin_user_action_v85(text,text,uuid,text,text,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.account_status_v85(text),public.account_delete_self_v85(text,text,text) to anon,authenticated;
grant execute on function public.kadim_admin_user_list_v85(text,text,text,boolean,integer),
  public.kadim_admin_user_audit_v85(text,text,integer),
  public.kadim_admin_user_action_v85(text,text,uuid,text,text,integer,timestamptz) to service_role;
