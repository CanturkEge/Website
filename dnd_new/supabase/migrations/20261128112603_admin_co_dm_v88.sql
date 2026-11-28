-- Staff uses a separate identity and one campaign-scoped session. Opening a
-- co-DM session never changes campaign state or produces a game notification.
create schema kadim_codm_v88;
revoke all on schema kadim_codm_v88 from public,anon,authenticated;

create table kadim_moderation_v85.staff_seats_v88 (
  user_id uuid primary key references public.accounts(id) on delete cascade,
  campaign_id uuid unique references public.campaigns(id) on delete set null
);
alter table kadim_moderation_v85.staff_seats_v88 enable row level security;
grant select on kadim_moderation_v85.staff_seats_v88 to service_role;

create function kadim_codm_v88.protect_staff_seat() returns trigger
language plpgsql security definer set search_path='' as $$
declare scope uuid;
begin
  select s.campaign_id into scope from kadim_moderation_v85.staff_seats_v88 s where s.user_id=new.user_id;
  if found and (scope is null or new.campaign_id is distinct from scope or new.role is distinct from 'dm') then
    raise sqlstate 'PT403' using message='Yönetim oturumu bu odaya bağlı değildir.';
  end if;
  return new;
end
$$;
revoke all on function kadim_codm_v88.protect_staff_seat() from public,anon,authenticated;
create trigger protect_staff_seat_v88 before insert or update of campaign_id,user_id,role on public.campaign_members
  for each row execute function kadim_codm_v88.protect_staff_seat();

create function public.kadim_admin_codm_open_v88(p_username text,p_password text,p_campaign uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  token text;
  expires timestamptz:=clock_timestamp()+interval '2 hours';
begin
  if not public.kadim_admin_valid(p_username,p_password) then
    raise sqlstate 'PT401' using message='Admin girişi reddedildi';
  end if;
  perform 1 from public.campaigns c where c.id=p_campaign for update;
  if not found then raise sqlstate 'PT404' using message='Kampanya bulunamadı.'; end if;
  select s.user_id into actor from kadim_moderation_v85.staff_seats_v88 s where s.campaign_id=p_campaign;
  if actor is null then
    insert into public.accounts(username,display_name,password_hash)
    values('site-yonetimi-'||gen_random_uuid(),'Site Yönetimi',
      extensions.crypt(encode(extensions.gen_random_bytes(32),'hex'),extensions.gen_salt('bf')))
    returning id into actor;
    insert into kadim_moderation_v85.staff_seats_v88(user_id,campaign_id) values(actor,p_campaign);
  end if;
  insert into public.campaign_members(campaign_id,user_id,role) values(p_campaign,actor,'dm')
    on conflict(campaign_id,user_id) do nothing;
  delete from public.account_sessions_v54 where user_id=actor;
  token:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.account_sessions_v54(user_id,token_hash,expires_at)
    values(actor,encode(extensions.digest(token,'sha256'),'hex'),expires);
  insert into kadim_moderation_v85.room_staff_log(campaign_id,actor,action,detail)
    values(p_campaign, lower(trim(p_username)),'co_dm_start','Site Yönetimi için süreli ikinci DM oturumu açıldı.');
  return jsonb_build_object('id',actor,'name','Site Yönetimi','sessionToken',token,'campaignId',p_campaign,'expiresAt',expires);
end
$$;
revoke all on function public.kadim_admin_codm_open_v88(text,text,uuid) from public,anon,authenticated;
grant execute on function public.kadim_admin_codm_open_v88(text,text,uuid) to service_role;


-- The original co-DM seat is separate from the player roster. The real DM
-- remains the DM offered to players as a recipient or shown in the admin list.
create or replace function kadim_moderation_v85.campaign_load_v2(p_user uuid,p_campaign uuid)
returns table(id uuid,code text,name text,role text,state jsonb,members jsonb)
language sql security definer set search_path='' as $$
  select c.id,c.code,c.name,me.role,c.state,
    coalesce((select jsonb_agg(jsonb_build_object('userId',a.id,'name',a.display_name,'role',cm.role))
      from public.campaign_members cm join public.accounts a on a.id=cm.user_id
      where cm.campaign_id=c.id and not exists(select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=cm.user_id)),'[]'::jsonb)
  from public.campaigns c join public.campaign_members me on me.campaign_id=c.id and me.user_id=p_user
  where c.id=p_campaign
$$;

create or replace function public.kadim_admin_campaign_list(p_username text,p_password text)
returns table(id uuid,code text,name text,dm_name text,member_count bigint,character_count integer,
              created_at timestamptz,updated_at timestamptz,age_days integer)
language plpgsql security definer set search_path='' as $$
begin
  if not public.kadim_admin_valid(p_username,p_password) then raise sqlstate 'PT401' using message='Admin girişi reddedildi'; end if;
  return query
  select c.id,c.code,c.name,coalesce(a.display_name,'Bilinmeyen DM'),
    (select count(*) from public.campaign_members cm where cm.campaign_id=c.id
      and not exists(select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=cm.user_id)),
    jsonb_array_length(coalesce(c.state->'characters','[]'::jsonb)),c.created_at,c.updated_at,
    greatest(0,floor(extract(epoch from (now()-c.created_at))/86400)::integer)
  from public.campaigns c
  left join lateral (
    select m.user_id from public.campaign_members m where m.campaign_id=c.id and m.role='dm'
      and not exists(select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=m.user_id)
    order by m.joined_at,m.user_id limit 1
  ) dm on true
  left join public.accounts a on a.id=dm.user_id
  order by c.updated_at desc;
end
$$;

create or replace function public.kadim_admin_user_list_v85(p_username text,p_password text,p_search text,p_deleted boolean,p_offset integer)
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
  where not exists(select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=a.id)
    and (r.deleted_at is not null)=coalesce(p_deleted,false)
    and (strpos(lower(a.username),lower(coalesce(p_search,'')))>0
      or strpos(lower(a.display_name),lower(coalesce(p_search,'')))>0)
  order by a.created_at desc nulls last,a.id
  limit 26 offset greatest(0,p_offset);
end
$$;

-- Retain the deployed RPC names, grants, and membership checks. Only the
-- destructive operations are narrowed for this dedicated co-DM identity.
create or replace function kadim_moderation_v85.campaign_delete_dm(p_user uuid,p_campaign uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if exists (select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=p_user) then
    raise sqlstate 'PT403' using message='İkinci DM kampanyayı silemez.';
  end if;
  if not exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=p_user and m.role='dm') then
    raise exception 'Bu kampanyayı yalnızca kampanyanın DM’i silebilir';
  end if;
  delete from public.campaigns where id=p_campaign;
  return found;
end
$$;

create or replace function kadim_moderation_v85.campaign_save_v2(p_user uuid,p_campaign uuid,p_state jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if exists (select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=p_user) then
    raise sqlstate 'PT403' using message='İkinci DM birleştirmeli kayıt kullanmalıdır.';
  end if;
  update public.campaigns c set state=p_state,updated_at=now()
  where c.id=p_campaign and exists(select 1 from public.campaign_members m where m.campaign_id=c.id and m.user_id=p_user and m.role='dm');
  return found;
end
$$;

create or replace function public.dm_audit_clear_v69(p_session_token text,p_campaign uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare uid uuid:=public.v66_session_user(p_session_token); removed integer;
begin
  if exists (select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=uid) then
    raise sqlstate 'PT403' using message='İkinci DM denetim kaydını temizleyemez.';
  end if;
  if uid is null or not exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=uid and m.role='dm') then
    raise exception 'Yalnızca DM işlem logunu temizleyebilir';
  end if;
  delete from public.campaign_audit_log_v69 l where l.campaign_id=p_campaign;
  get diagnostics removed=row_count;
  return removed;
end
$$;

-- Audit shared state writes in the existing revision merge, without logging
-- routine player operations or delivering a notification to a room.
create or replace function kadim_moderation_v85.campaign_save_v31(p_user uuid,p_campaign uuid,p_base jsonb,p_state jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare remote_state jsonb; merged_state jsonb;
begin
  if not exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=p_user and m.role='dm') then
    raise exception 'Yalnızca kampanya DM’i kaydedebilir';
  end if;
  select c.state into remote_state from public.campaigns c where c.id=p_campaign for update;
  if remote_state is null then raise exception 'Kampanya bulunamadı'; end if;
  merged_state:=public.jsonb_merge_v31(coalesce(p_base,'{}'::jsonb),coalesce(p_state,'{}'::jsonb),remote_state);
  update public.campaigns set state=merged_state,updated_at=now() where id=p_campaign;
  if merged_state is distinct from remote_state
     and exists(select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=p_user) then
    insert into kadim_moderation_v85.room_staff_log(campaign_id,actor,action,detail)
    values(p_campaign,'Site Yönetimi','co_dm_save','İkinci DM kampanya kaydı güncelledi.');
  end if;
  return merged_state;
end
$$;

notify pgrst,'reload schema';
