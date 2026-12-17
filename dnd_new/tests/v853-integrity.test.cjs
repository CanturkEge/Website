const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {createFixture,ids}=require('./v74-db-fixture.cjs');
require('../v78-core.js');require('../v76-core.js');
let f;
const query=async(sql,args)=>(await f.db.query(sql,args)).rows[0]?.data;
const save=(base,next,actor=ids.dm)=>query('select kadim_moderation_v85.campaign_save_v31($1,$2,$3,$4) data',[actor,ids.campaign,base,next]);
const view=user=>query('select state data from kadim_moderation_v85.campaign_load_v2($1,$2)',[user,ids.campaign]);
const systems=actor=>query('select campaign_systems_load_v83($1,$2) data',['test-'+actor,ids.campaign]);
const patch=(pub,priv,prev,actor='dm')=>query('select campaign_systems_save_v83($1,$2,$3,$4) data',['test-'+actor,ids.campaign,pub,{...priv,_base853:prev}]);
before(async()=>{
  f=await createFixture();await require('./v853-fixture.cjs')(f.db);
  await f.db.exec("create table kadim_moderation_v85.room_staff_log(campaign_id uuid, actor text,action text,detail text)");
});
after(async()=>await f?.close());

test('stale edits cannot resurrect a deleted character or a moved stack',async()=>{
  const base={characters:[{id:'a',hp:35},{id:'b',inventory:[{id:'loot',qty:5}]}]};
  const remote={characters:[{id:'b',inventory:[]}],groundLoot:[{id:'loot',qty:5}],notes:'remote'};
  await f.update(remote);
  const changed=structuredClone(base);
  changed.characters[0].hp--;changed.characters[1].inventory.push({id:'new'});
  const result=await save(base,changed);
  assert.deepEqual(result,{...remote,characters:[{id:'b',inventory:[{id:'new'}]}]});
  assert.deepEqual(await save({notes:'remote'},{notes:'local'}),{...result,notes:'local'});
});

test('concurrent XP operations and retries agree with history and level',async()=>{
  const hero={id:'hero',xp:100,xpHistory:[],level:1},base={characters:[hero]};
  const award=(id,amount,mode='add')=>({characters:[global.v78Xp.apply(hero,{id,mode,amount}).character]});
  await f.update(base);await save(base,award('first',50));
  const b=award('second',100),result=await save(base,b);
  assert.equal(result.characters[0].xp,250);
  assert.equal(result.characters[0].xpHistory[0].beforeXp,150);
  assert.deepEqual(await save(base,b),result);
  const next=(await save(base,award('third',60))).characters[0];
  assert.equal(next.level,2);assert.equal(next.xp,310);
  assert.equal((await save(base,award('take',30,'remove'))).characters[0].xp,280);
  assert.equal((await save(base,award('reset',1,'set'))).characters[0].xp,1);
});

test('player view redacts DM text while leaving the campaign unmodified',async()=>{
  const st={...f.initial,notes:'secret',worldMap:{locations:[{id:'town',dmNotes:'secret',name:'Town'}]},v80:{bastion:{notes:'secret',name:'Tower'}}};
  await f.update(st);
  assert.deepEqual(await view(ids.dm),st);
  const player=await view(ids.player);
  assert.equal(JSON.stringify(player).includes('secret'),false);
  assert.equal(player.worldMap.locations[0].name,'Town');
  assert.deepEqual(await f.state(),st);
});

test('partial or malformed backups fail; stale restore cannot replace a newer campaign',async()=>{
  const valid={session:1,characters:[{id:'a',name:'Hero'}],quests:[],market:[],encounter:[],npcs:[]};
  for(const bad of [{session:3,notes:'test'},{...valid,characters:[null]},{...valid,characters:[{id:'a',skills:{}}]},{...valid,characters:[{id:'a'},{id:'a'}]}])
    assert.throws(()=>global.v76Backup.validate(bad));
  await f.update(valid);
  const base={...valid,_restore853:true};
  await assert.rejects(save(base,{...valid,characters:[]}),/karakter listesi/);
  const fresh={...valid,session:2};
  await save(base,fresh);
  await assert.rejects(save(base,valid),/Kampanya değişti/);
  assert.deepEqual(await f.state(),fresh);
});

test('private pet survives a concurrent DM change; stale same-group patch is rejected',async()=>{
  await f.update(f.initial);
  const initial=await systems('dm');
  const pet={ownerCharacterId:ids.cleric,name:'Köpük',hp:6,public:false};
  await query("select campaign_pet_action_v83($1,$2,'create',$3) data",['test-player',ids.campaign,pet]);
  assert.equal((await systems('player')).public.pets[0].name,pet.name);
  assert.equal((await systems('other')).public.pets.length,0);
  await f.db.query("update campaign_members set role='dm' where user_id=$1",[ids.other]);
  await patch({factions:[{id:'a'}]},{},initial);
  await patch({},{traps:[{id:'t',dc:39,dmNote:'secret'}]},initial,'other');
  await assert.rejects(patch({factions:[]},{},initial,'other'),/bölüm değişti/);
  await assert.rejects(patch({pets:[]},{},initial),/bölüm değişti/);
  const saved=await systems('dm');
  assert.equal(saved.public.factions[0].id,'a');assert.equal(saved.private.traps[0].id,'t');
  assert.equal(saved.public.pets.length,1);assert.deepEqual((await systems('player')).private.traps,[]);
});
