/* Personal display preferences never enter the campaign save. */
(()=>{
'use strict';
const root=document.documentElement;
const defaults={classic:false,large:false,contrast:false,reduce:false};
const storage=()=> 'kadim:appearance:'+(auth?.id||'guest');
let account,prefs,applyStyle,settingsButton;
const q=(s,e=document)=>e.querySelector(s);
const ui=(tag,cls,html='')=>{const n=document.createElement(tag);n.className=cls;n.innerHTML=html;return n};
function apply(){
 root.classList.toggle('kadim',!prefs.classic);
 root.classList.toggle('km-large',prefs.large);
 root.classList.toggle('km-contrast',prefs.contrast);
 root.classList.toggle('km-reduce',prefs.reduce);
 applyStyle(!prefs.classic);
}
function sync(){
 if(storage()===account)return;
 account=storage();prefs={...defaults};
 try{
  const saved=JSON.parse(localStorage.getItem(account));
  for(const name of Object.keys(defaults))prefs[name]=saved?.[name]===true;
 }catch{}
 if(window.kadimPreviewClassic)prefs.classic=true;
 apply();
}
function attach(button,callback){
 settingsButton=button;applyStyle=callback;
 button.onclick=openSettings;
 sync();
}
const closeIcon='<svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20"><path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
function panel(title,cls,html){
 const box=ui('dialog','km-preferences '+cls,`<div class="kp-title"><h2>${title}</h2><button class="kp-close" aria-label="Kapat">${closeIcon}</button></div>${html}`);
 box.setAttribute('aria-label',title);
 document.body.append(box);q('.kp-close',box).onclick=()=>box.close();
 box.onclose=()=>box.remove();
 return box;
}
const character=()=>current?.role==='player'?myChar():null;
function openSettings(){
 sync();
 document.body.classList.remove('menu');
 const hero=character(),id=account;
 const options=[['large','Büyük yazı','Metinleri ve kontrolleri büyüt.'],['contrast','Yüksek kontrast','Yazıları ve ayırıcı çizgileri belirginleştir.'],['reduce','Hareketi azalt','Menü geçişlerini ve animasyonları azalt.']];
 const box=panel('Ayarlar','kp-display',`
  <h3>Görünüm</h3>
  <div class="kp-themes">
    <button data-look="new"><span class="kp-sample"><i></i><i></i><i></i></span>Yeni görünüm</button>
    <button data-look="classic"><span class="kp-sample"><i></i><i></i><i></i></span>Eski görünüm</button>
  </div>
  <div class="kp-settings">${options.map(([key,title,help])=>`<button role="switch" data-option="${key}"><span>${title}<small>${help}</small></span><i></i></button>`).join('')}</div>
  ${hero?`<button class="kp-character">${face(hero)}<span>Karakter portresi<small>${esc(hero.name)}</small></span><b>Değiştir</b></button>`:''}
  <p class="kp-state" role="status">Tercihler bu tarayıcıda hesabına özel kaydedilir.</p>
  <div class="kp-foot"><button class="kp-reset">Varsayılana dön</button><button class="kp-primary">Tamam</button></div>`);
 const update=()=>{
  for(const b of box.querySelectorAll('[data-look]'))b.setAttribute('aria-pressed',String((b.dataset.look==='classic')===prefs.classic));
  for(const b of box.querySelectorAll('[data-option]'))b.setAttribute('aria-checked',String(prefs[b.dataset.option]));
 };
 function change(value){
  if(id!==storage()){box.close();return}
  const rerender=value.classic!==prefs.classic;
  prefs=value;
  try{localStorage.setItem(account,JSON.stringify(prefs));q('.kp-state',box).textContent='Tercihler bu tarayıcıda kaydedildi.'}
  catch{q('.kp-state',box).textContent='Depolama kapalı veya dolu. Ayar yalnızca bu oturumda geçerli.'}
  apply();update();
  if(rerender&&current)render();
 }
 for(const b of box.querySelectorAll('[data-look]'))b.onclick=()=>change({...prefs,classic:b.dataset.look==='classic'});
 for(const b of box.querySelectorAll('[data-option]'))b.onclick=()=>change({...prefs,[b.dataset.option]:!prefs[b.dataset.option]});
 q('.kp-reset',box).onclick=()=>change({...defaults});
 q('.kp-primary',box).onclick=()=>box.close();
 if(hero)q('.kp-character',box).onclick=()=>pickPortrait(hero);
 update();box.showModal();
}
const names=['Büyücü','Savaşçı','Kolcu','Rahip',null,'Yarı ork','Drow ozan','Tiefling','Ejderdoğan','Işık rahibesi','Cüce','Kenku','Druid','Buçukluk'];
const portraitKey=c=>'kadim:portrait:'+auth?.id+':'+current.id+':'+c.id;
const validImage=value=>typeof value==='string'&&value.length<320000&&/^data:image\/(?:jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(value);
function portrait(c){
 try{
  const saved=localStorage.getItem(portraitKey(c));
  if(saved!==null){
   if(validImage(saved))return saved;
   if(/^(?:[0-9]|1[0-3])$/.test(saved))return Number(saved);
  }
 }catch{}
 return window.kadimPreviewFaces?.[c.id]??4;
}
function face(c,large=false,key=portrait(c)){
 const initials=String(c.name||'?').trim().split(/\s+/).slice(0,2).map(t=>t[0]).join('');
 const sprite=Number.isInteger(key)&&names[key]?'km-face-'+key:'';
 const image=validImage(key)?`<img src="${key}" alt="">`:'';
 return `<span class="km-face ${large?'km-big':''} ${sprite}" aria-hidden="true" data-km-hero="${esc(c.id)}">${image||(!sprite?esc(initials):'')}${large?'<b>'+esc(c.level)+'</b>':''}</span>`;
}

function pickPortrait(c){
 const key=portraitKey(c),start=portrait(c);
 const box=panel('Karakter portresi','kp-picker',`
  <p>Bir portre seç veya kendi görselini yükle.</p>
  <div class="kp-gallery"></div>
  <div class="kp-import"><button type="button" class="kp-browse">Resim yükle</button><span>JPG, PNG veya WebP · En fazla 8 MB</span>
   <input type="file" accept="image/jpeg,image/png,image/webp" hidden id="km-file"></div>
  <div class="kp-crop" hidden>
   <canvas width="384" height="384" aria-label="Kırpılmış portre önizlemesi"></canvas>
   <div>${[['zoom','Boyut',100,260,100],['x','Yatay',0,100,50],['y','Dikey',0,100,50]].map(([k,l,min,max,n])=>`<label>${l}<input type="range" id="kp-${k}" min="${min}" max="${max}" value="${n}"></label>`).join('')}</div>
  </div>
  <p role="status" class="kp-state">Yalnızca bu tarayıcıda görünür. Baş harfleri seçerek resmi kaldırabilirsin.</p>
  <div class="kp-foot"><button class="kp-cancel">Vazgeç</button><button class="kp-primary">Portreyi kaydet</button></div>`);
 const gallery=q('.kp-gallery',box),file=q('#km-file',box),crop=q('.kp-crop',box),canvas=q('canvas',box);
 const msg=q('.kp-state',box),save=q('.kp-primary',box);
 let chosen=start,photo,serial=0;
 const choices=[...names.map((name,i)=>[name,i]).filter(([name])=>name),['Baş harfler',4]];
 if(validImage(start))choices.unshift(['Kendi resmin',start]);
 const highlight=()=>[...gallery.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(choices[i][1]===chosen)));

 for(const [name,value] of choices){
  const b=ui('button','',face(c,false,value));
  b.setAttribute('aria-label',name);b.title=name;
  b.onclick=()=>{serial++;photo=null;crop.hidden=true;chosen=value;highlight();msg.textContent=name+' seçildi.';save.disabled=false};
  gallery.append(b);
 }
 function paint(){
  if(!photo)return;
  const w=photo.naturalWidth,h=photo.naturalHeight;
  const edge=Math.min(w,h)*100/Number(q('#kp-zoom',box).value);
  const left=(w-edge)*Number(q('#kp-x',box).value)/100,top=(h-edge)*Number(q('#kp-y',box).value)/100;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#161e29';ctx.fillRect(0,0,384,384);ctx.imageSmoothingQuality='high';
  ctx.drawImage(photo,left,top,edge,edge,0,0,384,384);
 }
 crop.oninput=paint;
 q('.kp-browse',box).onclick=()=>file.click();
 file.onchange=async()=>{
  const f=file.files?.[0];if(!f)return;
  file.value='';window.kadimUiState?.clearDirty(file);
  if(!['image/jpeg','image/png','image/webp'].includes(f.type)||!f.size||f.size>8*1024*1024){
   msg.textContent='8 MB veya daha küçük bir JPG, PNG ya da WebP seç.';return;
  }
  const attempt=++serial;
  save.disabled=true;msg.textContent='Görsel hazırlanıyor…';
  const url=URL.createObjectURL(f);
  try{
   const img=new Image();img.src=url;await img.decode();
   if(attempt!==serial||!box.open)return;
   if(img.naturalWidth*img.naturalHeight>40000000)throw Error();
   for(const r of crop.querySelectorAll('input'))r.value=r.defaultValue;
   photo=img;paint();chosen='crop';highlight();crop.hidden=false;
   msg.textContent='Kaydettiğinde yalnızca kırpılan resim bu tarayıcıda saklanır.';
   canvas.scrollIntoView({block:'nearest'});
  }catch{
   if(attempt===serial)msg.textContent='Resim okunamadı veya çok büyük. Başka bir resim dene.';
  }finally{URL.revokeObjectURL(url);if(attempt===serial)save.disabled=false}
 };
 q('.kp-cancel',box).onclick=()=>box.close();
 save.onclick=()=>{
  if(!current||key!==portraitKey(c)){box.close();return}
  const value=chosen==='crop'?canvas.toDataURL('image/jpeg',.88):chosen;
  if(!Number.isInteger(value)&&!validImage(value)){msg.textContent='Bu resim kaydedilemedi. Başka bir resim dene.';return}
  try{localStorage.setItem(key,String(value))}
  catch{msg.textContent='Tarayıcıda yer yok veya depolama kapalı. Önceki portre korundu.';return}
  for(const n of document.querySelectorAll('[data-km-hero]')){
   if(n.dataset.kmHero===String(c.id)&&!box.contains(n))n.outerHTML=face(c,n.classList.contains('km-big'),value);
  }
  box.close();
 };
 highlight();box.showModal();
}
function legacyPortrait(){
 const hero=character(),old=q('.v46-character-hero .v46-avatar');
 if(!hero||!old)return;
 const button=ui('button','v46-avatar kp-legacy-avatar',face(hero));
 button.setAttribute('aria-label','Portre seç');button.onclick=()=>pickPortrait(hero);old.replaceWith(button);
}
window.kadimPrefs={faceNames:names,attach,sync,pickPortrait,face,legacyPortrait,openSettings};
})();
