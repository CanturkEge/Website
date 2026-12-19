/* Kadim · alternate presentation for the existing role-aware renderers. */
(()=>{
'use strict';
const q=(s,el=document)=>el.querySelector(s),all=(s,el=document)=>Array.from(el.querySelectorAll(s));
const icon=n=>`<svg class="km-icon" viewBox="0 0 24 24" aria-hidden="true">${window.kadimIcons[n]||window.kadimIcons.sparkle}</svg>`;
const die=`<svg class="km-icon km-die" viewBox="0 0 40 44" aria-hidden="true"><path d="M20 1 38 11.5V32L20 43 2 32V11.5Z M20 7 7 30 33 30 20 7ZM20 1V7M2 11.5 20 7 38 11.5 33 30 38 32M33 30 20 43 7 30 2 32M7 30 2 11.5"/><path d="m20 15 1.3 5.2L26 22l-4.7 1.2L20 27l-1.3-3.8L14 22l4.7-1.8z" fill="currentColor" stroke="none"/></svg>`;
const logo=die+'<span>Kadim <b>Masa Defteri</b></span>';
const glyph={dashboard:'circle-user-round',party:'users-round',partyview:'users-round',inventory:'backpack',skills:'sparkles',dice:'dices',map:'map',questboard:'scroll-text',encounter:'swords',notebook:'notebook-pen',pets:'paw-print',npcs:'notebook-tabs',contacts:'notebook-tabs',relationships:'network',guild:'castle',guilddm:'castle',bastion:'tent-tree',treasury:'coins',market:'store',casino:'dice-5',pacts:'flame',chat:'message-circle',notifications:'bell',deities:'sun',divineorder:'landmark',spellbook:'book-open',achievements:'trophy',handouts:'folder',factions:'flag',downtime:'moon',guide:'library-big',patchnotes:'history',karma:'scale',world:'hammer',bestiary:'skull',bosses:'crown',auditlog:'logs',lootgen:'gem'};
const groups=[
 ['quick','Masa','dices',['dashboard','party','inventory','skills','encounter','dice']],
 ['story','Macera','compass',['questboard','map','notebook']],
 ['people','Parti ve çevre','users-round',['partyview','relationships','contacts','npcs','pets','factions','karma']],
 ['world','Dünya ve yaratıklar','mountain',['world','bestiary','bosses','lootgen']],
 ['trade','Lonca ve ticaret','store',['guild','guilddm','treasury','market','casino']],
 ['camp','Kamp hayatı','tent-tree',['bastion','downtime','pacts']],
 ['library','Kütüphane','library-big',['guide','spellbook','deities','divineorder','handouts','achievements']],
 ['table','İletişim ve kayıtlar','message-circle',['chat','notifications','auditlog','patchnotes']]
];
const mark=k=>k==='dashboard'&&current?.role==='dm'?'castle':glyph[k]||'sparkle';
const visible=()=>current?(current.role==='dm'?dmNav:playerNav):[];
const nav=q('#nav'),sidebar=q('#appShell>aside'),top=q('#appShell>main>header'),view=q('#view');
const sidefoot=q('.sidefoot',sidebar),campaign=q('.campaign',sidebar);
const el=(tag,cls,html)=>{const node=document.createElement(tag);node.className=cls;if(html)node.innerHTML=html;return node};
function change(id){const b=all('button[data-page]',nav).find(x=>x.dataset.page===id);if(b)b.click()}
function decorate(node,body,title){node.innerHTML=body;node.title=title;node.setAttribute('aria-label',title)}
function closeMenus(){for(const e of all('.km-pop[open]'))e.open=false}
function closeSide(){document.body.classList.remove('menu');q('#menu').setAttribute('aria-expanded','false')}
const prefs=window.kadimPrefs,{pickPortrait,face}=prefs;
const settings=el('button','km-pref-link',icon('settings')+'<span>Ayarlar</span>');
settings.id='kmSettings';sidefoot.prepend(settings);
let unmount;
function setModern(enabled){
 if(Boolean(unmount)===enabled)return;
 if(enabled){unmount=install();return}
 unmount();unmount=null;
 delete document.body.dataset.kmPage;delete document.body.dataset.kmRole;
}
function install(){
 // Move existing controls back on exit, keeping their listeners and session alive.
 const controller=new AbortController(),{signal}=controller;
 const anchors=all('#menu,#quickRoll,#voiceDock,#roomBadge,#newCampaign,#deleteCampaign,.sidefoot button:not(#kmSettings),.sidefoot input').map(node=>{
  const anchor=document.createComment('control');node.before(anchor);return [anchor,node];
 });
 const buttons=all('#menu,#quickRoll,#closeMenu,#homeLink,#helpBtn').map(n=>[n,n.innerHTML,n.onclick,n.title,n.getAttribute('aria-label')]);
 const oldCaption=q('small',campaign).textContent;
 nav.setAttribute('aria-label','Masa menüsü');nav.setAttribute('data-ui-scroll','');
 decorate(q('#homeLink'),logo,'Kadim Masa Defteri · Macera Salonu');
 decorate(q('#closeMenu'),icon('x'),'Menüyü kapat');q('#closeMenu').onclick=closeSide;
 const shade=el('button','km-shade');shade.ariaLabel='Menüyü kapat';shade.onclick=closeSide;sidebar.after(shade);
 const menu=q('#menu');decorate(menu,icon('menu'),'Menü');menu.setAttribute('aria-controls','nav');
 menu.onclick=()=>{const open=document.body.classList.toggle('menu');menu.setAttribute('aria-expanded',String(open));(open?q('#closeMenu'):menu).focus()};
 top.prepend(menu);
 const lookup=el('button','km-search',icon('search')+'<span>Menüde ara</span><kbd>Ctrl K</kbd>');lookup.ariaLabel='Menüde ara';lookup.onclick=openSearch;
 q('.side-head').after(lookup);
 campaign.querySelector('small').textContent='Kampanya';q('#campaignSelect').ariaLabel='Kampanya değiştir';
 const popup=el('details','km-pop km-settings',`<summary>${icon('user-round')}<span>Hesap ve kampanya</span>${icon('chevron-down')}</summary><div></div>`);
 const options=q('div',popup);
 options.append(q('#roomBadge'),q('#newCampaign'),q('#deleteCampaign'));
 const help=el('button','km-help','Hızlı tur');help.onclick=()=>{closeSide();q('#helpBtn').click()};options.append(help);
 for(const n of all('button:not(#kmSettings),input',sidefoot))options.append(n);
 settings.after(popup);q('#saveState').setAttribute('role','status');
 const head=q('.header-actions');decorate(q('#quickRoll'),die+'<span>d20 at</span>','Hızlı d20 at');decorate(q('#helpBtn'),icon('circle-help'),'Hızlı tur');
 for(const [k,label]of [['notifications','Bildirimler'],['chat','Yazışmalar']]){
  const link=el('button','km-shortcut');decorate(link,icon(glyph[k]),label);link.onclick=()=>change(k);link.dataset.kmLink=k;head.prepend(link)
 }
 if(q('#voiceDock')){
  head.prepend(q('#voiceDock'));const voice=q('#voiceToggle');voice.setAttribute('aria-label','Sesli sohbet');
  voice.prepend(el('i','km-headset',icon('headphones')));
 }
 let clearRoll;
 q('#quickRoll').onclick=()=>{
  const prev=q('.km-result');prev?.remove();clearTimeout(clearRoll);
  const status=el('output','km-result',die+'<span id="rollout"></span>');status.setAttribute('aria-live','polite');
  top.prepend(status);
  roll(20);
  const value=q('#rollout',status);
  value.removeAttribute('id');
  if(q('small',value))q('small',value).textContent='d20';
  clearRoll=setTimeout(()=>status.remove(),4200);
 };
 head.append(q('#quickRoll'));
 const form=q('#landing .authbox');form.before(el('div','km-mark',logo));form.before(el('h2','km-welcome','Masana dön'));
 const mobileFind=el('button','km-find',icon('search'));mobileFind.ariaLabel='Menüde ara';mobileFind.onclick=openSearch;head.prepend(mobileFind);
 nav.addEventListener('click',e=>{if(e.target.closest('[data-page]')){closeMenus();closeSide()}},{signal});
 document.addEventListener('click',e=>{if(!e.target.closest('.km-pop summary'))closeMenus()},{signal});
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){closeMenus();if(!q('dialog[open]'))closeSide()}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&current&&!q('dialog[open]')){e.preventDefault();openSearch()}
 },{signal});
 q('#tabRegister').addEventListener('click',()=>q('.km-welcome').textContent='Hesap oluştur',{signal});
 q('#tabLogin').addEventListener('click',()=>q('.km-welcome').textContent='Masana dön',{signal});
 return ()=>{
  controller.abort();clearTimeout(clearRoll);closeSide();
  for(const [anchor,node] of anchors)anchor.replaceWith(node);
  for(const [n,html,click,title,label] of buttons){
   n.innerHTML=html;n.onclick=click;n.title=title;
   if(label)n.setAttribute('aria-label',label);else n.removeAttribute('aria-label');
  }
  menu.removeAttribute('aria-expanded');menu.removeAttribute('aria-controls');
  q('small',campaign).textContent=oldCaption;
  for(const n of [shade,lookup,popup,mobileFind,...all('.km-headset,.km-shortcut,.km-mark,.km-welcome,.km-result')])n.remove();
 };
}

const simplify=s=>s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{Diacritic}/gu,'').replaceAll('ı','i');
const aliases={dashboard:'özet can zırh hp',skills:'beceriler skill hazırlık büyü',treasury:'altın para kese kasa',dice:'d20',notebook:'notlar macera günlüğü',spellbook:'spell büyüler',bestiary:'canavar',bastion:'üs bina fraksiyonlar tuzaklar',questboard:'görevler',pacts:'pact',downtime:'kamp dinlen'};
function openSearch(){
 if(!current)return;
 const dialog=el('dialog','km-palette',`<div>${icon('search')}<input type="search" autocomplete="off" placeholder="Hangi menüyü arıyorsun?" aria-label="Menü adı"><button aria-label="Kapat">${icon('x')}</button></div><section></section>`);
 document.body.append(dialog);dialog.setAttribute('aria-label','Menü ara');const input=q('input',dialog),list=q('section',dialog);
 const filter=()=>{const word=simplify(input.value.trim());list.replaceChildren();
  for(const [,group,,keys]of groups){
   for(const k of keys){const label=visible().find(a=>a[0]===k)?.[2];if(!label||!simplify([label,group,aliases[k]||'',k].join(' ')).includes(word))continue;
    const opt=el('button','km-match',icon(mark(k))+esc(label)+'<small>'+group+'</small>');opt.onclick=()=>{dialog.close();change(k)};list.append(opt);
   }
  }
  if(!list.children.length)list.innerHTML='<p>Bu isimde bir menü bulunamadı.</p>';
 };
 q('button',dialog).onclick=()=>dialog.close();
 dialog.onclose=()=>dialog.remove();input.oninput=filter;
 dialog.onkeydown=e=>{const a=all('button',list),idx=a.indexOf(document.activeElement);
  if(e.target===input&&e.key==='Enter'){e.preventDefault();a[0]?.click()}
  if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();(e.key==='ArrowDown'?a[idx+1]||a[0]:idx<1?input:a[idx-1])?.focus()}
 };filter();dialog.showModal();input.focus();
}
function organize(){
 const buttons=new Map(all('button[data-page]',nav).map(b=>[b.dataset.page,b]));
 if(!buttons.size)return;
 const tree=document.createDocumentFragment();
 for(const [id,group,g,keys] of groups){
  const subset=keys.filter(k=>buttons.has(k));if(!subset.length)continue;
  const flat=id==='quick'||id==='story',box=el(flat?'section':'details','km-group',flat?`<h2>${group}</h2>`:`<summary>${icon(g)}<span>${group}</span>${icon('chevron-down')}</summary>`);
  const storage='kadim:menu:'+current.role+':'+id;
  if(!flat){
   try{box.open=subset.includes(page)||sessionStorage.getItem(storage)==='1'}catch{box.open=subset.includes(page)}
   box.ontoggle=()=>{if(box.isConnected)try{sessionStorage.setItem(storage,box.open?'1':'0')}catch{}};
  }
  for(const k of subset){
   const b=buttons.get(k);buttons.delete(k);const title=visible().find(n=>n[0]===k)?.[2]||b.textContent;
   b.className='km-link';if(k===page)b.setAttribute('aria-current','page');
   b.innerHTML=icon(mark(k))+'<span>'+esc(title)+'</span>';box.append(b);
  }
  tree.append(box);
 }
 nav.replaceChildren(tree,...buttons.values());
 if(typeof sessionUpdateNoticeBadge==='function')sessionUpdateNoticeBadge();
 q('#roleLabel').textContent=(coDmMode?'İkinci DM · ':current.role==='dm'?'DM · ':'')+current.name+'  /  Oturum '+(state.session||1);
 for(const b of all('[data-km-link]'))b.classList.toggle('km-active',b.dataset.kmLink===page);
 q('.km-settings summary span').textContent=auth?.name||'Hesap ve kampanya';
 q('.km-settings summary').title='Hesap, kampanya ve yedekler';
 for(const opt of q('#campaignSelect').options)opt.textContent=campaigns.find(c=>c.id===opt.value)?.name||opt.textContent;
}
function jump(id,label,ico=''){return `<button class="km-jump" data-km-go="${id}">${ico?icon(ico):''}${esc(label)}</button>`}
view.addEventListener('click',e=>{const b=e.target.closest('[data-km-go]');if(b)change(b.dataset.kmGo)});
function line(title,id,label,ico=''){return `<div class="km-line"><h2>${ico?icon(ico):''}${title}</h2>${id?jump(id,label):''}</div>`}
function fold(node,title,ico='book-open',opened=false){
 if(!node)return;
 const d=el('details','km-fold',`<summary>${icon(ico)}<span>${esc(title)}</span>${icon('chevron-down')}</summary>`);
 d.dataset.uiKey='fold-'+page+'-'+title;d.open=opened;node.before(d);d.append(node);return d;
}

function partyList(roster){
 return roster.map(c=>{
  const hp=Math.max(0,+c.hp||0),max=Math.max(1,+c.maxHp||1);
  return `<article class="km-member">${face(c)}<div><strong>${esc(c.name)}</strong><small>${esc(c.className)} · Sv. ${esc(c.level)}</small></div><div class="km-health"><span>${hp} / ${max} HP</span><i><u style="width:${Math.min(100,hp*100/max)}%"></u></i></div></article>`
 }).join('')||'<p>Henüz karakter yok.</p>';
}
function playerPage(sheet,c){
 const banner=el('section','km-hero');
 const xp=q('.v78-xp-panel',sheet),hp=q('.v46-hero-hp',sheet);
 const progress=q('.v78-xp-track',sheet),xpNext=q('.v78-xp-facts span:nth-child(2) b',sheet)?.textContent?.split('·').at(-1).trim();
 banner.innerHTML=`<button class="km-portrait" aria-label="Portre seç" title="Portre seç">${face(c,true)}</button><div class="km-name"><div class="km-caption">${icon('sparkle')} Seviye ${esc(c.level)} · ${esc(c.className)}</div><h2>${esc(c.name)}</h2><p>${[c.subspecies||c.species,c.subclass,c.background].filter(Boolean).map(esc).join(' <span>·</span> ')}</p></div>`;
 const portraitButton=q('.km-portrait',banner);portraitButton.onclick=()=>pickPortrait(c);
 if(progress){
  const xpRow=el('div','km-xp',`<span>${Number(c.xp||0).toLocaleString('tr-TR')}${xpNext&&xpNext.includes('XP')?' / '+esc(xpNext):' XP'}</span>`);
  xpRow.prepend(progress);xpRow.title=xp.textContent; q('.km-name',banner).append(xpRow);xp.remove();
 }
 q('.v46-character-hero',sheet).replaceWith(banner);
 const vital=q('.v46-vitals',sheet),icons=['shield','footprints','zap','circle-check','eye','wand-sparkles'];
 all('article',vital).forEach((row,i)=>{
  const label=q('small',row);row.title=row.innerText||row.textContent;
  label.textContent=['Zırh','Hız','İnisiyatif','Yetkinlik','Pasif algı','Büyü'][i]||label.textContent;
  label.insertAdjacentHTML('afterbegin',icon(icons[i]));if(i===1)q('b',row).append(' ft');
 });
 const health=el('div','km-hp',`<small>${icon('heart')} Can</small>`);health.append(hp);vital.prepend(health);
 const stats=q('.v46-stat-card',sheet),tags=['Güç','Çeviklik','Dayanıklılık','Zekâ','Bilgelik','Karizma'],symbols=['dumbbell','wind','heart-pulse','brain','eye','drama'];
 const values=all('.v46-stat-grid article',sheet).map((entry,i)=>{
  const stat=q('small',entry).textContent;
  const mod=q('span',entry).textContent.split(' ')[0],save=q('em',entry).textContent.split(' ')[0];
  return `<tr><th scope="row">${icon(symbols[i])}${tags[i]} <small>${esc(stat)}</small></th><td>${esc(q('b',entry).textContent)}</td><td class="km-mod">${esc(mod)}</td><td class="${entry.classList.contains('proficient')?'km-pro':''}">${esc(save)}</td></tr>`
 }).join('');
 stats.innerHTML=line('Özellikler','skills','Beceriler')+`<table><thead><tr><th>Özellik</th><th>Puan</th><th>Bonus</th><th>Kurtarma</th></tr></thead><tbody>${values}</tbody></table><p class="km-legend">Altın işaretli kurtarmalara yetkinlik bonusu dahildir.</p>`;
 const grid=q('.v46-character-grid',sheet),right=el('div','km-right'),left=el('div','km-left');
 grid.prepend(left,right);left.append(stats);const equipped=q('.v46-equipment',sheet),ident=q('.v46-identity',sheet),effects=q('.v46-effects',sheet);
 const slots=window.v74Rules.slots(c);
 if(slots.some(Boolean)){
  const spells=el('section','km-slots',line('Büyü yuvaları','skills','Büyüleri yönet')+
   slots.map((n,i)=>{if(!n)return '';const avail=Math.max(0,n-(+c.spellSlotsUsed?.[i+1]||0));
    return `<div><span>${i+1}. seviye</span><span class="km-orbs" aria-hidden="true">${Array.from({length:n},(_,j)=>j<avail?'<i></i>':'<i class="out"></i>').join('')}</span><b>${avail} / ${n}</b></div>`}).join(''));
  right.append(spells);
 }
 const worn=(c.inventory||[]).filter(i=>i.equipped),gear=el('section','km-equip',line('Kuşanılanlar','inventory','Envanter')+worn.slice(0,4).map(i=>`<div>${icon('gem')}${esc(i.name)}</div>`).join('')+(worn.length?'':'<p>Kuşanılmış eşya yok.</p>'));
 right.append(gear);
 if(effects){if(c.effects?.length)right.prepend(effects);else right.append(effects)}
 if(ident){left.append(ident);fold(ident,'Kimlik ve yetkinlikler','user-round')}
 if(equipped){sheet.append(equipped);fold(equipped,'Tüm ekipman yuvaları','backpack')}
}

function dmPage(){
 const grid=q(':scope > .grid',view),clock=q('.session-control',view);if(!grid||!clock||!q('#notes',grid))return;
 const [session,people,fight,notes,quests]=grid.children;if(!quests)return;
 const roster=(state.characters||[]).filter(c=>c.approvalStatus!=='pending');
 const banner=el('section','km-hero km-dm',`<div class="km-name"><div class="km-caption">${icon('castle')} Oyun yöneticisi</div><h2>${esc(current.name)}</h2><p>${icon('calendar')} ${esc(q('h2',clock)?.textContent||'')} <span>·</span> Oturum ${esc(state.session||1)}</p></div>`);
 grid.classList.add('km-dm-body');clock.before(banner);
 const actions=el('div','km-tools');for(const b of all('[data-session]',session)){b.ariaLabel=b.dataset.session==='1'?'Oturumu artır':'Oturumu azalt';actions.append(b)}
 actions.prepend(el('span','', 'Oturum '+esc(state.session||1)));
 actions.append(q('#sessionLongRest'),q('button',fight));banner.after(actions);actions.after(clock);
 fold(clock,'Kampanya tarihini ayarla','calendar');
 const party=el('section','km-roster',line('Parti · '+roster.length,'party','Karakterler')+partyList(roster));
 const sub=el('div','km-dm-side');sub.append(notes,quests);
 const summary=el('div','km-dm-meta',`${icon('users')}${people.querySelector('p')?.textContent||''} <span>${icon('swords')} ${state.encounterActive?'Savaşta · '+(state.encounter||[]).length:'Savaş yok'}</span>`);
 party.append(summary);grid.replaceChildren(party,sub);q('#notes').placeholder='Yalnızca DM için not ekle…';q('#quest').placeholder='Görev adı';
}
function customize(){
 const pageFold=(sel,label,i,open=false)=>fold(q(sel,view),label,i,open);
 if(page==='dashboard'){
  if(current.role==='dm')dmPage();
  else{const sheet=q('.v46-character-page',view),hero=myChar();if(sheet&&hero&&q('.v46-stat-grid',sheet))playerPage(sheet,hero)}
 }else if(page==='partyview'){
  all('.chargrid .sheet',view).forEach((row,i)=>{const c=state.characters[i];if(c)row.insertAdjacentHTML('afterbegin',face(c))});
 }else if(page==='skills'){
  const profile=q('.v30-profile',view),focus=q('.v66-focus-panel',view);
  if(profile&&focus)profile.after(focus);
  const title=q('.v30-profile h3',view);if(title)title.textContent='Beceriler ve yetkinlikler';
  const oldHead=q('.v53-choice-title h2',view);if(oldHead)oldHead.textContent='Karakter seçimleri';
  for(const node of all('.pr-locked-choice',view))node.title=q('small',node)?.textContent||'';
  const wizard=q('.v81-book',view);
  if(wizard&&profile){
   const shortcut=el('button','km-jump','Büyü hazırlığı');
   shortcut.onclick=()=>{wizard.scrollIntoView({block:'start'});wizard.tabIndex=-1;wizard.focus({preventScroll:true})};
   q('.between',profile)?.prepend(shortcut);if(title)title.parentElement.after(shortcut)
  }
  pageFold('.v66-focus-panel','Odak ve materyaller','gem');
  pageFold('.v25-combat-card','Saldırı ve savunma değerleri','swords');
 }else if(page==='party')pageFold('.v78-party-award','Partiye deneyim puanı dağıt','sparkles');
 else if(page==='spellbook'){
  const basics=q('.v47-basics',view),rules=pageFold('.v47-rule-grid','Büyü kuralları ve kısaltmalar','book-open');
  if(basics&&rules&&!rules.contains(basics))rules.append(basics);
  const total=q('.v47-hero-count span',view);if(total)total.textContent='büyü';
 }
 else if(page==='deities'){pageFold('.v49-rule-grid','İnanç kuralları','sun');pageFold('.v49-domain-guide','İlahi alan rehberi','sparkles')}
 else if(page==='divineorder')pageFold('.v51-layer-grid','Katmanlar','landmark');
 else if(page==='market'){
  const market=q('.v35-market-sidebar',view);
  if(current.role==='dm'&&market){
   const open=Object.values(state.shopSettings.shops).filter(shop=>shop.enabled).length;
   const admin=fold(market,'Dükkân yönetimi','settings');
   const status=el('small','km-store-status',open+' açık · Alışveriş '+(state.shopSettings.buyingEnabled?'açık':'kapalı'));
   q('summary span',admin).after(status);
  }
  const cart=q('.v66-cart',view);if(cart)fold(cart,'Pazarlık sepeti · '+(q('.v66-cart-count',cart)?.textContent||'0'),'store',!!q('.v66-cart-lines > :not(.empty)',cart));
  pageFold('.v66-orders','Sipariş ve teklifler','scroll-text',!!q('.v66-order-list article',view));
 }else if(page==='guide'){
  pageFold('.v59-slot-guide','Ekipman yuvaları rehberi','shield');pageFold(':scope > .v74-card','Savaş ve masa rehberi','book-open');
 }else if(page==='questboard')pageFold('.v50-privacy-note','Görev gizliliği','eye');
 else if(page==='lootgen')pageFold('.v48-loot-overview','Ganimet kuralları','gem');
 else if(page==='world')all('.tree-list',view).forEach(tree=>{const title=q('h3',tree.parentElement)?.textContent;if(title)fold(tree,title+' listesi','network',false)});
 else if(page==='treasury')pageFold('.money-discard','Para sil','triangle-alert');
 else if(page==='inventory')pageFold('.v46-equipment','Ekipman yuvaları','shield');
}
let last='';
function arrange(){
 if(!current)return false;
 if(!unmount){if(page==='dashboard'&&current.role==='player')prefs.legacyPortrait();return false}
 document.body.dataset.kmPage=page;document.body.dataset.kmRole=current.role;
 organize();
 try{customize()}catch(e){console.error('Görünüm:',page,e)}
 const scope=current.id+':'+page;
 if(scope!==last){
  last=scope;requestAnimationFrame(()=>{window.scrollTo(0,0);const a=q('[aria-current]',nav);if(a){const r=a.getBoundingClientRect(),n=nav.getBoundingClientRect();if(r.top<n.top||r.bottom>n.bottom)nav.scrollTop+=r.top-n.top-40}});
 }
 return true;
}
prefs.attach(settings,setModern);
const lobby=showLobby;
showLobby=function(){prefs.sync();return lobby.apply(this,arguments)};
window.kadimLayout={arrange,sync:prefs.sync};
if(current)render();
})();

