/* v31: reliability/performance patch. Security/auth behavior is intentionally unchanged. */
const V31_VERSION='31.0';
const v31Clone=value=>value==null?value:(globalThis.structuredClone?structuredClone(value):JSON.parse(JSON.stringify(value)));
const v31Object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function v31Equal(a,b){
  if(Object.is(a,b))return true;
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((value,index)=>v31Equal(value,b[index]));
  if(v31Object(a)||v31Object(b)){
    if(!v31Object(a)||!v31Object(b))return false;
    let aKeys=Object.keys(a),bKeys=Object.keys(b);
    return aKeys.length===bKeys.length&&aKeys.every(key=>Object.hasOwn(b,key)&&v31Equal(a[key],b[key]));
  }
  return false;
}

function v31ItemKey(item={},scope='inventory'){
  if(scope==='ground')return String(item.groundId||item.id||'');
  return String(item.id||item.groundId||'');
}
window.v31ItemKey=v31ItemKey;

function v31EnsureId(item,key='id'){
  if(!v31Object(item))return false;
  if(item[key])return false;
  item[key]=uid();
  return true;
}
function v31NormalizeList(list,key='id'){
  let changed=false,seen=new Set();
  for(let item of list||[]){
    if(!v31Object(item))continue;
    changed=v31EnsureId(item,key)||changed;
    let value=String(item[key]||'');
    if(value&&seen.has(value)){item[key]=uid();value=String(item[key]);changed=true}
    if(value)seen.add(value);
  }
  return changed;
}
function v31NormalizeIds(target=state){
  if(!target)return false;
  let changed=false;
  for(let key of ['characters','npcs','encounter','encounterTemplates','customMonsters','market']){
    changed=v31NormalizeList(target[key])||changed;
  }
  for(let c of target.characters||[]){
    c.inventory??=[];
    changed=v31NormalizeList(c.inventory)||changed;
  }
  target.guildInventory??=[];
  changed=v31NormalizeList(target.guildInventory)||changed;
  target.groundLoot??=[];
  changed=v31NormalizeList(target.groundLoot)||changed;
  changed=v31NormalizeList(target.groundLoot,'groundId')||changed;
  return changed;
}

function v31StableArray(list){
  return Array.isArray(list)&&list.every(x=>v31Object(x)&&v31ItemKey(x));
}
function v31Merge(base,local,remote){
  if(v31Equal(local,base))return v31Clone(remote);
  if(v31Equal(remote,base)||v31Equal(local,remote))return v31Clone(local);
  if(v31Object(local)&&v31Object(remote)&&v31Object(base)){
    let out={},keys=new Set([...Object.keys(base),...Object.keys(local),...Object.keys(remote)]);
    for(let key of keys){
      let bh=Object.hasOwn(base,key),lh=Object.hasOwn(local,key),rh=Object.hasOwn(remote,key);
      let localSame=lh===bh&&(!lh||v31Equal(local[key],base[key]));
      let remoteSame=rh===bh&&(!rh||v31Equal(remote[key],base[key]));
      if(localSame){if(rh)out[key]=v31Clone(remote[key]);continue}
      if(remoteSame){if(lh)out[key]=v31Clone(local[key]);continue}
      if(lh&&rh)out[key]=v31Merge(bh?base[key]:undefined,local[key],remote[key]);
      else if(lh)out[key]=v31Clone(local[key]);
    }
    // An XP edit made while another save was in flight must survive its acknowledgement.
    if(window.v78Xp&&Array.isArray(local.xpHistory)&&Array.isArray(remote.xpHistory)
      &&!v31Equal(local.xpHistory,base.xpHistory)&&!v31Equal(remote.xpHistory,base.xpHistory)){
      let known=new Set([...(base.xpHistory||[]),...remote.xpHistory].map(row=>row.id)),xp=remote;
      for(let op of [...local.xpHistory].reverse()){
        if(!op.id||known.has(op.id)||!['add','remove','set'].includes(op.mode))continue;
        known.add(op.id);xp=window.v78Xp.apply(xp,op).character;
      }
      Object.assign(out,{xp:xp.xp,level:xp.level,xpHistory:v31Clone(xp.xpHistory)});
    }
    return out;
  }
  if(v31StableArray(local)&&v31StableArray(remote)&&v31StableArray(base)){
    let b=new Map(base.map(x=>[v31ItemKey(x),x])),l=new Map(local.map(x=>[v31ItemKey(x),x])),r=new Map(remote.map(x=>[v31ItemKey(x),x])),out=[];
    for(let item of local){
      let key=v31ItemKey(item),baseItem=b.get(key),remoteItem=r.get(key);
      if(baseItem&&!remoteItem)continue;
      out.push(remoteItem?v31Merge(baseItem,item,remoteItem):v31Clone(item));
    }
    for(let item of remote){let key=v31ItemKey(item);if(!l.has(key)&&!b.has(key))out.push(v31Clone(item))}
    return out;
  }
  return v31Clone(local);
}

let v31Baseline=current?v31Clone(state):null;
let v31BaselineCampaign=current?.id||null;
let v31PendingSave=null;
let v31SaveChain=Promise.resolve();
let v31Revision=0;
let v31SaveFailed=false;
let v31SaveActive=false;
let v31RetryDelay=2500;
let v31Adopting=false;

// The server merges object keys independently. Omit unchanged roots from both sides.
function v31Changes(base,next){
  let p_base={},p_state={};
  for(let key of new Set([...Object.keys(base),...Object.keys(next)])){
    if(v31Equal(base[key],next[key]))continue;
    if(Object.hasOwn(base,key))p_base[key]=base[key];
    if(Object.hasOwn(next,key))p_state[key]=next[key];
  }
  return {p_base,p_state};
}
async function v31Commit(job){
  if(current?.id!==job.campaignId||v31BaselineCampaign!==job.campaignId||!v31Baseline)throw Error('Kampanya kaydı yeniden yüklenmeli');
  v31NormalizeIds(state);
  const snapshot=v31Clone(state),delta=job.restore
    ?{p_base:{...v31Baseline,_restore853:true},p_state:snapshot}
    :v31Changes(v31Baseline,snapshot);
  const uiCommit=window.kadimUiState?.beginCommit($('#view'));
  if(!Object.keys(delta.p_base).length&&!Object.keys(delta.p_state).length){
    window.kadimUiState?.finishCommit(uiCommit);toast('Bulut güncel');return true;
  }
  const result=await db.rpc('campaign_save_v31',{p_user:auth.id,p_campaign:job.campaignId,...delta});
  if(result.error||!v31Object(result.data))throw result.error||Error('Kampanya kaydedilemedi');
  const merged=result.data;
  if(current?.id!==job.campaignId)return true;
  v31Baseline=merged;
  v31RetryDelay=2500;
  window.kadimUiState?.finishCommit(uiCommit);
  // Rebase ONLY edits newer than the request. The response already includes this job.
  const before=state;
  state=normalized(v31Merge(snapshot,state,merged));
  v31NormalizeIds(state);
  if(typeof prEnsure==='function')prEnsure();
  if(!v31Equal(before,state)&&page!=='guide')render();
  if(!v31PendingSave&&!v31Equal(state,merged))save();
  if(!v31PendingSave)toast('Buluta kaydedildi');
  if(realtimeChannel&&realtimeCampaignId===job.campaignId){
    Promise.resolve().then(()=>realtimeChannel?.send({type:'broadcast',event:'campaign-changed',payload:window.kadimUiState?.realtimePayload({campaignId:job.campaignId})||{campaignId:job.campaignId,at:Date.now()}})).catch(()=>{});
  }
  return true;
}
function v31QueuePending(){
  if(!v31PendingSave||v31SaveActive)return v31SaveChain;
  const job=v31PendingSave;
  v31PendingSave=null;v31SaveActive=true;v31SaveFailed=false;
  clearTimeout(saveTimer);
  v31SaveChain=v31Commit(job).catch(error=>{
    if(job.restore){job.error=error;return false}
    v31SaveFailed=true;
    if(current?.id===job.campaignId&&current.role==='dm'){
      v31PendingSave??=job;
      clearTimeout(saveTimer);
      saveTimer=setTimeout(v31QueuePending,v31RetryDelay);
      v31RetryDelay=Math.min(30000,v31RetryDelay*2);
    }
    toast('Kayıt hatası — otomatik tekrar denenecek',true);
    console.error('Kadim v31 save:',error);
    return false;
  }).finally(()=>{
    v31SaveActive=false;
    if(v31PendingSave&&!v31SaveFailed){clearTimeout(saveTimer);saveTimer=setTimeout(v31QueuePending,350)}
  });
  return v31SaveChain;
}
async function flushSave(){
  for(let i=0;i<10&&(v31PendingSave||v31SaveActive);i++){
    if(!await v31QueuePending())return false;
  }
  return !v31PendingSave&&!v31SaveActive&&!v31SaveFailed;
}
window.flushSave=flushSave;
// Unlike normal edits, an import is never replayed automatically on failure.
window.v31Restore=async function(next){
  if(current?.role!=='dm'||v31PendingSave||v31SaveActive)throw Error('Önce bekleyen kayıt tamamlanmalı.');
  const before=state,room=current;
  const job={campaignId:room.id,revision:++v31Revision,restore:true};
  try{
    state=next;v31NormalizeIds(state);prEnsure();
    v31PendingSave=job;
    if(!await v31QueuePending())throw job.error||Error('Yedek kaydedilemedi.');
  }catch(error){
    if(current===room&&state===next){state=before;render();queueMicrotask(()=>syncFromServer(false))}
    throw error;
  }
};

clearTimeout(saveTimer);
save=function(){
  if(!current||current.role!=='dm')return Promise.resolve(false);
  v31PendingSave={campaignId:current.id,revision:++v31Revision};
  v31SaveFailed=false;
  clearTimeout(saveTimer);
  saveTimer=setTimeout(v31QueuePending,350);
  toast('Kaydediliyor');
  return v31SaveChain;
};
if(earlyCampaign&&current?.id===earlyCampaign.id){
  v31Baseline=earlyCampaign.base;
  if(earlyCampaign.dirty)save();
}
earlyCampaign=null;

function v31ResetCampaignCaches(){
  if(typeof prDiceRows!=='undefined')prDiceRows=[];
  if(typeof prDiceCampaign!=='undefined')prDiceCampaign=null;
  if(typeof prDiceLoading!=='undefined')prDiceLoading=false;
  if(typeof sessionMessages!=='undefined')sessionMessages=[];
  if(typeof sessionNotifications!=='undefined')sessionNotifications=[];
  if(typeof sessionLoadedRoom!=='undefined')sessionLoadedRoom=null;
  if(typeof sessionNotificationRoom!=='undefined')sessionNotificationRoom=null;
  if(typeof sessionLoading!=='undefined')sessionLoading=false;
  if(typeof sessionNotificationLoading!=='undefined')sessionNotificationLoading=false;
  if(typeof sessionUnread!=='undefined')sessionUnread=0;
  if(typeof exWalletRows!=='undefined')exWalletRows=[];
  if(typeof exGuildWallet!=='undefined')exGuildWallet=null;
  if(typeof exWalletCampaign!=='undefined')exWalletCampaign=null;
  if(typeof exWalletLoading!=='undefined')exWalletLoading=false;
  if(typeof v27MonsterCategory!=='undefined')v27MonsterCategory='all';
  if(typeof v27MonsterCr!=='undefined')v27MonsterCr='all';
  if(typeof v27MonsterQuery!=='undefined')v27MonsterQuery='';
  window.kadimSyncQueued=false;
}

function v31AdoptLoadedCampaign(raw=state){
  if(!current||v31Adopting)return;
  v31Adopting=true;
  try{
    v31Revision++;
    v31Baseline=v31Clone(raw||{});
    v31BaselineCampaign=current.id;
    v31NormalizeIds(state);
    if(typeof prEnsure==='function')prEnsure();
    if(current.role==='dm'&&!v31Equal(state,v31Baseline))save();
  }finally{v31Adopting=false}
}
window.v31OnLoad=raw=>{
  v31ResetCampaignCaches();
  $('#view').innerHTML='';
  v31AdoptLoadedCampaign(raw);
};
const v31RenderBase=render;
render=function(){
  if(current&&v31BaselineCampaign!==current.id)window.v31OnLoad(state);
  return v31RenderBase();
};
let v31Navigation=0;
const v31LoadBase=loadCampaign;
loadCampaign=async function(id){
  const request=++v31Navigation;
  if(current?.id&&!(await flushSave()))return alert('Kayıt tamamlanamadı; kampanya değiştirilmedi. Bağlantıyı kontrol edip tekrar dene.');
  const rev=v31Revision;
  await v31LoadBase(id,()=>{
    if(request!==v31Navigation)return false;
    if(rev!==v31Revision){render();toast('Masa güncellendi. Odayı tekrar seç.',true);return false}
    return true;
  });
  if(request!==v31Navigation||current?.id!==id)return;
  window.scrollTo?.(0,0);let aside=document.querySelector('aside');if(aside)aside.scrollTop=0;
};
const v31SyncBase=syncFromServer;
syncFromServer=async function(showStatus=false){
  if(document.hidden&&!showStatus||!current)return;
  if(syncLoading){window.kadimSyncQueued=true;return}
  const room=current;
  if(room.role==='dm'&&!(await flushSave()))return toast('Bulut eşitleme bekletildi; yerel kayıt korunuyor',true);
  if(current!==room)return;
  const rev=v31Revision;
  let accepted=false;
  await v31SyncBase(showStatus,raw=>{
    if(current!==room||rev!==v31Revision||v31PendingSave||v31SaveActive)return false;
    v31Baseline=v31Clone(raw||{});v31BaselineCampaign=room.id;
    accepted=true;return true;
  });
  if(!accepted||current!==room||rev!==v31Revision)return;
  v31NormalizeIds(state);
  if(typeof prEnsure==='function')prEnsure();
  if(room.role==='dm'&&!v31Equal(state,v31Baseline))save();
};
const v31LobbyBase=showLobby;
showLobby=async function(){
  v31Navigation++;
  if(!(await flushSave()))return alert('Kayıt tamamlanamadı; salon ekranına geçilmedi. Bağlantıyı kontrol edip tekrar dene.');
  v31ResetCampaignCaches();
  v31Baseline=null;
  v31BaselineCampaign=null;
  return v31LobbyBase();
};

$('#homeLink').onclick=async e=>{e.preventDefault();if(typeof coDmMode!=='undefined'&&coDmMode){page='dashboard';render();return}await showLobby()};
$('#logoutBtn').onclick=async()=>{if(!(await flushSave()))return alert('Kayıt tamamlanamadığı için çıkış durduruldu. Bağlantıyı kontrol edip tekrar dene.');if(typeof coDmMode!=='undefined'&&coDmMode)return closeCoDmSession();return logoutAccount()};
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushSave();else if(current)syncFromServer(false)});
window.addEventListener('pagehide',()=>{flushSave()});
window.addEventListener('beforeunload',event=>{if(v31PendingSave||v31SaveActive||v31SaveFailed){event.preventDefault();event.returnValue=''}});

/* Rules reliability: ASI budget, armor metadata/proficiency and AC formulas. */
Object.assign(V25_ARMOR,{
  'ex-mithral-shirt':{slot:'armor',armorType:'medium',armorBase:13},
  'ex-adamantine-plate':{slot:'armor',armorType:'heavy',armorBase:18,strRequirement:15,stealthDisadvantage:true},
  'ex-armor-resistance':{slot:'armor',armorType:'heavy',armorBase:18,acBonus:1,strRequirement:15,stealthDisadvantage:true},
  'ex-cloak-protection':{slot:'wondrous',acBonus:1,saveBonus:1},
  'ex-armor-martyr':{slot:'wondrous',acBonus:1},
  'ex-robe-stars':{slot:'wondrous',saveBonus:1}
});

prLevelBonus=function(c){
  v30Build(c);
  const freeFeat=c.species==='Human'&&c.subspecies==='Versatile Human'?1:0;
  let remaining=Math.max(0,v30AsiCount(c)*2-Math.max(0,(c.feats||[]).length-freeFeat)*2),out=Object.fromEntries(PR_ABILITIES.map(k=>[k,0]));
  for(let key of PR_ABILITIES){let requested=Math.max(0,Math.trunc(+c.asiAllocations?.[key]||0)),applied=Math.min(requested,remaining);out[key]=applied;remaining-=applied}
  return out;
};

function v31ArmorAccess(c){
  let access=new Set();
  let base={Barbarian:['light','medium','shield'],Bard:['light'],Cleric:['light','medium','shield'],Druid:['light','medium','shield'],Fighter:['light','medium','heavy','shield'],Monk:[],Paladin:['light','medium','heavy','shield'],Ranger:['light','medium','shield'],Rogue:['light'],Sorcerer:[],Warlock:['light'],Wizard:[],Artificer:['light','medium','shield']}[c.className]||[];
  base.forEach(x=>access.add(x));
  if(c.className==='Cleric'&&['Life','Nature','Tempest','War','Forge','Order','Twilight'].includes(c.subclass))access.add('heavy');
  if(c.className==='Bard'&&['Valor','Swords'].includes(c.subclass))access.add('medium');
  if(c.className==='Bard'&&c.subclass==='Valor')access.add('shield');
  if(c.className==='Warlock'&&c.subclass==='Hexblade'){access.add('medium');access.add('shield')}
  if(c.subspecies==='Mountain Dwarf'||c.subspecies==='Githyanki'){access.add('light');access.add('medium')}
  if(c.subspecies==='Hobgoblin')access.add('light');
  return access;
}
function v31EquipProblem(c,item){
  v25HydrateItem(item);
  if(item.equipped)return '';
  let slot=item.slot||(item.armorBase!=null?'armor':''),access=v31ArmorAccess(c);
  if(slot==='armor'&&c.species==='Tortle')return 'Tortle 2014 doğal kabuğu nedeniyle zırh giyemez; kalkan kullanabilir.';
  if(slot==='armor'&&item.armorType&&!access.has(item.armorType))return `${c.className}, ${item.armorType} zırhta proficient değil. Uygulama sessizce yanlış attack/save/spell hesabı üretmemek için kuşanmayı durdurdu.`;
  if(slot==='shield'&&!access.has('shield'))return `${c.className} kalkan proficiency sahibi değil. Kalkan kuşanmak class özelliklerini ve büyü kullanımını bozabilir.`;
  return '';
}
window.v31ToggleEquip=async function(button,index){
  let c=myChar(),item=c?.inventory?.[index];
  if(!item)return;
  let problem=v31EquipProblem(c,item);
  if(problem)return alert(problem);
  button.disabled=true;
  let {error}=await db.rpc('inventory_equip_v31',{p_user:auth.id,p_campaign:current.id,p_item_index:index,p_expected_id:v31ItemKey(item),p_expected_name:item.name||''});
  if(error){button.disabled=false;return alert(error.message+'\n\nv31-update.sql dosyasını çalıştırdığından emin ol.')}
  await syncFromServer(true);
  let now=myChar()?.inventory?.find(x=>v31ItemKey(x)===v31ItemKey(item));
  if(now?.equipped&&now.strRequirement&&prStats(myChar()).STR<now.strRequirement)toast(`Kuşanıldı; STR ${now.strRequirement} altı olduğu için hız -10 ft`,true);
};
window.v31TrashItem=async function(button,index){
  let item=myChar()?.inventory?.[index];
  if(!item||!confirm(`${item.name} kalıcı olarak çöpe atılsın mı?`))return;
  button.disabled=true;
  let {error}=await db.rpc('inventory_delete_v31',{p_user:auth.id,p_campaign:current.id,p_item_index:index,p_expected_id:v31ItemKey(item),p_expected_name:item.name||''});
  if(error){button.disabled=false;return alert(error.message+'\n\nv31-update.sql dosyasını çalıştırdığından emin ol.')}
  await syncFromServer(true);
};

prAutoAC=function(c){
  let s=prStats(c),dex=prMod(s.DEX),con=prMod(s.CON),wis=prMod(s.WIS),items=v25Equipped(c),armor=items.find(x=>x.slot==='armor'||x.armorBase!=null),shield=items.find(x=>x.slot==='shield'),base;
  if(c.species==='Tortle')base=17;
  else if(armor){
    base=Number(armor.armorBase)||10;
    if(armor.armorType==='light')base+=dex;
    else if(armor.armorType==='medium')base+=Math.min(2,dex);
    base+=Number(armor.acBonus)||0;
  }else{
    let mode=PR_AC_BASE[c.className]??10;
    if(mode==='unarmored-con')base=10+dex+con;
    else if(mode==='unarmored-wis')base=shield?10+dex:10+dex+wis;
    else if(mode===14)base=12+Math.min(2,dex);
    else if(mode===12)base=11+dex;
    else if(mode===10)base=10+dex;
    else base=+mode||10;
  }
  let shieldBonus=shield?(Number(shield.acBonus)||2):0;
  let other=items.filter(x=>x!==armor&&x!==shield&&x.slot!=='armor'&&x.slot!=='shield').reduce((sum,x)=>sum+(Number(x.acBonus)||0),0);
  return base+shieldBonus+other;
};
function v31EquipmentSaveBonus(c){return v25Equipped(c).reduce((sum,item)=>sum+(Number(item.saveBonus)||0),0)}
const v31SkillBonusBase=v25SkillBonus;
v25SkillBonus=function(c,name){let bonus=v31SkillBonusBase(c,name);return name?.includes('Saving Throw')?bonus+v31EquipmentSaveBonus(c):bonus};
prStatGrid=function(c,dm=false){let stats=prStats(c),sp=prSpecies(c.species).bonus,lv=prLevelBonus(c),cl=prClass(c.className),itemSave=v31EquipmentSaveBonus(c);return `<div class="pr-statgrid">${PR_ABILITIES.map(k=>{let mod=prMod(stats[k]),saveBonus=mod+(cl.saves.includes(k)?prProf(c.level):0)+itemSave;return `<article><b>${k}</b><strong>${stats[k]}</strong><span>${prSigned(mod)} mod • ${prSigned(saveBonus)} save</span><small>Temel ${c.baseStats?.[k]??10}${sp[k]?` + species ${sp[k]}`:''}${lv[k]?` + ASI ${lv[k]}`:''}${c.statOverrides?.[k]?` + DM ${c.statOverrides[k]}`:''}${itemSave?` + eşya save ${itemSave}`:''}</small>${dm?`<button class="ghost" data-pr-stat="${c.id}|${k}">DM ±</button>`:''}</article>`}).join('')}</div>`};

/* One combat source of truth for linked player characters. */
window.v31SyncCharacterFromEncounter=function(fighter,parts={hp:true}){
  if(!fighter?.characterId)return;
  let c=state.characters.find(x=>x.id===fighter.characterId);
  if(!c)return;
  if(parts.hp)c.hp=Math.max(0,Math.min(+c.maxHp||Number.MAX_SAFE_INTEGER,+fighter.hp||0));
  if(parts.effects)c.effects=(fighter.effects||[]).map(x=>typeof x==='string'?x:x?.name).filter(Boolean);
};
window.v31SyncEncounterFromCharacter=function(c,parts={hp:true}){
  if(!c)return;
  for(let fighter of state.encounter||[]){
    if(fighter.characterId!==c.id)continue;
    fighter.name=c.name;
    fighter.ac=c.ac;
    fighter.maxHp=c.maxHp;
    if(parts.hp)fighter.hp=Math.max(0,Math.min(+c.maxHp||Number.MAX_SAFE_INTEGER,+c.hp||0));
    if(parts.effects){
      let old=new Map((fighter.effects||[]).map(x=>[typeof x==='string'?x:x?.name,x]));
      fighter.effects=(c.effects||[]).map(x=>{let name=typeof x==='string'?x:x?.name;return old.get(name)||name}).filter(Boolean);
    }
  }
};
const v31EnsureBase=prEnsure;
prEnsure=function(){
  v31NormalizeIds(state);
  v31EnsureBase();
  for(let c of state.characters||[])window.v31SyncEncounterFromCharacter(c,{hp:true,effects:true});
};

/* Avoid rebinding the entire page whenever bestiary filters change. */
window.v31BindMonsterCards=function(){
  document.querySelectorAll('#monsterList [data-spawn]').forEach(button=>button.onclick=()=>{let m=allMonsters().find(x=>x.id===button.dataset.spawn);if(!m)return;state.encounter.push({...m,id:uid(),init:0,turn:!state.encounter.length});save();toast(m.name+' savaşa eklendi')});
  document.querySelectorAll('#monsterList [data-clonemonster]').forEach(button=>button.onclick=()=>{let m=allMonsters().find(x=>x.id===button.dataset.clonemonster);if(!m)return;modal(m.custom?'Yaratığı düzenle':'Hazır yaratığı değiştir',field('monsterName','Ad','text',m.custom?m.name:m.name+' — Büyük')+field('monsterHp','HP','number',m.hp)+field('monsterAc','AC','number',m.ac)+field('monsterSpeed','Hız','number',m.speed)+field('monsterNote','Özellik / not','text',m.note)+`<button class="primary" id="saveMonsterVariant" data-id="${m.custom?m.id:''}">Kaydet</button>`)});
  document.querySelectorAll('#monsterList [data-delmonster]').forEach(button=>button.onclick=()=>{state.customMonsters=state.customMonsters.filter(x=>x.id!==button.dataset.delmonster);save();render()});
};

/* Keep background polling cheap and prevent stale campaign caches. */
const v31NotificationBase=sessionLoadNotifications;
sessionLoadNotifications=function(force=false){if(document.hidden&&page!=='notifications')return Promise.resolve();return v31NotificationBase(force)};
const v31MessageBase=sessionLoadMessages;
sessionLoadMessages=function(force=false){if(document.hidden)return Promise.resolve();return v31MessageBase(force)};
const v31WalletBase=exLoadWallets;
exLoadWallets=function(force=false){if(document.hidden)return Promise.resolve();return v31WalletBase(force)};

/* Remove the duplicate player combat menu and apply the approval gate last. */
let duplicateCombat=playerNav.findIndex(x=>x[0]==='encounterview');
if(duplicateCombat>=0)playerNav.splice(duplicateCombat,1);
playerPages.encounter=()=>`${sessionEncounterPlayer()}${card('Parti Durumu',(state.characters||[]).map(c=>`<div class="party-combat"><b>${esc(c.name)}</b>${hpbar(c)}<div>${exEffects(c)}</div></div>`).join('')||'<div class="empty">Parti hazırlanıyor.</div>',12)}`;
for(let key of Object.keys(playerPages)){
  if(key==='dashboard')continue;
  let original=playerPages[key];
  playerPages[key]=()=>sessionPending()?sessionPendingPage():original();
}

if(current){v31AdoptLoadedCampaign();render()}
