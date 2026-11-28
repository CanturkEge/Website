-- Visible staff room operations. Staff never becomes a campaign member or impersonates a DM.
create table kadim_moderation_v85.room_staff_log (
  id bigint generated always as identity primary key,
  campaign_id uuid not null,
  actor text not null,
  action text not null,
  detail text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index on kadim_moderation_v85.room_staff_log(campaign_id,id desc);
alter table kadim_moderation_v85.room_staff_log enable row level security;

create table kadim_moderation_v85.room_presence (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null references public.accounts(id) on delete cascade,
  session_id uuid not null references public.account_sessions_v54(id) on delete cascade,
  last_seen timestamptz not null,
  primary key(campaign_id,user_id,session_id)
);
create index on kadim_moderation_v85.room_presence(session_id);
create index on kadim_moderation_v85.room_presence(user_id);
alter table kadim_moderation_v85.room_presence enable row level security;

create function public.campaign_presence_ping_v86(p_session_token text,p_campaign uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare sid uuid; uid uuid;
begin
  select s.id,s.user_id into sid,uid from public.account_sessions_v54 s
    where s.token_hash=encode(extensions.digest(coalesce(p_session_token,''),'sha256'),'hex')
      and s.expires_at>now()
    for key share;
  if sid is null or not exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=uid) then
    return false;
  end if;
  insert into kadim_moderation_v85.room_presence(campaign_id,user_id,session_id,last_seen)
    values(p_campaign,uid,sid,clock_timestamp())
    on conflict(campaign_id,user_id,session_id) do update set last_seen=excluded.last_seen
    where kadim_moderation_v85.room_presence.last_seen < excluded.last_seen-interval '15 seconds';
  return true;
end
$$;

create function public.kadim_admin_room_list_v86(p_username text,p_password text)
returns setof jsonb language plpgsql security definer set search_path='' as $$
begin
  return query
    select to_jsonb(c)||jsonb_build_object('online_count',(
      select count(distinct p.user_id) from kadim_moderation_v85.room_presence p
      join public.account_sessions_v54 s on s.id=p.session_id and s.expires_at>now()
      join public.campaign_members m on m.campaign_id=p.campaign_id and m.user_id=p.user_id
      where p.campaign_id=c.id and p.last_seen>now()-interval '90 seconds'
    ))
    from public.kadim_admin_campaign_list(p_username,p_password) c;
end
$$;

create function public.kadim_admin_room_v86(
  p_username text,p_password text,p_campaign uuid,p_action text,
  p_value integer default null,p_character text default null,p_target uuid default null,p_message text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  room public.campaigns%rowtype;
  roster jsonb;
  characters jsonb;
  history jsonb;
  character jsonb;
  entry_index integer;
  max_hp integer;
  affected integer;
  detail text;
  msg text:=nullif(trim(p_message),'');
begin
  if not public.kadim_admin_valid(p_username,p_password) then raise sqlstate 'PT401' using message='Admin girişi reddedildi'; end if;
  if p_action is null or p_action not in ('inspect','session','hp','message','voice') then
    raise sqlstate 'PT400' using message='Geçersiz oda işlemi.';
  end if;
  if p_action in ('hp','session') then
    select c.* into room from public.campaigns c where c.id=p_campaign for update;
  else
    select c.* into room from public.campaigns c where c.id=p_campaign;
  end if;
  if not found then raise sqlstate 'PT404' using message='Kampanya bulunamadı.'; end if;

  case p_action
    when 'inspect' then
      detail:='Oda özeti açıldı.';
    when 'voice' then
      detail:='Site Yönetimi için görünür ses katılım anahtarı verildi.';
    when 'session' then
      if p_value is null or p_value not between 1 and 100000 then raise sqlstate 'PT400' using message='Oturum numarası 1–100.000 arasında olmalı.'; end if;
      update public.campaigns set state=jsonb_set(coalesce(room.state,'{}'),'{session}',to_jsonb(p_value)),updated_at=now() where id=p_campaign;
      detail:=format('Oturum: %s → %s.',coalesce(room.state->>'session','1'),p_value);
    when 'hp' then
      select x.value,(x.n-1)::integer into character,entry_index
      from jsonb_array_elements(case when jsonb_typeof(room.state->'characters')='array' then room.state->'characters' else '[]'::jsonb end)
      with ordinality x(value,n) where x.value->>'id'=p_character limit 1;
      if not found then raise sqlstate 'PT404' using message='Karakter bulunamadı.'; end if;
      if character->>'maxHp' ~ '^[0-9]{1,8}$' then max_hp:=(character->>'maxHp')::integer; end if;
      if p_value is null or max_hp is null or p_value not between 0 and max_hp then raise sqlstate 'PT400' using message='Can puanı karakterin 0–maksimum can aralığında olmalı.'; end if;
      update public.campaigns set state=jsonb_set(room.state,array['characters',entry_index::text,'hp'],to_jsonb(p_value)),updated_at=now() where id=p_campaign;
      detail:=format('%s can puanı: %s → %s.',left(coalesce(character->>'name','Karakter'),120),coalesce(character->>'hp','?'),p_value);
    when 'message' then
      if msg is null or length(msg)>600 then raise sqlstate 'PT400' using message='Mesaj 1–600 karakter olmalı.'; end if;
      insert into public.campaign_notifications(campaign_id,user_id,title,body)
        select p_campaign,m.user_id,'Site Yönetimi',msg from public.campaign_members m
        where m.campaign_id=p_campaign and (p_target is null or m.user_id=p_target);
      get diagnostics affected=row_count;
      if affected=0 then raise sqlstate 'PT404' using message='Uygun alıcı bulunamadı.'; end if;
      detail:=format('%s üyeye Site Yönetimi bildirimi gönderildi.',affected);
  end case;
  insert into kadim_moderation_v85.room_staff_log(campaign_id,actor,action,detail)
    values(p_campaign,lower(trim(p_username)),p_action,detail);
  if p_action<>'inspect' then return jsonb_build_object('ok',true); end if;

  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.display_name,'role',m.role,
    'online',exists(select 1 from kadim_moderation_v85.room_presence p join public.account_sessions_v54 s on s.id=p.session_id
      where p.campaign_id=p_campaign and p.user_id=a.id and p.last_seen>now()-interval '90 seconds' and s.expires_at>now()))
    order by m.role,a.display_name),'[]')
    into roster from public.campaign_members m join public.accounts a on a.id=m.user_id where m.campaign_id=p_campaign;
  select coalesce(jsonb_agg(jsonb_build_object('id',c->>'id','name',c->>'name','level',c->>'level','hp',c->>'hp','maxHp',c->>'maxHp')),'[]')
    into characters from jsonb_array_elements(case when jsonb_typeof(room.state->'characters')='array' then room.state->'characters' else '[]'::jsonb end) c;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.id desc),'[]') into history
    from (select r.id,r.actor,r.action,r.detail,r.created_at from kadim_moderation_v85.room_staff_log r
      where r.campaign_id=p_campaign order by r.id desc limit 15) l;
  return jsonb_build_object('id',room.id,'code',room.code,'name',room.name,'session',coalesce(room.state->'session','1'::jsonb),
    'roster',roster,'characters',characters,'history',history);
end
$$;

revoke all on function public.campaign_presence_ping_v86(text,uuid),
  public.kadim_admin_room_list_v86(text,text),public.kadim_admin_room_v86(text,text,uuid,text,integer,text,uuid,text)
  from public,anon,authenticated;
grant execute on function public.campaign_presence_ping_v86(text,uuid) to anon,authenticated;
grant execute on function public.kadim_admin_room_list_v86(text,text),
  public.kadim_admin_room_v86(text,text,uuid,text,integer,text,uuid,text) to service_role;

notify pgrst,'reload schema';
