const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const {pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto');

const read=name=>readFileSync(join(__dirname,'..',name),'utf8');
const playerPassword='test-adventurer-123',adminPassword='test-moderator-456';
let db,player,other,campaign;
const query=async(sql,args)=> (await db.query(sql,args)).rows;
const value=async(sql,args)=>(await query(sql,args))[0]?.value;
async function as(role,run){
 await db.exec('set role '+role);
 try{return await run()}finally{await db.exec('reset role')}
}
const login=(username='adventurer',password=playerPassword)=>as('anon',()=>query('select * from account_login_v54($1,$2)',[username,password]));
const status=token=>as('anon',()=>value('select account_status_v85($1) value',[token]));
const moderate=(action,{reason=null,minutes=null,deletedAt=null,id=player.user_id,password=adminPassword}={})=>
 as('service_role',()=>value('select kadim_admin_user_action_v85($1,$2,$3,$4,$5,$6,$7) value',['admin',password,id,action,reason,minutes,deletedAt]));
const users=(search,deleted)=>as('service_role',()=>query('select * from kadim_admin_user_list_v85($1,$2,$3,$4,0)',['admin',adminPassword,search,deleted]));
const logs=()=>as('service_role',()=>query('select *,created_at::text as action_time from kadim_admin_user_audit_v85($1,$2,0)',['admin',adminPassword]));

test.before(async()=>{
 db=new PGlite({extensions:{pgcrypto}});
 await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema extensions;');
 await db.exec(read('supabase-setup.sql'));
 await db.exec(read('session-update.sql'));
 await db.exec(read('v54-update.sql'));
 const admin=read('admin-update.sql');
 const adminTable=admin.slice(admin.indexOf('create table'),admin.indexOf('alter table'));
 const adminFn=admin.slice(admin.indexOf('create or replace function public.kadim_admin_valid'),admin.indexOf('create or replace function public.campaign_delete_dm'));
 const campaignDelete=admin.slice(admin.indexOf('create or replace function public.campaign_delete_dm'),admin.indexOf('create or replace function public.kadim_admin_campaign_list'));
 const campaignList=admin.slice(admin.indexOf('create or replace function public.kadim_admin_campaign_list'),admin.indexOf('create or replace function public.kadim_admin_campaign_delete'));
 const session=read('v66-update.sql').match(/create or replace function public\.v66_session_user[\s\S]+?\$\$;/)[0];
 const originalSave=read('v31-update.sql');
 const merge=originalSave.match(/create or replace function public\.jsonb_merge_v31[\s\S]+?\$\$;/)[0];
 const save=originalSave.match(/create or replace function public\.campaign_save_v31[\s\S]+?\$\$;/)[0];
 await db.exec(adminTable+adminFn+campaignList+campaignDelete+session+merge+save+
  'grant select on public.accounts,public.campaign_members to service_role;');
 await query("insert into kadim_admin_settings(singleton,username,password_hash) values(true,'admin',extensions.crypt($1,extensions.gen_salt('bf',4)))",[adminPassword]);
 [player]=await query("select * from account_register_v54('adventurer',$1,'Mira')",[playerPassword]);
 [other]=await query("select * from account_register_v54('second', $1, 'Arda')",[playerPassword]);
 [{campaign_id:campaign}]=await query("select * from campaign_create_v2($1,'Test Kampanya')",[player.user_id]);
 await db.exec(read('supabase/migrations/20261128103415_account_moderation_v85.sql'));
 await db.exec(read('supabase/migrations/20261128103422_require_legacy_game_sessions_v85.sql'));
 await db.exec(read('supabase/migrations/20261128105024_player_feedback_v85.sql'));
 await db.exec(read('supabase/migrations/20261128105923_staff_room_controls_v86.sql'));
});
test.after(async()=>db?.close());

test('admin lookup and log are private, and game RPCs bind the caller ID to the session',async()=>{
 await assert.rejects(as('anon',()=>query('select * from kadim_admin_user_list_v85($1,$2,$3,false,0)',['admin',adminPassword,''])),/permission denied/);
 await assert.rejects(as('anon',()=>query('select * from kadim_moderation_v85.audit')),/permission denied/);
 await assert.rejects(moderate('ban',{reason:'No',password:'incorrect'}),{code:'PT401'});
 const [record]=await users('Mira',false);
 assert.equal(record.username,'adventurer');
 assert.equal(Number(record.dm_count),1);
 assert.equal('password_hash' in record,false);
 await assert.rejects(as('anon',()=>query('select * from campaign_list_v2($1)',[player.user_id])),{code:'PT401'});
 await as('anon',async()=>{
  await query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-kadim-session':other.session_token})]);
  await assert.rejects(query('select * from campaign_list_v2($1)',[player.user_id]),{code:'PT401'});
  await query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-kadim-session':player.session_token})]);
  assert.equal((await query('select * from campaign_list_v2($1)',[player.user_id]))[0].id,campaign);
 });
});

test('timed moderation logs reason, revokes all sessions and allows a fresh login after expiry',async()=>{
 const [secondLogin]=await login();
 await assert.rejects(moderate('timeout',{reason:'Kontrol',minutes:43201}),{code:'PT400'});
 assert.equal(await moderate('timeout',{reason:'Masa kuralı',minutes:60}),true);
 for(const token of [player.session_token,secondLogin.session_token]){
  assert.deepEqual(await value('select public.v66_session_user($1) value',[token]),null);
  const notice=await status(token);
  assert.equal(notice.active,false);
  assert.match(notice.message,/60 dakika.*TSİ.*Masa kuralı/);
 }
 await assert.rejects(login(),/60 dakika.*Masa kuralı/);
 assert.deepEqual(await login('adventurer','wrong'),[]);
 await assert.rejects(as('anon',()=>query('select * from campaign_list_v2($1)',[player.user_id])),{code:'PT401'});
 assert.equal((await logs())[0].reason,'Masa kuralı');
 await db.exec("update kadim_moderation_v85.restrictions set timeout_until=now()-interval '1 second'");
 assert.equal((await status(player.session_token)).active,false);
 [player]=await login();
 assert.equal((await status(player.session_token)).active,true);
});

test('self-delete requires credentials and restores the original account and campaign membership from its audit entry',async()=>{
 const deleteSelf=(password,username)=>as('anon',()=>value('select account_delete_self_v85($1,$2,$3) value',[player.session_token,password,username]));
 await assert.rejects(deleteSelf(playerPassword,'second'),{code:'PT400'});
 await assert.rejects(deleteSelf('wrong','adventurer'),{code:'PT400'});
 assert.equal(await deleteSelf(playerPassword,'adventurer'),true);
 assert.match((await status(player.session_token)).message,/30 gün|tarihine kadar/);
 const [row]=await logs();
 assert.equal(row.actor,'self');
 assert.equal(row.can_restore,true);
 assert.equal((await users('Mira',true))[0].can_restore,true);
 assert.deepEqual(await users('Mira',false),[]);
 await assert.rejects(login(),/silinmiş/);
 await assert.rejects(moderate('restore',{deletedAt:'2020-01-01T00:00:00Z'}),{code:'PT409'});
 assert.equal(await moderate('restore',{deletedAt:row.action_time}),true);
 const [restored]=await login();
 assert.equal(restored.user_id,player.user_id);
 assert.equal((await users('Mira',false))[0].status,'active');
 assert.equal((await logs())[1].can_restore,false);
 assert.equal((await status(player.session_token)).active,false);
 player=restored;
});

test('restore does not lift an existing ban, and stale or expired deletions cannot be restored',async()=>{
 await moderate('ban',{reason:'Sürekli kural ihlali'});
 await assert.rejects(login(),/süresiz uzaklaştırıldı.*Sürekli kural ihlali/);
 await moderate('delete',{reason:'Yönetici kararı'});
 const [row]=await logs();
 await moderate('restore',{deletedAt:row.action_time});
 await assert.rejects(login(),/süresiz uzaklaştırıldı/);
 await moderate('lift');
 assert.equal((await login())[0].user_id,player.user_id);
 await moderate('delete',{reason:'Arşiv'});
 const when=await value("update kadim_moderation_v85.restrictions set deleted_at=now()-interval '31 days' returning deleted_at::text value");
 await assert.rejects(moderate('restore',{deletedAt:when}),{code:'PT409'});
 assert.equal((await users('Mira',true))[0].can_restore,false);
});

test('feedback goes to the private admin inbox and can be closed and reopened',async()=>{
 const send=(token,kind='bug')=>as('anon',()=>value('select feedback_submit_v85($1,$2,$3,$4) value',
  [token,kind,'Defter açılmıyor','Defteri açınca ekran boş kalıyor.']));
 await assert.rejects(send('fake-token'),{code:'PT401'});
 await assert.rejects(send(player.session_token),{code:'PT401'});
 await assert.rejects(send(other.session_token,'other'),{code:'PT400'});
 assert.equal(await send(other.session_token),true);
 await assert.rejects(send(other.session_token),{code:'PT429'});
 await assert.rejects(as('anon',()=>query('select * from kadim_admin_feedback_list_v85($1,$2,false,0)',['admin',adminPassword])),/permission denied/);
 const inbox=resolved=>as('service_role',()=>query('select * from kadim_admin_feedback_list_v85($1,$2,$3,0)',['admin',adminPassword,resolved]));
 const [report]=await inbox(false);
 assert.equal(report.username,'second');
 assert.equal(report.body,'Defteri açınca ekran boş kalıyor.');
 const set=(closed,password=adminPassword)=>as('service_role',()=>value('select kadim_admin_feedback_set_v85($1,$2,$3,$4) value',['admin',password,report.id,closed]));
 await assert.rejects(set(true,'wrong'),{code:'PT401'});
 assert.equal(await set(true),true);
 assert.deepEqual(await inbox(false),[]);
 assert.equal((await inbox(true))[0].title,'Defter açılmıyor');
 assert.equal(await set(false),true);
 assert.equal((await inbox(false))[0].id,report.id);
});

test('room access keeps the roster and private records intact; only members count as active',async()=>{
 const inspect=(action='inspect',opts={})=>as('service_role',()=>value('select kadim_admin_room_v86($1,$2,$3,$4,$5,$6,$7,$8) value',
  ['admin',opts.password||adminPassword,campaign,action,opts.value??null,opts.character??null,opts.target??null,opts.message??null]));
 const ping=token=>as('anon',()=>value('select campaign_presence_ping_v86($1,$2) value',[token,campaign]));
 const list=async()=>(await as('service_role',()=>query('select kadim_admin_room_list_v86($1,$2) value',['admin',adminPassword])))[0].value;
 await assert.rejects(as('anon',()=>value('select kadim_admin_room_v86($1,$2,$3,$4) value',['admin',adminPassword,campaign,'inspect'])),/permission denied/);
 await assert.rejects(inspect('inspect',{password:'wrong'}),{code:'PT401'});
 assert.equal(await ping(other.session_token),false);
 await query("insert into campaign_members(campaign_id,user_id,role) values($1,$2,'player')",[campaign,other.user_id]);
 const originals={session:2,notes:'private DM notes',inventory:[{id:'keep'}],characters:[{id:'hero',name:'Arda',hp:9,maxHp:12,inventory:[{id:'sword'}]}]};
 await query('update campaigns set state=$2 where id=$1',[campaign,JSON.stringify(originals)]);
 assert.equal(await ping(other.session_token),true);
 const secondSession=(await login('second'))[0].session_token;
 assert.equal(await ping(secondSession),true);
 assert.equal((await list()).online_count,1);
 const room=await inspect();
 assert.deepEqual(room.roster.map(x=>x.role).sort(),['dm','player']);
 assert.equal(room.roster.find(x=>x.name==='Arda').online,true);
 assert.equal(room.notes,undefined);assert.equal(room.characters[0].inventory,undefined);
 await assert.rejects(inspect('hp',{character:'hero',value:13}),{code:'PT400'});
 await inspect('hp',{character:'hero',value:5});
 await inspect('session',{value:3});
 await inspect('message',{message:'Resmî oda kontrolü.',target:other.user_id});
 await inspect('voice');
 const state=await value('select state value from campaigns where id=$1',[campaign]);
 assert.deepEqual(state,{...originals,session:3,characters:[{...originals.characters[0],hp:5}]});
 assert.equal((await value('select count(*) value from campaign_members where campaign_id=$1',[campaign])).toString(),'2');
 assert.deepEqual(await query('select title,body,user_id from campaign_notifications where campaign_id=$1',[campaign]),
  [{title:'Site Yönetimi',body:'Resmî oda kontrolü.',user_id:other.user_id}]);
 assert.deepEqual((await inspect()).history.slice(1,5).map(row=>row.action),['voice','message','session','hp']);
 await db.exec("update kadim_moderation_v85.room_presence set last_seen=now()-interval '91 seconds'");
 assert.equal((await list()).online_count,0);
});

test('second DM uses an independent short session and shares conflict-safe saves without a joining notice',async()=>{
 // Use the real account and original campaign owner from setup. Earlier
 // moderation tests archived that account; restore the fixture directly.
 await query('delete from kadim_moderation_v85.restrictions where user_id=$1',[player.user_id]);
 const [owner]=await login();
 const otherCampaign=(await query("insert into public.campaigns(code,name,state) values('OTHER1','Başka masa','{}') returning id"))[0].id;
 await db.exec('create table public.campaign_audit_log_v69(campaign_id uuid not null)');
 await db.exec(read('supabase/migrations/20261128112603_admin_co_dm_v88.sql'));
 await db.exec(read('supabase/migrations/20261217202428_kadim_save_integrity_v853.sql'));
 const open=(id=campaign,password=adminPassword)=>as('service_role',()=>value('select kadim_admin_codm_open_v88($1,$2,$3) value',['admin',password,id]));
 const metadata=async()=>query('select id,code,name,state,updated_at from campaigns where id=$1',[campaign]);
 const before=await metadata(),notices=await query('select id,title from campaign_notifications order by id');
 await assert.rejects(as('anon',()=>value('select kadim_admin_codm_open_v88($1,$2,$3) value',['admin',adminPassword,campaign])),/permission denied/);
 await assert.rejects(open(campaign,'wrong'),{code:'PT401'});
 const staff=await open();
 assert.equal(staff.name,'Site Yönetimi');
 assert.notEqual(staff.id,owner.user_id);
 assert.equal(staff.campaignId,campaign);
 assert.deepEqual(await metadata(),before);
 assert.deepEqual(await query('select id,title from campaign_notifications order by id'),notices);
 assert.equal((await value('select count(*) value from kadim_moderation_v85.room_staff_log where action=$1',['co_dm_start'])).toString(),'1');
 const setHeader=t=>query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-kadim-session':t})]);
 await as('anon',async()=>{
  await setHeader(staff.sessionToken);
  const [room]=await query('select * from campaign_load_v2($1,$2)',[staff.id,campaign]);
  assert.equal(room.role,'dm');
  assert.equal(room.members.some(m=>m.userId===staff.id),false);
  assert.equal(room.members.some(m=>m.userId===owner.user_id&&m.role==='dm'),true);
  assert.deepEqual((await query('select * from campaign_list_v2($1)',[staff.id])).map(x=>x.id),[campaign]);
  assert.deepEqual(await query('select * from campaign_load_v2($1,$2)',[staff.id,otherCampaign]),[]);
  assert.equal(await value('select campaign_presence_ping_v86($1,$2) value',[staff.sessionToken,otherCampaign]),false);
  await assert.rejects(query('select campaign_create_v2($1,$2)',[staff.id,'Escape scope']),{code:'PT403'});
  await assert.rejects(query('select campaign_join_v2($1,$2)',[staff.id,'OTHER1']),{code:'PT403'});
  await assert.rejects(query('select campaign_delete_dm($1,$2)',[staff.id,campaign]),{code:'PT403'});
  await assert.rejects(query('select dm_audit_clear_v69($1,$2)',[staff.sessionToken,campaign]),{code:'PT403'});
  await assert.rejects(query("select campaign_save_v2($1,$2,'{}'::jsonb)",[staff.id,campaign]),{code:'PT403'});
  // Two DMs start from the same state, then save edits to different keys.
  const base=room.state;
  await setHeader(owner.session_token);
  await value('select campaign_save_v31($1,$2,$3,$4) value',[owner.user_id,campaign,JSON.stringify(base),JSON.stringify({...base,notes:'Asıl DM notu'})]);
  await setHeader(staff.sessionToken);
  const merged=await value('select campaign_save_v31($1,$2,$3,$4) value',[staff.id,campaign,JSON.stringify(base),JSON.stringify({...base,session:9})]);
  assert.equal(merged.notes,'Asıl DM notu');
  assert.equal(merged.session,9);
  assert.deepEqual(merged.characters,base.characters);
 });
 assert.equal((await value('select count(*) value from kadim_moderation_v85.room_staff_log where action=$1',['co_dm_save'])).toString(),'1');
 const again=await open();
 assert.equal(again.id,staff.id);
 assert.notEqual(again.sessionToken,staff.sessionToken);
 assert.equal((await status(staff.sessionToken)).active,false);
 await as('anon',()=>query('select account_session_logout_v54($1)',[again.sessionToken]));
 assert.equal((await status(again.sessionToken)).active,false);
 assert.equal((await status(owner.session_token)).active,true);
 const rows=await as('service_role',()=>query('select * from kadim_admin_campaign_list($1,$2)',['admin',adminPassword]));
 assert.equal(rows.filter(x=>x.id===campaign).length,1);
 assert.equal(rows.find(x=>x.id===campaign).dm_name,owner.display_name);
});
