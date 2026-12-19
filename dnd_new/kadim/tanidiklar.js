(()=>{
 'use strict';
 const players=()=>members.filter(m=>m.role==='player');
 const shared=n=>Array.isArray(n.knownBy856)?n.knownBy856:[];
 const portrait=n=>window.kadimPrefs.face({...n,id:'npc:'+n.id},false,Number.isInteger(n.face856)?n.face856:4);
 const key=n=>'kadim:npc-note:'+JSON.stringify([auth.id,current.id,n.id]);
 function personal(n){
   try{return localStorage.getItem(key(n))||''}catch{return ''}
 }
 function scores(n){
   const mine=new Set(state.characters.filter(c=>c.userId===auth.id).map(c=>String(c.id)));
   const npc=x=>x?.type==='npc'&&String(x.id)===String(n.id);
   const hero=x=>x?.type==='character'&&mine.has(String(x.id));
   return (state.relationshipsV75||[]).filter(r=>r.visible!==false&&
     (npc(r.source)&&hero(r.target)||npc(r.target)&&hero(r.source))).map(r=>{
       const label=window.v75Relations.TYPES.find(t=>t.id===r.type)?.label||'İlişki';
       return `<span class="v27-badge">${npc(r.source)?'Sana karşı':'Senin yaklaşımın'} · ${esc(label)} ${r.score>0?'+':''}${esc(r.score??0)}</span>`;
     }).join('');
 }
 function book(){
   const rows=[...state.npcs].sort((a,b)=>String(a.name).localeCompare(String(b.name),'tr'));
   return `<section class="card">${v26Head('PARTİ VE ÇEVRE','Tanıdıklar','DM’nin sana tanıttığı kişiler.')}
     ${rows.map(n=>`<details class="npc856" data-entity-id="${esc(n.id)}">
       <summary>${portrait(n)}<div><h3>${esc(n.name||'İsimsiz')}</h3><small>${esc([n.role,n.faction].filter(Boolean).join(' · '))}</small></div></summary>
       ${scores(n)}<p>${esc(n.bio856||'Henüz başka bilgi yok.')}</p>
       <label>Kişisel notum · yalnızca bu tarayıcıda<textarea rows="3" maxlength="3000" data-note856="${esc(n.id)}">${esc(personal(n))}</textarea></label>
       <small role="status"></small></details>`).join('')||'<p class="empty">Henüz kimseyle tanışmadın. DM birini tanıttığında burada göreceksin.</p>'}
     </section>`;
 }
 playerNav.splice(playerNav.findIndex(r=>r[0]==='relationships')+1,0,['contacts','♧','Tanıdıklar']);
 playerPages.contacts=book;
 window.kadimUiState?.registerPage('contacts',['npcs','characters','relationshipsV75']);
 document.addEventListener('input',e=>{
   const t=e.target;
   if(!t.matches('[data-note856]')||page!=='contacts'||current?.role!=='player')return;
   const n=state.npcs.find(n=>String(n.id)===t.dataset.note856);
   if(!n)return;
   const status=t.closest('details').querySelector('[role=status]');
   try{
     if(t.value)localStorage.setItem(key(n),t.value);else localStorage.removeItem(key(n));
     status.textContent='Bu cihazda kaydedildi.';
   }catch{status.textContent='Not kaydedilemedi. Tarayıcının depolama iznini kontrol et.'}
 });
 function open(n){
   const room=current.id, initial=JSON.stringify([shared(n),n.bio856,n.face856]);
   modal(n.name+' · Oyunculara göster',`<div class="npc856-form">
     <p>İşaretlediğin oyuncular adı, portreyi, rolü, tarafı ve aşağıdaki bilgileri görür. DM notu ve envanter gizli kalır.</p>
     <fieldset><legend>Kimler tanıyor?</legend>${players().map(m=>{
       const heroes=state.characters.filter(c=>c.userId===m.userId).map(c=>c.name).join(', ');
       return `<label><input type="checkbox" value="${esc(m.userId)}" ${shared(n).includes(m.userId)?'checked':''}>${esc(m.name)} ${heroes?' · '+esc(heroes):''}</label>`;
     }).join('')||'Henüz oyuncu yok.'}</fieldset>
     <label>Oyuncuların bildikleri<textarea rows="3" maxlength="2000" placeholder="Örneğin: Eski limandaki hanı işletiyor.">${esc(n.bio856||'')}</textarea></label>
     <div class="npc856-faces">${window.kadimPrefs.faceNames.map((name,i)=>`<label title="${esc(name||'Baş harfler')}"><input aria-label="${esc(name||'Baş harfler')}" type="radio" name="face856" value="${i}" ${i===(n.face856??4)?'checked':''}>${portrait({...n,face856:i})}</label>`).join('')}</div>
     <small>İşareti kaldırıp kaydedersen kişi o oyuncunun defterinden çıkar.</small>
     <button type="button" class="primary">Kaydet</button></div>`);
   const form=$('.npc856-form'),btn=form.querySelector('button');
   btn.onclick=async()=>{
     if(current?.id!==room||current.role!=='dm')return;
     const row=state.npcs.find(r=>r.id===n.id);
     if(!row||initial!==JSON.stringify([shared(row),row.bio856,row.face856])){
       $('#modal').close();return alert('NPC değişti. Defterden yeniden aç.');
     }
     const checked=[...form.querySelectorAll('input[type=checkbox]:checked')].map(i=>i.value);
     row.knownBy856=players().filter(m=>checked.includes(m.userId)).map(m=>m.userId);
     row.bio856=form.querySelector('textarea').value.trim();
     row.face856=Number(form.querySelector('input[type=radio]:checked')?.value??4);
     btn.disabled=true;
     save();
     const ok=await window.flushSave();
     if(current?.id!==room)return;
     if(form.isConnected)$('#modal').close();
     render();
     if(!ok)alert('Paylaşım henüz kaydedilemedi. Bağlantı gelince tekrar denenecek.');
   };
 }
 document.addEventListener('click',e=>{
   const b=e.target.closest('[data-share856]');
   if(!b||current?.role!=='dm'||page!=='npcs')return;
   const n=state.npcs.find(r=>String(r.id)===b.dataset.share856);
   if(n)open(n);
 });
})();
