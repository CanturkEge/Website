-- Existing NPCs remain DM-only until shared. Never write a filtered view to campaigns.
create or replace function kadim_moderation_v85.knows_npc(n jsonb, actor uuid)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(n->'knownBy856')='array' and (n->'knownBy856') ? actor::text,false)
$$;
revoke all on function kadim_moderation_v85.knows_npc(jsonb,uuid) from public,anon,authenticated;

create or replace function kadim_moderation_v85.player_view_v856(st jsonb, actor uuid)
returns jsonb language plpgsql immutable set search_path='' as $$
declare shown jsonb; ids jsonb; links jsonb;
begin
 st:=kadim_moderation_v85.player_view_v853(st);
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',n->'id','name',n->'name','role',n->'role','faction',n->'faction',
   'bio856',n->'bio856','face856',n->'face856') order by i),'[]'),
   coalesce(jsonb_agg(n->>'id'),'[]') into shown,ids
 from jsonb_array_elements(case when jsonb_typeof(st->'npcs')='array' then st->'npcs' else '[]' end)
 with ordinality t(n,i) where kadim_moderation_v85.knows_npc(n,actor);
 select coalesce(jsonb_agg(r order by i),'[]') into links
 from jsonb_array_elements(case when jsonb_typeof(st->'relationshipsV75')='array' then st->'relationshipsV75' else '[]' end)
 with ordinality t(r,i)
 where r->>'visible' is distinct from 'false'
 and (r#>>'{source,type}' is distinct from 'npc' or ids ? (r#>>'{source,id}'))
 and (r#>>'{target,type}' is distinct from 'npc' or ids ? (r#>>'{target,id}'));
 return st||jsonb_build_object('npcs',shown,'relationshipsV75',links);
end $$;
revoke all on function kadim_moderation_v85.player_view_v856(jsonb,uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION kadim_moderation_v85.campaign_load_v2(p_user uuid, p_campaign uuid)
 RETURNS TABLE(id uuid, code text, name text, role text, state jsonb, members jsonb)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.id,c.code,c.name,me.role,
    case when me.role='dm' then c.state else kadim_moderation_v85.player_view_v856(c.state,p_user) end,
    coalesce((select jsonb_agg(jsonb_build_object('userId',a.id,'name',a.display_name,'role',cm.role))
      from public.campaign_members cm join public.accounts a on a.id=cm.user_id
      where cm.campaign_id=c.id and not exists(select 1 from kadim_moderation_v85.staff_seats_v88 s where s.user_id=cm.user_id)),'[]'::jsonb)
  from public.campaigns c join public.campaign_members me on me.campaign_id=c.id and me.user_id=p_user
  where c.id=p_campaign
$function$
;

CREATE OR REPLACE FUNCTION public.npc_transfer_v66(p_session_token text, p_campaign uuid, p_npc text, p_kind text, p_item_index integer DEFAULT NULL::integer, p_coin text DEFAULT NULL::text, p_amount integer DEFAULT 1)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare uid uuid; st jsonb; ci integer; ni integer; inv jsonb; ninv jsonb; item jsonb; qty integer;
  coins jsonb; mult bigint; total bigint; npc_name text; item_name text; label text;
begin
  uid:=public.v66_session_user(p_session_token);
  if uid is null then raise exception 'Oturum geçersiz'; end if;
  if not exists(select 1 from public.campaign_members where campaign_id=p_campaign and user_id=uid and role='player') then raise exception 'Oyuncu değilsin'; end if;
  if p_amount is null or p_amount<1 or p_amount>999 then raise exception 'Miktar 1-999 arasında olmalı'; end if;
  if p_kind='item' and (p_item_index is null or p_item_index<0) then raise exception 'Eşya sırası geçersiz'; end if;
  qty:=p_amount;select state into st from public.campaigns where id=p_campaign for update;
  select (e.ordinality-1)::integer into ci from jsonb_array_elements(coalesce(st->'characters','[]'::jsonb)) with ordinality e(value,ordinality) where e.value->>'userId'=uid::text limit 1;
  select (e.ordinality-1)::integer into ni from jsonb_array_elements(coalesce(st->'npcs','[]'::jsonb)) with ordinality e(value,ordinality) where e.value->>'id'=p_npc limit 1;
  if ci is null or ni is null or not kadim_moderation_v85.knows_npc(st->'npcs'->ni,uid) then raise exception 'Karakter veya NPC bulunamadı'; end if;
  npc_name:=coalesce(st#>>array['npcs',ni::text,'name'],'NPC');
  if p_kind='item' then
    inv:=coalesce(st#>array['characters',ci::text,'inventory'],'[]'::jsonb);item:=inv->p_item_index;item_name:=coalesce(item->>'name','Eşya');
    if item is null or coalesce((item->>'qty')::integer,1)<qty then raise exception 'Eşya adedi yetersiz'; end if;
    ninv:=coalesce(st#>array['npcs',ni::text,'inventory'],'[]'::jsonb);
    ninv:=ninv||jsonb_build_array(item||jsonb_build_object('id',gen_random_uuid()::text,'qty',qty,'equipped',false));
    if coalesce((item->>'qty')::integer,1)=qty then inv:=inv-p_item_index; else inv:=jsonb_set(inv,array[p_item_index::text,'qty'],to_jsonb((item->>'qty')::integer-qty),false); end if;
    st:=jsonb_set(st,array['characters',ci::text,'inventory'],inv,true);st:=jsonb_set(st,array['npcs',ni::text,'inventory'],ninv,true);
  elsif p_kind='coin' then
    mult:=case p_coin when 'platinum' then 1000 when 'gold' then 100 when 'silver' then 10 when 'copper' then 1 end;
    if mult is null then raise exception 'Para türü geçersiz'; end if;
    insert into public.campaign_wallets(campaign_id,user_id) values(p_campaign,uid) on conflict do nothing;
    select platinum*1000::bigint+gold*100::bigint+silver*10::bigint+copper into total from public.campaign_wallets where campaign_id=p_campaign and user_id=uid for update;
    if total<qty*mult then raise exception 'Yeterli paran yok'; end if;total:=total-qty*mult;
    update public.campaign_wallets set platinum=(total/1000)::integer,gold=((total%1000)/100)::integer,
      silver=((total%100)/10)::integer,copper=(total%10)::integer,updated_at=now() where campaign_id=p_campaign and user_id=uid;
    coins:=coalesce(st#>array['npcs',ni::text,'coins'],'{}'::jsonb);
    coins:=jsonb_set(coins,array[case p_coin when 'platinum' then 'pp' when 'gold' then 'gp' when 'silver' then 'sp' else 'cp' end],
      to_jsonb(coalesce((coins->>case p_coin when 'platinum' then 'pp' when 'gold' then 'gp' when 'silver' then 'sp' else 'cp' end)::integer,0)+qty),true);
    st:=jsonb_set(st,array['npcs',ni::text,'coins'],coins,true);
  else raise exception 'Transfer türü geçersiz'; end if;
  update public.campaigns set state=st,updated_at=now() where id=p_campaign;
  if p_kind='item' then
    perform public.audit_insert_v69(p_campaign,uid,'npc_item','NPC’ye eşya gönderildi',
      qty||'× '||item_name||' → '||npc_name,jsonb_build_object('npcId',p_npc,'item',item_name,'quantity',qty));
  else
    label:=case p_coin when 'platinum' then 'PP' when 'gold' then 'GP' when 'silver' then 'SP' else 'CP' end;
    perform public.audit_insert_v69(p_campaign,uid,'npc_money','NPC’ye para gönderildi',
      qty||' '||label||' → '||npc_name,jsonb_build_object('npcId',p_npc,'coin',p_coin,'amount',qty));
  end if;
  return true;
end
$function$
;
notify pgrst,'reload schema';
