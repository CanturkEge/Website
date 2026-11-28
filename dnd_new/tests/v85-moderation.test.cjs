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
 await db.exec(read('v54-update.sql'));
 const admin=read('admin-update.sql');
 const adminTable=admin.slice(admin.indexOf('create table'),admin.indexOf('alter table'));
 const adminFn=admin.slice(admin.indexOf('create or replace function public.kadim_admin_valid'),admin.indexOf('create or replace function public.campaign_delete_dm'));
 const session=read('v66-update.sql').match(/create or replace function public\.v66_session_user[\s\S]+?\$\$;/)[0];
 await db.exec(adminTable+adminFn+session+
  'grant select on public.accounts,public.campaign_members to service_role;');
 await query("insert into kadim_admin_settings(singleton,username,password_hash) values(true,'admin',extensions.crypt($1,extensions.gen_salt('bf',4)))",[adminPassword]);
 [player]=await query("select * from account_register_v54('adventurer',$1,'Mira')",[playerPassword]);
 [other]=await query("select * from account_register_v54('second', $1, 'Arda')",[playerPassword]);
 [{campaign_id:campaign}]=await query("select * from campaign_create_v2($1,'Test Kampanya')",[player.user_id]);
 await db.exec(read('supabase/migrations/20261128103415_account_moderation_v85.sql'));
 await db.exec(read('supabase/migrations/20261128103422_require_legacy_game_sessions_v85.sql'));
 await db.exec(read('supabase/migrations/20261128105024_player_feedback_v85.sql'));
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
