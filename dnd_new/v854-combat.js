/* 85.4 · Player controls and DM adjudication. Conditions and resource accounting run on the server. */
(()=>{
 'use strict';
 const A=window.v74,R=window.v74Rules,{h,field,select,btn,get,dm,modalForm}=A;
 const spell=id=>window.V47_SPELLS.find(r=>r.id===id);
 const hero=id=>(state.characters||[]).find(c=>c.id===id);
 const target=ref=>ref.startsWith('c:')?hero(ref.slice(2)):(state.encounter||[]).find(f=>f.id===ref.slice(2));
 const options=window.V47_SPELLS.filter(s=>s.level===0&&s.classes.includes('Wizard')).map(s=>[s.id,s.name]);
 const dice=(count,sides)=>Array.from({length:count},()=>1+Math.floor(Math.random()*sides)).reduce((a,b)=>a+b,0);
 const signed=v=>v<0?String(v):'+'+v;
 const types={plain:'Türsüz',Acid:'Asit',Bludgeoning:'Ezici',Cold:'Soğuk',Fire:'Ateş',Force:'Kuvvet',Lightning:'Yıldırım',Necrotic:'Nekrotik',Piercing:'Delici',Poison:'Zehir',Psychic:'Psişik',Radiant:'Işınım',Slashing:'Kesici',Thunder:'Gök gürültüsü'};
 function defence(c,type){
  if(type==='plain')return 'normal';
  const race=window.v53SpeciesDetails?.(c)||{},items=(c.inventory||[]).filter(x=>x.equipped);
  const has=(...fields)=>[c,race,...items].some(x=>fields.some(k=>[x[k]].flat().some(t=>[type,types[type]].some(a=>a&&String(t).toLowerCase()===a.toLowerCase()))));
  if(has('immune','immunity','immunities','damageImmunities'))return 'immune';
  const r=has('resist','resistance','resistances','damageResistances'),v=has('weak','vulnerable','vulnerability','vulnerabilities','damageVulnerabilities');
  return r&&v?'both':r?'resist':v?'weak':'normal';
 }
 function adjusted(c,amount,type='plain',mode='auto',save='fail'){
  if(save==='none')return 0;
  if(amount>=0)return amount;
  let n=-amount;
  if(save==='half')n=Math.floor(n/2);
  const k=mode==='auto'?defence(c,type):mode;
  if(k==='immune')return 0;
  if(['resist','both'].includes(k))n=Math.floor(n/2);
  if(['weak','both'].includes(k))n*=2;
  return -n;
 }
 function change(c,delta){
  const absorb=Math.min(Math.max(0,+c.tempHp||0),Math.max(0,-delta));
  if(absorb)c.tempHp-=absorb;
  c.hp=Math.max(0,Math.min(+c.maxHp||99999,(+c.hp||0)+delta+absorb));
 }
 const defenses=[['auto','Karakterden hesapla'],['normal','Normal'],['resist','Direnç · ½'],['immune','Bağışık · 0'],['weak','Zayıflık · ×2']];
 const damageFields=(type='plain')=>`<div class="v74-two">${select('damageType','Hasar türü',Object.entries(types),type)}${select('defence','Savunma',defenses,'auto')}</div>`;
 function preview(c,f,n){
  const type=get('damageType',f),mode=get('defence',f),save=get('saveResult',f);
  const delta=adjusted(c,n,type,mode,save),after={...c};change(after,delta);
  const out=f.querySelector('[data-hp-preview]');
  if(out)out.textContent=`${n<0?(defenses.find(x=>x[0]===(mode==='auto'?defence(c,type):mode))?.[1]||'Direnç + zayıflık')+' · ':''}${signed(delta)} → ${after.hp} can · ${after.tempHp||0} geçici can`;
  return delta;
 }
 window.v854Hp={defence,adjusted,change,damageFields,preview};
 const currentChoice=c=>(A.data.turns||{})[c.id]||{};
 function ancestry(c){
  const rows=[],r=c.resources||{};
  if(c.species==='Elf'&&c.subspecies==='High Elf'){
   const pick=spell(c.ancestryCantrip);
   if(!pick||dm())rows.push(btn('ancestry_open',pick?'Tür cantrip’ini değiştir':'Ücretsiz Wizard cantrip’i seç',c.id));
   if(pick)rows.push(`<small>${h(pick.name)} · INT · saldırı ${signed(prMod(prStats(c).INT)+prProf(c.level))} / DC ${8+prMod(prStats(c).INT)+prProf(c.level)}</small>`);
  }
  if(c.species==='Dragonborn'){
   const n=2+[6,11,16].filter(l=>c.level>=l).length;
   rows.push(btn('breath',r.v854_breath?'Nefes · dinlenme gerekli':`Nefes · ${n}d6 · DC ${8+prMod(prStats(c).CON)+prProf(c.level)}`,c.id,'ghost',!!r.v854_breath));
  }
  if(c.species==='Half-Orc')rows.push(dm()&&+c.hp===0&&!r.v854_endurance?btn('endurance','Relentless Endurance · 1 cana dön',c.id):`<small>Relentless Endurance · ${r.v854_endurance?'kullanıldı':'0 canda DM onayı ile 1 cana dön'}</small>`);
  if(c.species==='Halfling')rows.push('<small>Lucky · Desteklenen d20 atışında doğal 1 bir kez yenilenir.</small>');
  if(c.species==='Gnome')rows.push('<small>Gnome Cunning · Büyüye karşı INT, WIS ve CHA kurtarmasına avantaj.</small>');
  if(c.species==='Elf')rows.push('<small>Fey Ancestry · Büyülenmeye karşı avantaj, büyülü uykuya bağışıklık.</small>');
  if(c.species==='Elf'&&c.subspecies==='Drow'||c.species==='Tiefling'&&c.subspecies==='Infernal'){
   const drow=c.species==='Elf';
   for(const [lvl,id,key] of [[1,drow?'dancing-lights':'thaumaturgy',''],[3,drow?'faerie-fire':'hellish-rebuke','v854_spell1'],[5,'darkness','v854_spell2']]){
    if(c.level>=lvl)rows.push(btn('innate',spell(id).name+(key?(r[key]?' · tükendi':' · 1/1'):' · tür'),id,'ghost',!!r[key]));
   }
  }
  return rows.length?`<div class="v74-actions"><b>${h(c.subspecies||c.species)}</b>${rows.join('')}</div>`:'';
 }
 A.clicks.ancestry_open=b=>modalForm('High Elf · tür büyüsü',select('ancestry','INT ile kullanılır. Sınıf kotasından düşmez.',options,hero(b.dataset.id)?.ancestryCantrip),'ancestry',b.dataset.id);
 A.clicks.ancestry=(b,f)=>A.act('ancestry',{characterId:b.dataset.id,spellId:get('ancestry',f)},f);
 A.clicks.breath=async b=>{
  const c=hero(b.dataset.id),n=2+[6,11,16].filter(l=>c.level>=l).length;
  if(confirm('Nefesini kullan ve aksiyon harca?')&&await A.act('trait',{characterId:c.id,trait:'breath'})){
   const value=dice(n,6),kind=String(c.subspecies||'').split('/').pop().trim();
   modal('Nefes · DM sonucu uygular',`<p>${n}d6 → <b>${value} ${h(types[kind]||kind)}</b> · başarılı kurtarma ${Math.floor(value/2)}</p><p>${['Poison','Cold'].includes(kind)?'CON':'DEX'} DC ${8+prMod(prStats(c).CON)+prProf(c.level)}</p>`);
  }
 };
 A.clicks.endurance=b=>confirm('Anında ölüm yok ve 1 cana dönülsün mü?')&&A.act('trait',{characterId:b.dataset.id,trait:'endurance'});
 A.clicks.use_turn=b=>A.act('turn_use',{characterId:A.character().id,kind:b.dataset.id});
 A.clicks.exception=b=>confirm('Bir sonraki aksiyon veya büyü için kural istisnası verilsin mi? Savaşta tur değişince kapanır.')&&A.act('permit',{characterId:b.dataset.id,kind:'turn'});
 A.clicks.edit_spells=b=>confirm('Bir defalık büyü değişimine izin verilsin mi?')&&A.act('permit',{characterId:b.dataset.id,kind:'choices'});
 function turn(c){
  const t=currentChoice(c),own=state.encounter?.some(x=>x.characterId===c.id&&x.turn);
  const acts=state.encounterActive?[['action','Aksiyon',1+(t.surge||0)],['bonus','Bonus',1],['reaction','Tepki',1]].map(([k,label,max])=>{
   const left=Math.max(0,max-(t[k]||0));return btn('use_turn',label+' '+left+'/'+max+' · harca',k,'ghost',!t.override&&(!left||(!own&&k!=='reaction')));
  }).join(''):'';
  return `<div class="v74-actions">${acts}${t.override?'<strong>Tek kullanımlık DM istisnası açık</strong>':dm()?btn('exception','DM · tek istisna',c.id):''}${dm()&&c.className!=='Wizard'&&R.casting(c)?btn('edit_spells',c.resources?.v854_edit?'Düzenleme açık':'Büyü değişimine izin ver',c.id,'ghost',!!c.resources?.v854_edit):''}</div>${acts?'<small>Büyüler kendi haklarını harcar. Diğer eylemler için yukarıdaki düğmeleri kullan.</small>':''}${ancestry(c)}`;
 }
 const price={revivify:300,'raise-dead':500,resurrection:1000};
 function castFields(c,s,innate=false){
  const gp=price[s.id],b=state.battleMap||{},needsCenter=state.encounterActive&&s.area?.type==='sphere'&&/^\d+ (feet|ft)/i.test(s.range);
  let out=`<p class="v74-note">${s.save?h(s.save)+' kurtarma · ':''}${s.area?h(s.area.type)+' '+h(s.area.size)+' ft · ':''}Hedefli kullanım DM sonuç listesine gider. Hasar ve şifayı DM onaylar.</p>`;
  if(needsCenter)out+=`<small>Alan merkezi · sol üst kare (1,1). Boşsa ilk hedef merkez alınır.</small><div class="v74-two">${field('centerX','Sütun','','number',`min="1" max="${+b.cols||40}"`)}${field('centerY','Satır','','number',`min="1" max="${+b.rows||30}"`)}</div>`;
  if(gp)out+=select('materialId',gp+' GP elmas · bir adet tüketilir',[['','Elmas seç'],...(c.inventory||[]).filter(i=>!i.equipped&&(i.sourceItemId||i.id)==='ex-v66-diamond-'+gp).map(i=>[i.id,i.name+' × '+(i.qty||1)])]);
  if(currentChoice(c).override)out+=A.check('manual','DM izniyle hedef ve malzemeyi elle çöz (otomatik tüketim yok)');
  if(innate)out+='<input type="hidden" name="innate" value="1">';
  return out;
 }
 function castPayload(f){
  const payload={materialId:get('materialId',f),manual:!!A.q('manual',f)?.checked,innate:!!get('innate',f)};
  if(get('centerX',f)&&get('centerY',f)){payload.centerX=+get('centerX',f)-1;payload.centerY=+get('centerY',f)-1;}
  return payload;
 }
 A.clicks.innate=b=>A.clicks.spell_open(b,true);
 A.combat854={turn,castFields,castPayload};

 const setup={
  fireball:[8,6,'Fire',3],'burning-hands':[3,6,'Fire',1],shatter:[3,8,'Thunder',2],
  'fire-bolt':[1,10,'Fire',0],'guiding-bolt':[4,6,'Radiant',1],
  'ray-of-frost':[1,8,'Cold',0],'sacred-flame':[1,8,'Radiant',0],
  'cure-wounds':[1,8,'heal',1],'healing-word':[1,4,'heal',1],
  'mass-healing-word':[1,4,'heal',3],'mass-cure-wounds':[3,8,'heal',5],
  'mind-sliver':[1,6,'Psychic',0],'thorn-whip':[1,6,'Piercing',0],
  'hellish-rebuke':[2,10,'Fire',1],'lightning-bolt':[8,6,'Lightning',3],
  'inflict-wounds':[3,10,'Necrotic',1],'cone-of-cold':[8,8,'Cold',5]
 };
 const pending=()=>dm()?(A.data.log||[]).filter(x=>x.spellId&&hero(x.caster)&&x.selected?.some(id=>target(id)&&!x.done?.includes(id))):[];
 const old=A.renderers.desk;
 A.renderers.desk=()=>{
  const rows=pending();
  return old()+(rows.length?`<details open data-ui-key="dm-results"><summary>DM · sonuç bekleyen büyüler (${rows.length})</summary>${rows.map(x=>`<div class="v74-actions">${btn('open_result',x.text,x.id)}</div>`).join('')}</details>`:'');
 };
 function resolvePanel(entry,ref){
  const s=spell(entry.spellId),c=hero(entry.caster),who=target(ref);
  if(!s||!c||!who)return;
  const cfg=setup[s.id],ability=entry.innate?'CHA':c.ancestryCantrip===s.id?'INT':R.casting(c)?.ability||'INT';
  const mod=prMod(prStats(c)[ability]),bonus=prProf(c.level)+mod+(entry.innate||c.ancestryCantrip===s.id?0:window.v63SpellBonus?.(c)||0);
  const check=s.save?`${h(s.save)} kurtarma · DC ${8+bonus}`:s.attackType?`Saldırı ${signed(bonus)} · hedef AC ${h(who.ac)}`:'';
  const heal=cfg?.[2]==='heal';
  const slots=entry.slot||0,scale=cfg?(cfg[3]===0?[5,11,17].filter(l=>c.level>=l).length:Math.max(0,slots-cfg[3])):0;
  const count=cfg?cfg[0]+scale:0,extra=heal?mod+(c.className==='Cleric'&&c.subclass==='Life'?2+slots:0):0;
  const choices=entry.selected.filter(k=>target(k)&&!entry.done?.includes(k)).map(k=>[k,target(k).name]);
  const body=select('recipient','Hedef',choices,ref)+`<p>${h(s.name)} · ${check}</p><p class="v74-prose">${h(s.description)}</p>`+
   (s.save||s.attackType?btn('resolve_roll',s.save?'Kurtarma zarı at':'İsabet zarı at',entry.id):'')+
   '<p data-result-roll></p>'+select('saveResult','DM kararı',[['fail','Tam etki'],['half','Yarım hasar'],['none','Iska / etki yok']],'fail')+
   (cfg?btn('resolve_value',`${count}d${cfg[1]}${extra?signed(extra):''} ${heal?'şifa':'hasar'} at`,entry.id):'')+
   field('delta','Can değişimi (− hasar, + iyileştirme, 0 yalnız kayıt)','','number','min="-100000" max="100000" required')+
   damageFields(cfg&&!heal?cfg[2]:'plain')+'<p data-hp-preview aria-live="polite"></p>';
  modalForm('DM · '+s.name,body,'resolve',entry.id);
  const f=document.querySelector('[data-v74-form="resolve"]');
  const view=()=>preview(who,f,+get('delta',f));
  f.querySelector('[name="recipient"]').onchange=e=>resolvePanel(entry,e.target.value);
  f.oninput=view;
  f.dataset.hp=who.hp;f.dataset.temp=who.tempHp||0;
  let crit=false;
  f.querySelector('[data-v74="resolve_value"]')?.addEventListener('click',()=>{
    A.q('delta',f).value=heal?Math.max(0,dice(count,cfg[1])+extra):-dice(count*(crit?2:1),cfg[1]);view();
  });
  f.querySelector('[data-v74="resolve_roll"]')?.addEventListener('click',()=>{
   const sv=s.save,first=dice(1,20),roll=sv&&who.species==='Gnome'&&['WIS','INT','CHA'].includes(sv)?Math.max(first,dice(1,20)):first;
   const n=roll===1&&(sv?who:c).species==='Halfling'?dice(1,20):roll;
   const saveKey=sv&&Object.keys(V25_SKILLS).find(k=>k.includes(sv)&&k.includes('Saving Throw'));
   const adjustment=sv?(who.className&&saveKey?v25SkillBonus(who,saveKey):Number(who.saves?.[sv]??prMod(who.stats?.[sv]??10))||0):bonus;
   const passed=sv?n+adjustment>=8+bonus:n===20||(n!==1&&n+adjustment>=+who.ac);
   crit=!sv&&n===20;
   f.querySelector('[data-result-roll]').textContent=`${n} ${signed(adjustment)} = ${n+adjustment} · ${crit?'Kritik · çift zar':passed?'Başarılı':'Başarısız'}${sv&&!who.className?' · Yaratık bonusunu kontrol et.':''}`;
   A.q('saveResult',f).value=sv?(passed?(['fireball','shatter','burning-hands','lightning-bolt','cone-of-cold','hellish-rebuke'].includes(s.id)?'half':'none'):'fail'):(passed?'fail':'none');
   A.q('delta',f).value=get('saveResult',f)==='none'?0:'';
   view();
  });view();
 }
 A.clicks.open_result=b=>{const entry=pending().find(x=>x.id===b.dataset.id);if(entry)resolvePanel(entry,entry.selected.find(id=>target(id)&&!entry.done?.includes(id)));};
 A.clicks.resolve=(b,f)=>{
  const ref=get('recipient',f),who=target(ref);
  if(!who||get('delta',f)==='')return f.querySelector('[data-v74-form-error]').textContent='Hedef ve sonuç gerekli.';
  return A.act('resolve',{target:ref,logId:b.dataset.id,hp:+f.dataset.hp,tempHp:+f.dataset.temp,delta:preview(who,f,+get('delta',f))},f);
 };
})();
