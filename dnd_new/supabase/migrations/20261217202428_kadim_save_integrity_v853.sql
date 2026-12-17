-- Build 85.3. Function bodies only; no campaign data migration or grant expansion.

create or replace function public.jsonb_merge_v31(p_base jsonb,p_local jsonb,p_remote jsonb)
returns jsonb language plpgsql immutable set search_path=public as $$
declare
  result jsonb; k text; elem jsonb; base_elem jsonb; remote_elem jsonb; merged jsonb;
  base_has boolean; local_has boolean; remote_has boolean; local_same boolean; remote_same boolean;
  stable boolean; item_key text;
  history jsonb; award jsonb; old_xp bigint; new_xp bigint;
  thresholds int[]:=array[0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000];
begin
  if p_local is not distinct from p_base then return p_remote; end if;
  if p_remote is not distinct from p_base then return p_local; end if;
  if p_local is not distinct from p_remote then return p_local; end if;

  if jsonb_typeof(p_base)='object' and jsonb_typeof(p_local)='object' and jsonb_typeof(p_remote)='object' then
    result:='{}'::jsonb;
    for k in
      select key from (
        select jsonb_object_keys(p_base) key
        union select jsonb_object_keys(p_local)
        union select jsonb_object_keys(p_remote)
      ) keys
    loop
      base_has:=p_base ? k; local_has:=p_local ? k; remote_has:=p_remote ? k;
      local_same:=(local_has=base_has) and (not local_has or (p_local->k) is not distinct from (p_base->k));
      remote_same:=(remote_has=base_has) and (not remote_has or (p_remote->k) is not distinct from (p_base->k));
      if local_same then
        if remote_has then result:=result||jsonb_build_object(k,p_remote->k); end if;
      elsif remote_same then
        if local_has then result:=result||jsonb_build_object(k,p_local->k); end if;
      elsif local_has and remote_has then
        merged:=public.jsonb_merge_v31(case when base_has then p_base->k else null end,p_local->k,p_remote->k);
        result:=result||jsonb_build_object(k,merged);
      elsif local_has then
        result:=result||jsonb_build_object(k,p_local->k);
      end if;
    end loop;
    -- Concurrent XP operations have independent IDs. Replay only new operations
    -- in chronological order against the authoritative total (including on retry).
    if jsonb_typeof(p_local->'xpHistory')='array' and jsonb_typeof(p_remote->'xpHistory')='array'
       and p_local->'xpHistory' is distinct from p_base->'xpHistory'
       and p_remote->'xpHistory' is distinct from p_base->'xpHistory'
       and (p_remote->>'xp') ~ '^[0-9]{1,9}$' then
      history:=p_remote->'xpHistory'; new_xp:=(p_remote->>'xp')::bigint;
      for award in select x from jsonb_array_elements(p_local->'xpHistory') with ordinality t(x,ord)
        where nullif(x->>'id','') is not null and x->>'mode' in ('add','remove','set')
          and (x->>'amount') ~ '^[0-9]{1,9}$'
          and not exists(select from jsonb_array_elements(case when jsonb_typeof(p_base->'xpHistory')='array'
             then p_base->'xpHistory' else '[]'::jsonb end) b where b->>'id'=x->>'id')
        order by ord desc
      loop
        if exists(select from jsonb_array_elements(history) h where h->>'id'=award->>'id') then continue; end if;
        old_xp:=new_xp;
        new_xp:=greatest(0,least(999999999,case award->>'mode'
          when 'set' then (award->>'amount')::bigint
          when 'remove' then old_xp-(award->>'amount')::bigint
          else old_xp+(award->>'amount')::bigint end));
        award:=award||jsonb_build_object('beforeXp',old_xp,'afterXp',new_xp,'delta',new_xp-old_xp,
          'beforeLevel',width_bucket(old_xp::int,thresholds),'afterLevel',width_bucket(new_xp::int,thresholds));
        history:=jsonb_build_array(award)||history;
      end loop;
      select coalesce(jsonb_agg(x order by ord),'[]') into history from jsonb_array_elements(history) with ordinality t(x,ord) where ord<=50;
      result:=result||jsonb_build_object('xp',new_xp,'level',width_bucket(new_xp::int,thresholds),'xpHistory',history);
    end if;
    return result;
  end if;

  if jsonb_typeof(p_base)='array' and jsonb_typeof(p_local)='array' and jsonb_typeof(p_remote)='array' then
    select coalesce(bool_and(jsonb_typeof(value)='object' and coalesce(value->>'id',value->>'groundId','')<>''),true)
      into stable from jsonb_array_elements(p_base);
    if stable then
      select coalesce(bool_and(jsonb_typeof(value)='object' and coalesce(value->>'id',value->>'groundId','')<>''),true)
        into stable from jsonb_array_elements(p_local);
    end if;
    if stable then
      select coalesce(bool_and(jsonb_typeof(value)='object' and coalesce(value->>'id',value->>'groundId','')<>''),true)
        into stable from jsonb_array_elements(p_remote);
    end if;
    if stable then
      result:='[]'::jsonb;
      for elem in select value from jsonb_array_elements(p_local) loop
        item_key:=coalesce(elem->>'id',elem->>'groundId');
        select e.value into base_elem from jsonb_array_elements(p_base) e(value)
          where coalesce(e.value->>'id',e.value->>'groundId')=item_key limit 1;
        select e.value into remote_elem from jsonb_array_elements(p_remote) e(value)
          where coalesce(e.value->>'id',e.value->>'groundId')=item_key limit 1;
        -- SELECT INTO writes NULL for a missing row. A deleted/moved ID stays gone.
        if base_elem is not null and remote_elem is null then
          continue;
        elsif remote_elem is not null then
          result:=result||jsonb_build_array(public.jsonb_merge_v31(base_elem,elem,remote_elem));
        else
          result:=result||jsonb_build_array(elem);
        end if;
      end loop;
      for elem in select value from jsonb_array_elements(p_remote) loop
        item_key:=coalesce(elem->>'id',elem->>'groundId');
        local_has:=exists(select 1 from jsonb_array_elements(p_local) e(value) where coalesce(e.value->>'id',e.value->>'groundId')=item_key);
        base_has:=exists(select 1 from jsonb_array_elements(p_base) e(value) where coalesce(e.value->>'id',e.value->>'groundId')=item_key);
        if not local_has and not base_has then result:=result||jsonb_build_array(elem); end if;
      end loop;
      return result;
    end if;
  end if;
  return p_local;
end $$;

-- Keep private free text on the server. Do not mutate the stored campaign.
create or replace function kadim_moderation_v85.player_view_v853(st jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare k text; locations jsonb;
begin
  st:=(st-'notes'-'dmNotes'-'dmNote') #- '{v80,notebooks}' #- '{v80,traps}'
      #- '{v80,bastion,notes}' #- '{v80,bastion,dmNotes}' #- '{v80,pets}';
  foreach k in array array['worldMap','map'] loop
    if jsonb_typeof(st#>array[k,'locations'])='array' then
      select coalesce(jsonb_agg(loc-'dmNotes'-'dmNote' order by ord),'[]') into locations
        from jsonb_array_elements(st#>array[k,'locations']) with ordinality t(loc,ord);
      st:=jsonb_set(st,array[k,'locations'],locations);
    end if;
  end loop;
  return st;
end $$;
revoke all on function kadim_moderation_v85.player_view_v853(jsonb) from public,anon,authenticated;

create or replace function kadim_moderation_v85.campaign_load_v2(p_user uuid,p_campaign uuid)
returns table(id uuid,code text,name text,role text,state jsonb,members jsonb)
language sql security definer set search_path='' as $$
  select c.id,c.code,c.name,me.role,
    case when me.role='dm' then c.state else kadim_moderation_v85.player_view_v853(c.state) end,
    coalesce((select jsonb_agg(jsonb_build_object('userId',a.id,'name',a.display_name,'role',cm.role))
      from public.campaign_members cm join public.accounts a on a.id=cm.user_id
      where cm.campaign_id=c.id and not exists(select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=cm.user_id)),'[]'::jsonb)
  from public.campaigns c join public.campaign_members me on me.campaign_id=c.id and me.user_id=p_user
  where c.id=p_campaign
$$;

create or replace function public.campaign_systems_save_v83(p_session_token text,p_campaign uuid,p_public jsonb,p_private jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
declare u uuid:=public.v66_session_user(p_session_token);
  expected jsonb:=p_private->'_base853'; pub jsonb; priv jsonb; k text;
begin
 if u is null or not exists(select 1 from public.campaign_members where campaign_id=p_campaign and user_id=u and role='dm') then raise exception 'Yalnız kampanya DM’i sistemleri düzenleyebilir'; end if;
 if jsonb_typeof(coalesce(p_public,'null'::jsonb))<>'object' or jsonb_typeof(coalesce(p_private,'null'::jsonb))<>'object' then raise exception 'Kampanya sistemi verisi geçersiz'; end if;
 -- Only submit changed groups. Compare the old value after acquiring the same
 -- row lock as pet actions; a stale editor must never replace another DM's work.
 if jsonb_typeof(expected->'public') is distinct from 'object'
    or jsonb_typeof(expected->'private') is distinct from 'object' then
   raise exception 'Kampanya ekranını yenileyip tekrar deneyin.'; end if;
 p_private:=p_private-'_base853';
 select public_data,private_data into pub,priv from public.campaign_systems_v83
   where campaign_id=p_campaign for update;
 if not found then raise exception 'Kampanya sistemini yeniden açın.'; end if;
 for k in select jsonb_object_keys(p_public) loop
   if k not in ('bastion','factions','worldEvents','pets','chronicle')
      or (pub->k is distinct from expected->'public'->k and pub->k is distinct from p_public->k)
     then raise exception 'Bu bölüm değişti. Son kaydı kontrol edip yeniden deneyin.' using errcode='PT409'; end if;
 end loop;
 for k in select jsonb_object_keys(p_private) loop
   if k not in ('traps','advancedQuests','encounters','crimes','divine','dmNotebook')
      or (priv->k is distinct from expected->'private'->k and priv->k is distinct from p_private->k)
     then raise exception 'Bu bölüm değişti. Son kaydı kontrol edip yeniden deneyin.' using errcode='PT409'; end if;
 end loop;
 pub:=pub||p_public; priv:=priv||p_private;
 if octet_length(pub::text)>3000000 or octet_length(priv::text)>3000000 then raise exception 'Kampanya sistemi veri sınırı aşıldı'; end if;
 update public.campaign_systems_v83 set public_data=pub,private_data=priv,updated_at=now() where campaign_id=p_campaign;
 return true;
end $$;

create or replace function public.campaign_pet_action_v83(p_session_token text,p_campaign uuid,p_action text,p_payload jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
declare
 u uuid:=public.v66_session_user(p_session_token); role_name text; st jsonb; pub jsonb; pets jsonb; pet jsonb; rows jsonb; pid text; owner_character jsonb;
 amount integer:=0;
begin
 if u is null then raise exception 'Güvenli oturum bulunamadı'; end if;
 select role into role_name from public.campaign_members where campaign_id=p_campaign and user_id=u;
 if role_name is null then raise exception 'Kampanya üyeliği bulunamadı'; end if;
 select s.public_data,c.state into pub,st from public.campaign_systems_v83 s join public.campaigns c on c.id=s.campaign_id where s.campaign_id=p_campaign for update of s;
 if pub is null then raise exception 'Kampanya sistemi bulunamadı'; end if;
 pets:=coalesce(pub->'pets','[]'::jsonb);
 if p_action='create' then
  if char_length(trim(coalesce(p_payload->>'name',''))) not between 1 and 80 then raise exception 'Pet adı 1–80 karakter olmalı'; end if;
  select value into owner_character from jsonb_array_elements(coalesce(st->'characters','[]'::jsonb))
  where value->>'id'=p_payload->>'ownerCharacterId' and (role_name='dm' or value->>'userId'=u::text) limit 1;
  if owner_character is null then raise exception 'Pet sahibi karakter bulunamadı'; end if;
  pet:=jsonb_build_object('id',gen_random_uuid()::text,'name',trim(p_payload->>'name'),'species',left(coalesce(p_payload->>'species','Bilinmeyen'),80),
   'ownerCharacterId',owner_character->>'id','ownerUserId',owner_character->>'userId','relationship',0,'training',0,
   'hp',greatest(1,least(999,coalesce((p_payload->>'hp')::integer,1))),'maxHp',greatest(1,least(999,coalesce((p_payload->>'hp')::integer,1))),
   'ac',greatest(1,least(40,coalesce((p_payload->>'ac')::integer,10))),'notes',left(coalesce(p_payload->>'notes',''),2000),'dmNote','','public',coalesce((p_payload->>'public')::boolean,true));
  pets:=pets||jsonb_build_array(pet);
 elsif p_action in ('feed','play','train') then
  pid:=p_payload->>'id';select value into pet from jsonb_array_elements(pets) where value->>'id'=pid limit 1;
  if pet is null or (role_name<>'dm' and pet->>'ownerUserId' is distinct from u::text) then raise exception 'Bu peti yönetme yetkin yok'; end if;
  amount:=case p_action when 'feed' then 2 when 'play' then 3 else 1 end;
  pet:=jsonb_set(pet,'{relationship}',to_jsonb(least(100,coalesce((pet->>'relationship')::integer,0)+amount)),true);
  if p_action='train' then pet:=jsonb_set(pet,'{training}',to_jsonb(least(100,coalesce((pet->>'training')::integer,0)+1)),true); end if;
  select coalesce(jsonb_agg(case when x->>'id'=pid then pet else x end),'[]'::jsonb) into rows from jsonb_array_elements(pets) x;pets:=rows;
 else raise exception 'Pet işlemi geçersiz';
 end if;
 pub:=jsonb_set(pub,'{pets}',pets,true);update public.campaign_systems_v83 set public_data=pub,updated_at=now() where campaign_id=p_campaign;
 return true;
end $$;

create or replace function kadim_moderation_v85.campaign_save_v31(p_user uuid,p_campaign uuid,p_base jsonb,p_state jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare remote_state jsonb; merged_state jsonb;
begin
  if not exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=p_user and m.role='dm') then
    raise exception 'Yalnızca kampanya DM’i kaydedebilir';
  end if;
  select c.state into remote_state from public.campaigns c where c.id=p_campaign for update;
  if remote_state is null then raise exception 'Kampanya bulunamadı'; end if;
  -- Full backups must still match the previewed campaign.
  if p_base->'_restore853'='true'::jsonb then
    p_base:=p_base-'_restore853';
    if remote_state is distinct from p_base then
      raise exception 'Kampanya değişti. Yedeği yeniden önizleyin.' using errcode='PT409';
    end if;
    if jsonb_typeof(p_state->'characters') is distinct from 'array'
       or (jsonb_array_length(coalesce(remote_state->'characters','[]'))>0 and jsonb_array_length(p_state->'characters')=0)
      then raise exception 'Eksik karakter listesi geri yüklenemez.'; end if;
  end if;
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

notify pgrst, 'reload schema';
