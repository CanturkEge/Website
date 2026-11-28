let kadimAdminPassword='';

async function adminRequest(action,extra={}){
 const response=await fetch(`${cfg.SUPABASE_URL}/functions/v1/kadim-admin`,{
  method:'POST',headers:{apikey:cfg.SUPABASE_ANON_KEY,'Content-Type':'application/json'},
  body:JSON.stringify({action,username:'admin',password:kadimAdminPassword,...extra})
 });
 const payload=await response.json().catch(()=>({error:'Admin sunucusu geçersiz cevap verdi'}));
 if(!response.ok)throw Error(payload.error||'Admin işlemi reddedildi');
 return payload.data;
}

function adminDate(value){return new Date(value).toLocaleString('tr-TR',{dateStyle:'medium',timeStyle:'short'})}
function adminIstanbulDate(value){
 return value?new Date(value).toLocaleString('tr-TR',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Istanbul'})+' (TSİ)':'—';
}
async function loadAdminCampaigns(){
 const area=document.querySelector('#adminCampaigns');
 if(area)area.innerHTML='<div class="empty">Kayıtlar açılıyor…</div>';
 let rows;
 try{rows=await adminRequest('list')}catch(error){if(area)area.innerHTML=`<div class="admin-error">${esc(error.message)}<br><small>Admin Edge Function yapılandırmasını kontrol et.</small></div>`;return}
 rows=rows||[];const members=rows.reduce((n,x)=>n+(+x.member_count||0),0),characters=rows.reduce((n,x)=>n+(+x.character_count||0),0);
 document.querySelector('#adminStats').innerHTML=`<article><b>${rows.length}</b><span>Kampanya</span></article><article><b>${members}</b><span>Üyelik</span></article><article><b>${characters}</b><span>Karakter</span></article>`;
 area.innerHTML=rows.map(x=>`<article class="admin-campaign"><div><small>${esc(x.code)} • ${x.age_days===0?'Bugün açıldı':x.age_days+' gündür açık'}</small><h3>${esc(x.name)}</h3><p>DM: <b>${esc(x.dm_name)}</b></p></div><div class="admin-meta"><span>${x.member_count} üye</span><span>${x.character_count} karakter</span><span>Kuruluş: ${adminDate(x.created_at)}</span><span>Son kayıt: ${adminDate(x.updated_at)}</span></div><button class="danger" data-admin-delete="${x.id}" data-name="${esc(x.name)}">Kampanyayı Sil</button></article>`).join('')||'<div class="empty">Sunucuda kampanya yok.</div>';
}
function renderAdminPanel(){
 document.body.classList.remove('landing-mode');
 document.body.classList.add('admin-mode');
 $('#appShell').hidden=true;$('#landing').hidden=true;
 document.body.insertAdjacentHTML('beforeend',`<main class="admin-shell"><header class="admin-head"><div><small>KADİM MASA • SUNUCU YÖNETİMİ</small><h1>Admin Paneli</h1><p>Kampanyalar, kullanıcılar ve işlem geçmişi.</p></div><button id="adminLogout" class="ghost">Çıkış</button></header>
 <nav class="admin-tabs" aria-label="Yönetim bölümleri"><button type="button" data-admin-view="campaigns" aria-pressed="true">Kampanyalar</button><button type="button" data-admin-view="users" aria-pressed="false">Kullanıcılar</button><button type="button" data-admin-view="logs" aria-pressed="false">İşlem Günlüğü</button><button type="button" data-admin-view="feedback" aria-pressed="false">Hata ve Öneriler</button></nav>
 <div id="adminCampaignView"><section id="adminStats" class="admin-stats"></section><section id="adminCampaigns" class="admin-list"></section></div>
 <section id="adminUserView" hidden>
  <form id="adminUserFilter" class="admin-filter"><label>Kullanıcı ara<input class="input" name="search" maxlength="100" placeholder="Kullanıcı adı veya görünen ad"></label><label>Liste<select name="kind" class="input"><option value="current">Mevcut hesaplar</option><option value="deleted">Silinmiş hesaplar</option></select></label><button class="ghost">Ara / Yenile</button></form>
  <p id="adminUserResult" role="status"></p><div id="adminUserRows" class="admin-list"></div>
  <div id="adminPager" class="admin-actions"><button type="button" id="adminPrev" class="ghost">Önceki</button><button type="button" id="adminNext" class="ghost">Sonraki</button></div>
 </section>
 <section id="adminFeedbackView" hidden>
  <div class="admin-filter"><label>Hata ve öneriler<select id="adminFeedbackStatus" class="input"><option value="open">Açık bildirimler</option><option value="closed">Kapatılan bildirimler</option></select></label><button type="button" id="adminFeedbackReload" class="ghost">Yenile</button></div>
  <p id="adminFeedbackResult" role="status"></p><div id="adminFeedbackRows" class="admin-list"></div>
  <div class="admin-actions admin-feedback-pager"><button type="button" id="adminFeedbackPrev" class="ghost">Önceki</button><button type="button" id="adminFeedbackNext" class="ghost">Sonraki</button></div>
 </section>
 <dialog id="adminUserDialog"><form id="adminActionForm">
  <h2 id="adminActionTitle"></h2><p id="adminActionDetail"></p>
  <label id="adminReasonField">Sebep<textarea class="input" name="reason" maxlength="500" rows="3"></textarea></label>
  <label id="adminMinutesField">Süre (dakika)<input class="input" name="minutes" type="number" min="1" max="43200" step="1" value="60"><small>60 dakika = 1 saat · 1.440 dakika = 1 gün</small></label>
  <label id="adminConfirmField">Onay için kullanıcı adını yaz<input class="input" name="confirmation" autocomplete="off"></label>
  <p id="adminActionResult" role="status"></p><div class="admin-actions"><button type="button" id="adminActionCancel" class="ghost">Vazgeç</button><button id="adminActionSubmit" class="primary">Onayla</button></div>
 </form></dialog></main>`);
 document.querySelector('#adminLogout').onclick=()=>location.reload();
 document.addEventListener('click',async e=>{let b=e.target.closest('[data-admin-delete]');if(!b)return;let name=b.dataset.name;if(!confirm(`“${name}” kampanyası ve içindeki tüm karakterler kalıcı olarak silinecek. Emin misin?`))return;let typed=prompt('Onaylamak için kampanya adını aynen yaz:', '');if(typed!==name)return alert('Kampanya adı eşleşmedi; silme iptal edildi.');b.disabled=true;b.textContent='Siliniyor…';try{await adminRequest('delete',{campaignId:b.dataset.adminDelete})}catch(error){b.disabled=false;b.textContent='Kampanyayı Sil';return alert(error.message)}await loadAdminCampaigns()});
 bindAdminUsers(bindAdminFeedback());
 loadAdminCampaigns();
}

function bindAdminUsers(loadFeedback){
 const filter=$('#adminUserFilter'),rows=$('#adminUserRows'),result=$('#adminUserResult'),prev=$('#adminPrev'),next=$('#adminNext');
 const dialog=$('#adminUserDialog'),form=$('#adminActionForm'),submit=$('#adminActionSubmit'),cancel=$('#adminActionCancel');
 const labels={active:'Aktif',deleted:'Silinmiş',banned:'Süresiz banlı',timeout:'Süreli uzaklaştırma',ban:'Ban',lift:'Uzaklaştırmayı kaldır',delete:'Hesabı sil',restore:'Hesabı geri aç'};
 const logLabels={timeout:'Süreli uzaklaştırıldı',ban:'Banlandı',lift:'Uzaklaştırma kaldırıldı',delete:'Hesap silindi',restore:'Hesap geri açıldı'};
 let view='campaigns',offset=0,revision=0,visible=[],selected;
 function button(action,index){
  return `<button type="button" class="${action==='delete'||action==='ban'?'danger':'ghost'}" data-user-action="${action}" data-row="${index}">${labels[action]}</button>`;
 }
 function account(row,i){
  const actions=row.status==='deleted'?(row.can_restore?button('restore',i):'<small>Geri alma süresi doldu</small>'):
   [row.status!=='banned'?button('timeout',i):'',row.status!=='banned'?button('ban',i):'',row.status!=='active'?button('lift',i):'',button('delete',i)].join('');
  return `<article class="admin-user-row"><div><h3>${esc(row.display_name)} <small>@${esc(row.username)}</small></h3>
   <p>${esc(labels[row.status]||row.status)} · ${Number(row.campaign_count)} kampanya · ${Number(row.dm_count)} DM</p>
   <small>Kayıt: ${esc(adminIstanbulDate(row.created_at))}</small>
   ${row.reason?`<p>Sebep: ${esc(row.reason)}</p>`:''}
   ${row.status==='timeout'?`<small>Bitiş: ${esc(adminIstanbulDate(row.timeout_until))}</small>`:''}
   ${row.deleted_at?`<small>Silinme: ${esc(adminIstanbulDate(row.deleted_at))}</small>`:''}</div>
   <div class="admin-actions">${actions}</div></article>`;
 }
 function log(row,i){
  return `<article class="admin-user-row"><div><h3>${esc(logLabels[row.action]||row.action)} <small>@${esc(row.username)}</small></h3>
   <p>${row.actor==='self'?'Hesap sahibi':'Yönetici'} · ${esc(adminIstanbulDate(row.created_at))}</p>
   ${row.reason?`<p>Sebep: ${esc(row.reason)}</p>`:''}
   ${row.timeout_until?`<small>Bitiş: ${esc(adminIstanbulDate(row.timeout_until))}</small>`:''}</div>
   <div class="admin-actions">${row.can_restore?button('restore',i):''}</div></article>`;
 }
 async function load(message=''){
  const ticket=++revision,kind=view;if(kind==='campaigns')return;
  const listArgs=kind==='users'?{search:filter.elements.search.value.trim(),deleted:filter.elements.kind.value==='deleted'}:{};
  rows.replaceChildren();visible=[];prev.disabled=next.disabled=true;result.textContent='Yükleniyor…';
  try{
   const data=await adminRequest(kind==='users'?'users':'user-logs',{offset,...listArgs});
   if(ticket!==revision)return;
   visible=(data||[]).slice(0,25);
   rows.innerHTML=visible.map(kind==='users'?account:log).join('')||'<div class="empty">Kayıt bulunamadı.</div>';
   prev.disabled=offset===0;next.disabled=(data?.length||0)<26;
   result.textContent=message|| (visible.length?`Kayıt ${offset+1}–${offset+visible.length}`:'');
  }catch(error){if(ticket===revision)result.textContent=error.message}
 }
 document.querySelectorAll('[data-admin-view]').forEach(tab=>tab.onclick=()=>{
  view=tab.dataset.adminView;offset=0;revision++;
  document.querySelectorAll('[data-admin-view]').forEach(b=>b.setAttribute('aria-pressed',String(b===tab)));
  $('#adminCampaignView').hidden=view!=='campaigns';
  $('#adminUserView').hidden=view!=='users'&&view!=='logs';filter.hidden=view!=='users';
  $('#adminFeedbackView').hidden=view!=='feedback';
  if(view==='feedback')loadFeedback();
  else if(view==='users'||view==='logs')load();
 });
 filter.onsubmit=e=>{e.preventDefault();offset=0;load()};
 filter.elements.kind.onchange=()=>{offset=0;load()};
 prev.onclick=()=>{offset=Math.max(0,offset-25);load()};
 next.onclick=()=>{offset+=25;load()};
 rows.onclick=e=>{
  const b=e.target.closest('[data-user-action]'),row=b&&visible[Number(b.dataset.row)];
  if(!row)return;
  const action=b.dataset.userAction;
  selected={action,row};form.reset();$('#adminActionResult').textContent='';
  const needsReason=['timeout','ban','delete'].includes(action);
  $('#adminReasonField').hidden=!needsReason;form.elements.reason.required=needsReason;
  $('#adminMinutesField').hidden=action!=='timeout';form.elements.minutes.disabled=action!=='timeout';
  $('#adminConfirmField').hidden=action!=='delete';form.elements.confirmation.required=action==='delete';
  $('#adminActionTitle').textContent=`${labels[action]}: @${row.username}`;
  $('#adminActionDetail').textContent=action==='delete'?'Hesap hemen kapatılır. Kampanya ve karakter kayıtları korunur. 30 gün içinde geri açabilirsin.':
   action==='restore'?'Hesap geri açılır. Silmeden önceki uzaklaştırma hâlâ geçerliyse devam eder.':
   action==='lift'?'Oyuncu tekrar giriş yapabilecek.':'Aktif oturumlar kapatılır. Oyuncu sebebi ve varsa bitiş tarihini görür.';
  dialog.showModal();
 };
 cancel.onclick=()=>dialog.close();
 dialog.addEventListener('cancel',e=>{if(submit.disabled)e.preventDefault()});
 form.onsubmit=async e=>{
  e.preventDefault();if(!selected||submit.disabled)return;
  const {action,row}=selected,reason=form.elements.reason.value.trim(),status=$('#adminActionResult');
  if(form.elements.reason.required&&!reason){status.textContent='Bir sebep yazın.';return}
  if(action==='delete'&&form.elements.confirmation.value!==row.username){status.textContent='Kullanıcı adı eşleşmedi.';return}
  submit.disabled=cancel.disabled=true;status.textContent='İşlem yapılıyor…';
  try{
   await adminRequest('user-action',{userId:row.user_id||row.id,operation:action,reason,
    minutes:action==='timeout'?Number(form.elements.minutes.value):null,
    deletedAt:action==='restore'?(row.deleted_at||row.created_at):null});
   dialog.close();await load(logLabels[action]+'.');
  }catch(error){status.textContent=error.message}
  finally{submit.disabled=cancel.disabled=false}
 };
}

function bindAdminFeedback(){
 const filter=$('#adminFeedbackStatus'),rows=$('#adminFeedbackRows'),result=$('#adminFeedbackResult');
 const prev=$('#adminFeedbackPrev'),next=$('#adminFeedbackNext');
 let offset=0,revision=0,visible=[],saving=false;
 async function load(message=''){
  const ticket=++revision;
  rows.replaceChildren();visible=[];prev.disabled=next.disabled=true;result.textContent='Yükleniyor…';
  try{
   const data=await adminRequest('feedback-list',{resolved:filter.value==='closed',offset});
   if(ticket!==revision)return;
   visible=(data||[]).slice(0,25);
   rows.innerHTML=visible.map((row,i)=>`<article class="admin-user-row"><div>
     <small>${row.kind==='bug'?'Hata bildirimi':'Öneri'} · @${esc(row.username)} · ${esc(adminIstanbulDate(row.created_at))}</small>
     <h3>${esc(row.title)}</h3><p class="admin-feedback-body">${esc(row.body)}</p>
     ${row.resolved_at?`<small>Kapatıldı: ${esc(adminIstanbulDate(row.resolved_at))}</small>`:''}
     </div><div class="admin-actions"><button type="button" class="ghost" data-feedback-row="${i}">${row.resolved_at?'Yeniden aç':'Kapat'}</button></div></article>`).join('')||'<div class="empty">Bu listede bildirim yok.</div>';
   prev.disabled=offset===0;next.disabled=(data?.length||0)<26;
   result.textContent=message||(visible.length?`Kayıt ${offset+1}–${offset+visible.length}`:'');
  }catch(error){if(ticket===revision)result.textContent=error.message}
 }
 const reset=()=>{offset=0;load()};
 filter.onchange=reset;$('#adminFeedbackReload').onclick=reset;
 prev.onclick=()=>{offset=Math.max(0,offset-25);load()};
 next.onclick=()=>{offset+=25;load()};
 rows.onclick=async e=>{
  const button=e.target.closest('[data-feedback-row]'),row=button&&visible[Number(button.dataset.feedbackRow)];
  if(!row||saving)return;
  saving=button.disabled=true;
  try{
   await adminRequest('feedback-set',{reportId:row.id,resolved:!row.resolved_at});
   offset=0;await load(row.resolved_at?'Bildirim yeniden açıldı.':'Bildirim kapatıldı.');
  }catch(error){result.textContent=error.message}
  finally{saving=button.disabled=false}
 };
 return reset;
}

const normalAuthSubmit=document.querySelector('#authSubmit').onclick;
document.querySelector('#authSubmit').onclick=async()=>{
 const button=document.querySelector('#authSubmit');if(button.disabled)return;
 const username=document.querySelector('#authUser').value.trim();
 if(!registerMode&&username.toLowerCase()==='admin'){
  const password=document.querySelector('#authPass').value;
  document.querySelector('#authMsg').textContent='Yönetim mührü kontrol ediliyor…';
  kadimAdminPassword=password;
  button.disabled=true;
  try{await adminRequest('login')}catch(error){kadimAdminPassword='';document.querySelector('#authMsg').textContent=error.message||'Admin kullanıcı adı veya şifre yanlış';return}
  finally{button.disabled=false}
  renderAdminPanel();return;
 }
 return normalAuthSubmit();
};

const accountButton=document.createElement('button');
accountButton.type='button';accountButton.textContent='Hesabım';
document.querySelector('#logoutBtn').before(accountButton);
const feedbackButton=document.createElement('button');
feedbackButton.type='button';feedbackButton.textContent='Hata Bildir / Öneri Gönder';
accountButton.before(feedbackButton);
feedbackButton.onclick=()=>{
 if(!auth?.sessionToken)return;
 modal('Hata Bildir / Öneri Gönder',`<p>Bildirim yalnız site yönetiminin gelen kutusuna gider.</p>
 <label>Tür<select id="feedbackKind" class="input"><option value="bug">Hata bildirimi</option><option value="suggestion">Öneri</option></select></label>
 <label>Başlık<input id="feedbackTitle" class="input" maxlength="120" placeholder="Örn. Defter açılmıyor"></label>
 <label>Açıklama<textarea id="feedbackBody" class="input" rows="5" maxlength="2000" placeholder="Sorun hangi ekranda oldu? Hangi adımlarla tekrar oluyor?"></textarea></label>
 <p id="feedbackResult" role="status"></p><button type="button" id="feedbackSend" class="primary">Gönder</button>`);
 const button=$('#feedbackSend'),result=$('#feedbackResult'),title=$('#feedbackTitle'),body=$('#feedbackBody'),kind=$('#feedbackKind');
 button.onclick=async()=>{
  const subject=title.value.trim(),message=body.value.trim();
  if(subject.length<5||message.length<10){result.textContent='Başlık en az 5, açıklama en az 10 karakter olmalı.';return}
  button.disabled=title.disabled=body.disabled=kind.disabled=true;result.textContent='Gönderiliyor…';
  try{
   const {data,error}=await db.rpc('feedback_submit_v85',{p_session_token:auth.sessionToken,p_kind:kind.value,p_title:subject,p_body:message});
   if(error||data!==true)throw Error(error?.message||'Bildirim gönderilemedi.');
   result.textContent='Bildirimin yöneticiye iletildi.';
   button.textContent='Gönderildi';
  }catch(error){result.textContent=error.message;button.disabled=title.disabled=body.disabled=kind.disabled=false}
 };
};
accountButton.onclick=()=>{
 if(!auth?.sessionToken)return;
 modal('Hesabım',`<p>Hesabını silersen oturumların kapanır. Kampanya ve karakter kayıtların korunur. Bir yönetici 30 gün içinde hesabını geri açabilir.</p>
 <label>Kullanıcı adını yaz<input id="selfDeleteUsername" class="input" autocomplete="username"></label>
 <label>Şifreni gir<input id="selfDeletePassword" class="input" type="password" autocomplete="current-password"></label>
 <p id="selfDeleteResult" role="status"></p><button type="button" id="selfDeleteAccount" class="danger">Hesabımı Sil</button>`);
 const button=$('#selfDeleteAccount'),result=$('#selfDeleteResult');
 button.onclick=async()=>{
  const username=$('#selfDeleteUsername').value.trim(),password=$('#selfDeletePassword').value;
  if(!username||!password){result.textContent='Kullanıcı adını ve şifreni yaz.';return}
  if(!confirm('Hesabını silmek ve bütün oturumlarını kapatmak istediğine emin misin?'))return;
  button.disabled=true;result.textContent='İşlem yapılıyor…';
  try{
   const {data,error}=await db.rpc('account_delete_self_v85',{p_session_token:auth.sessionToken,p_password:password,p_confirm_username:username});
   if(error||data!==true)throw Error(error?.message||'Hesap silinemedi.');
   endAccountSession('Hesabın silindi. Bir yönetici 30 gün içinde hesabını geri açabilir.');
  }catch(error){result.textContent=error.message}
  finally{button.disabled=false}
 };
};

document.querySelector('#deleteCampaign').onclick=async()=>{
 if(!current||current.role!=='dm')return;
 if(!confirm(`“${current.name}” kampanyası; karakterler, envanterler ve bütün kayıtlarıyla kalıcı olarak silinecek. Emin misin?`))return;
 let typed=prompt('Onaylamak için kampanya adını aynen yaz:','');
 if(typed!==current.name)return alert('Kampanya adı eşleşmedi; silme iptal edildi.');
 let {error}=await db.rpc('campaign_delete_dm',{p_user:auth.id,p_campaign:current.id});
 if(error)return alert(error.message);
 current=null;await refreshCampaigns();toast('Kampanya silindi');
};
