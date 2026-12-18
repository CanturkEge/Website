const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {ids,createFixture}=require('./v74-db-fixture.cjs');
let f;
const c=ids.cleric,w=ids.wizard;
const query=(q,a=[])=>f.db.query(q,a);
const cast=(spellId,slot,opts={})=>f.act('player','cast',{characterId:c,spellId,slot,targets:['c:'+w],...opts});
const give=async (hero={},active=true)=>{
 const s=structuredClone(f.initial);s.encounterActive=active;Object.assign(s.characters[0],hero);
 await f.db.exec('delete from campaign_tools_v74');await f.update(s);return s;
};
test.before(async()=>{
 f=await createFixture();const before=await f.state();
 await require('./v854-fixture.cjs')(f.db);assert.deepEqual(await f.state(),before);
});
test.after(()=>f.close());
test('catalogue, domains and oaths agree with SQL at all levels',async()=>{
 const ctx={};ctx.window=ctx;vm.createContext(ctx);
 for(const path of ['v47-data','v52-data','v53-data','v854-spells','v74-core','v81-core'])vm.runInContext(fs.readFileSync(path+'.js','utf8'),ctx);
 const rules=Object.fromEntries((await query('select id,data from adventure_rules_v74')).rows.map(r=>[r.id,r.data]));
 const names=new Set();
 for(const s of ctx.V47_SPELLS){
  assert.ok(!names.has(s.id));names.add(s.id);assert.equal(rules['spell:'+s.id].level,s.level);
  if(s.classes.includes('Wizard'))assert.equal(ctx.v81WizardRules.resolve(ctx.V47_SPELLS,{id:'spell-7',name:s.name}).id,s.id);
 }
 assert.equal(names.size,344);
 for(const cl of ['Paladin','Cleric','Ranger','Artificer','Sorcerer']){
  const subs=cl==='Cleric'?Object.keys(ctx.V52_CLERIC_DOMAINS):Object.keys(ctx.V53_SUBCLASS_FEATURES[cl]);
  for(const sub of subs)for(let level=1;level<=20;level++){
   const actual=Array.from(ctx.v74Rules.spells({className:cl,subclass:sub,level}),s=>s.name.toLowerCase()).sort();
   const tab=rules['casting:'+cl+':'+sub]||rules['casting:'+cl+':'];
   assert.deepEqual(actual,[...tab[level].automatic].sort(),cl+' '+sub+' '+level);
   if(level===20&&['Cleric','Paladin','Artificer'].includes(cl))assert.equal(actual.length,10);
  }
 }
});
test('Fireball: failed second action spends no slot, override is DM-only and single-use',async()=>{
 await give({className:'Wizard',subclass:'Evocation',preparedSpells:['Fireball','Fire Bolt']});
 await cast('fireball',3);await assert.rejects(cast('fireball',3),/aksiyon hakkın/);
 assert.equal((await f.state()).characters[0].spellSlotsUsed['3'],1);
 await assert.rejects(f.act('player','permit',{characterId:c}));
 await f.act('dm','permit',{characterId:c});await cast('fireball',3);await assert.rejects(cast('fire-bolt',0),/aksiyon/);
});
test('reaction refreshes at the start of the owner turn only',async()=>{
 await give();const shield=()=>f.act('other','cast',{characterId:w,spellId:'shield',slot:1});
 await shield();await assert.rejects(shield(),/tepki/);
 let s=await f.state();s.encounter[0].turn=false;s.encounter[2].turn=true;await f.update(s);
 await assert.rejects(shield(),/tepki/);s.encounter[2].turn=false;s.encounter[1].turn=true;await f.update(s);await shield();
});
test('bonus spell in either order; legal cantrip; Action Surge grants one extra action',async()=>{
 const ch={preparedSpells:['Healing Word','Guiding Bolt','Sacred Flame']};
 await give(ch);await cast('healing-word',1);await assert.rejects(cast('guiding-bolt',1),/Bonus/);await cast('sacred-flame',0);
 await give(ch);await cast('guiding-bolt',1);await assert.rejects(cast('healing-word',1),/Bonus/);
 await give({className:'Fighter',subclass:'Champion'});
 const spend=()=>f.act('player','turn_use',{characterId:c,kind:'action'});
 await spend();await f.act('player','resource',{characterId:c,resourceId:'v74_surge'});await spend();await assert.rejects(spend(),/aksiyon/);
});
test('legacy wizard selections, ritual concentration, expiry and recovery shortcut',async()=>{
 const old={id:'spell-7',name:'Fire Bolt'},mm={id:'spell-17',name:'Magic Missile'},book=[mm,{id:'v47-detect-magic',name:'Detect Magic'}];
 await give({className:'Wizard',subclass:'Evocation',wizardSpellbookVersion:82,spellbookSpells:book,preparedSpells:[old,mm]},false);
 const save=()=>query('select wizard_spellbook_set_v81($1,$2,$3,$4,$5,$6)',['test-player',ids.campaign,'Evocation',JSON.stringify([{id:'v47-magic-missile'},book[1]]),'[{"id":"v47-magic-missile"}]','[{"id":"v47-fire-bolt"}]']);
 await save();assert.equal((await f.state()).characters[0].preparedSpells.length,2);
 await query('select wizard_ritual_cast_v81($1,$2,$3)',['test-player',ids.campaign,'detect-magic']);
 assert.equal((await f.load('dm')).effects[0].concentration,true);
 await query("select wizard_rest_v82('test-dm',$1,$2,'long')",[ids.campaign,c]);assert.equal((await f.load('dm')).effects.length,0);
 await assert.rejects(f.act('player','resource',{characterId:c,resourceId:'v74_recovery'}),/Arcane Recovery/);
 const s=await f.state();s.characters[0].preparedSpells.push({id:'homebrew',name:'Özel'});await f.update(s);
 await assert.rejects(save(),/korunuyor/);assert.deepEqual((await f.state()).characters[0].preparedSpells,s.characters[0].preparedSpells);
});
test('material, range and area checks are atomic. DM rejects stale or repeated results',async()=>{
 const ch={preparedSpells:['Revivify','Guiding Bolt']};
 await give(ch);await assert.rejects(cast('revivify',3),/elmas/);
 const s=await give({...ch,inventory:[{sourceItemId:'ex-v66-diamond-300',qty:2,id:'gem'}]});
 s.characters[1].tempHp=8;await f.update(s);
 await cast('revivify',3,{materialId:'gem'});assert.equal((await f.state()).characters[0].inventory[0].qty,1);
 const row=(await f.load('dm')).log[0];
 const resolve=(role,hp=35)=>f.act(role,'resolve',{logId:row.id,target:'c:'+w,delta:-10,hp,tempHp:8});
 await assert.rejects(resolve('player'));await assert.rejects(resolve('dm',31),/değişti/);await resolve('dm');await assert.rejects(resolve('dm'));
 const applied=await f.state();assert.equal(applied.encounter[1].hp,33);assert.equal(applied.characters[1].tempHp,0);
 const z=await give({className:'Wizard',preparedSpells:['Fireball','Cure Wounds']});
 z.battleMap.tokens[1].x=10;await f.update(z);
 await assert.rejects(cast('cure-wounds',1),/menzil/);
 await assert.rejects(cast('fireball',3,{centerX:1,centerY:1}),/alan/);
 await cast('fireball',3,{centerX:9,centerY:2});
});
test('monster temporary HP absorbs damage once across consecutive spell results',async()=>{
 const s=await give({preparedSpells:['Guiding Bolt']},false);
 s.encounter[2].tempHp=5;await f.update(s);
 const target='e:fighter-goblin';
 for(const tempHp of [5,0]){
  await cast('guiding-bolt',1,{targets:[target]});
  const logId=(await f.load('dm')).log[0].id;
  await f.act('dm','resolve',{logId,target,hp:12,tempHp,delta:-5});
 }
 const monster=(await f.state()).encounter[2];
 assert.equal(monster.tempHp,0);assert.equal(monster.hp,7);
});
test('wall, mud, stun and zero HP all apply to the same token',async()=>{
 const token='a'.repeat(42);
 await query("insert into account_sessions_v54 values($1,encode(digest($2,'sha256'),'hex'),now()+interval '1 day')",[ids.player,token]);
 const move=x=>query("select battle_token_move_v60($1,$2,'token-cleric',$3,2) m",[token,ids.campaign,x]);
 let s=await give();s.battleMap.props=[{x:4,y:2,w:1,h:1,blocksMove:true}];await f.update(s);await assert.rejects(move(5),/engel/);
 s.battleMap.props=[{x:4,y:2,w:1,h:1,difficult:true}];await f.update(s);assert.equal((await move(5)).rows[0].m.movedFeet,20);
 await f.act('dm','effect_add',{name:'Stunned',targets:['c:'+c],remaining:1,visible:true});
 await assert.rejects(move(6),/hareket/);await assert.rejects(cast('guiding-bolt',1),/aksiyon/);
 await give({hp:0});await assert.rejects(move(3),/hareket/);
});
test('racial grants and selection gate',async()=>{
 await give({species:'Elf',subspecies:'High Elf',className:'Fighter',subclass:'Champion',preparedSpells:[]});
 await f.act('player','ancestry',{characterId:c,spellId:'fire-bolt'});await cast('fire-bolt',0);
 await assert.rejects(f.act('player','ancestry',{characterId:c,spellId:'light'}),/kilitli/);
 await give({species:'Elf',subspecies:'Drow',className:'Fighter',preparedSpells:[]},false);
 await cast('darkness',0,{innate:true});await assert.rejects(cast('darkness',0,{innate:true}),/dinlenme/);
 await give({className:'Ranger',subclass:'Hunter',preparedSpells:['Goodberry']},false);
 const swap=()=>query("select kadim_moderation_v85.character_choices_set($1,$2,'Hunter','','[\"Fog Cloud\"]')",[ids.player,ids.campaign]);
 await assert.rejects(swap(),/seviye/);const s=await f.state();s.characters[0].level++;await f.update(s);await swap();
});
test('party long rest ends Haste, personal refresh only covers that caster',async()=>{
 await give({className:'Wizard',subclass:'Evocation',preparedSpells:['Haste']},false);
 await cast('haste',3);
 const s=await f.state();s.characters[1].resources={v854_rest:'other'};await f.update(s);
 assert.equal((await f.load('dm')).effects.length,1);
 s.characters[0].resources={v854_rest:'mine'};await f.update(s);
 assert.equal((await f.load('dm')).effects.length,0);
});
