-- Apply after the Build 85 frontend is available. Old tabs must reload.
-- Keep existing function implementations and API signatures. Only the public
-- entry points that used to accept a bare user ID get a session guard.
create function kadim_moderation_v85.require_rpc_actor(p_user uuid)
returns void language plpgsql stable set search_path='' as $$
declare
  headers jsonb:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
begin
  if p_user is null or public.v66_session_user(headers->>'x-kadim-session') is distinct from p_user
     or kadim_moderation_v85.notice(p_user) is not null then
    raise sqlstate 'PT401' using message='Oturum doğrulanamadı. Sayfayı yenileyip tekrar giriş yapın.';
  end if;
end
$$;
revoke all on function kadim_moderation_v85.require_rpc_actor(uuid) from public,anon,authenticated;

do $migration$
declare
  f record;
  call_args text;
  body text;
begin
  for f in
    select p.oid,p.proname,pg_get_function_arguments(p.oid) args,
      pg_get_function_identity_arguments(p.oid) identity_args,pg_get_function_result(p.oid) as result,
      p.pronargs,p.proretset,array_position(p.proargnames,'p_user') as actor_arg
    from pg_proc p
    where p.pronamespace='public'::regnamespace and p.prokind='f'
      and p.proname = any(array[
        'campaign_create_v2','campaign_delete_dm','campaign_join_v2','campaign_list_v2','campaign_load_v2',
        'campaign_message_list','campaign_message_send','campaign_notification_emit','campaign_notification_list',
        'campaign_notification_read','campaign_save_v2','campaign_save_v31','character_build_set_v30',
        'character_choices_set','character_choices_set_v52','character_create_player','character_create_player_v53',
        'character_delete_dm_v56','dice_roll_add','dice_roll_clear','dice_roll_list','guild_activity_add_v32',
        'guild_activity_list_v32','guild_inventory_move_v26','guild_inventory_move_v31','guild_inventory_move_v32',
        'guild_manage_v26','guild_wallet_adjust','guild_wallet_get','guild_wallet_move_v26','guild_wallet_move_v32',
        'inventory_delete','inventory_delete_v31','inventory_equip','inventory_equip_v31','inventory_equip_v45',
        'inventory_give_market','inventory_move','inventory_move_v31','inventory_move_v32','inventory_take_ground',
        'inventory_take_ground_v31','pact_list','pact_reply','pact_send','shop_buy','wallet_adjust','wallet_list','wallet_transfer'
      ])
      and array_position(p.proargnames,'p_user') between 1 and p.pronargs
  loop
    select string_agg('$'||g.n,', ' order by g.n) into call_args
      from generate_series(1,f.pronargs) as g(n);
    execute format('alter function public.%I(%s) set schema kadim_moderation_v85',f.proname,f.identity_args);
    execute format('revoke all on function kadim_moderation_v85.%I(%s) from public,anon,authenticated,service_role',f.proname,f.identity_args);
    body:=format('begin perform kadim_moderation_v85.require_rpc_actor($%s); ',f.actor_arg)
      || case when f.proretset then format('return query select * from kadim_moderation_v85.%I(%s);',f.proname,call_args)
              when f.result='void' then format('perform kadim_moderation_v85.%I(%s); return;',f.proname,call_args)
              else format('return kadim_moderation_v85.%I(%s);',f.proname,call_args) end
      || ' end';
    execute format('create function public.%I(%s) returns %s language plpgsql security definer set search_path='''' as %L',
      f.proname,f.args,f.result,body);
    execute format('revoke all on function public.%I(%s) from public,anon,authenticated',f.proname,f.identity_args);
    execute format('grant execute on function public.%I(%s) to anon,authenticated,service_role',f.proname,f.identity_args);
  end loop;
end
$migration$;

notify pgrst, 'reload schema';
