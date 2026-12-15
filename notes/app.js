import {createClient} from '../study-rift/vendor/supabase.js';
import {URL as PROJECT_URL,KEY} from './config.js';
import {retireStudySession} from '../shared-account/session-reset.js';
try { retireStudySession('notes',window.localStorage); } catch {}

const $=id=>document.getElementById(id);
const db=createClient(PROJECT_URL,KEY,{auth:{storageKey:'ege-notes-auth-v2',flowType:'pkce'}});
const storage=db.storage.from('notes-private');
const columns='id,title,course,description,file_path,updated_at';
const fmt=new Intl.DateTimeFormat('tr-TR');
const statusName={pending:'Onay bekliyor',approved:'Onaylı',denied:'Erişim kapalı'};
const emailFor=handle=>handle+'@accounts.egecanturk.dev';
async function register(input){const res=await fetch(PROJECT_URL+'/functions/v1/notes-register',{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY},body:JSON.stringify(input)});if(!res.ok){const d=await res.json();const e=Error(d.error??'Kayıt yapılamadı.');e.status=res.status;throw e;}}
const limit=18;
let owner=false, user=null, generation=0, searchSeq=0,page=0,currentRows=[],searchTimeout;
const check=({data,error})=>{if(error)throw error;return data};
function flash(text='',bad=false){$('flash').textContent=text;$('flash').classList.toggle('error',bad)}
function message(error){const s=error?.message||String(error);return /invalid login credentials/i.test(s)?'Kullanıcı adı veya şifre hatalı.':/too many|rate limit/i.test(s)?'Çok sayıda deneme oldu. Biraz bekleyip tekrar dene.':s}
function el(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n}
function button(text,fn,primary=false){const b=el('button',text,primary?'primary':'');b.type='button';b.addEventListener('click',()=>job(b,fn));return b}
async function job(node,fn){node.disabled=true;try{await fn()}catch(e){flash(message(e),true)}finally{node.disabled=false}}
function show(id,visible){$(id).hidden=!visible}
function clearPrivate(){currentRows=[];$('docs').replaceChildren();$('requests').replaceChildren();$('result-meta').textContent='';for(const s of ['editor','bulk'])$(s).reset();$('course').replaceChildren(new Option('Tüm dersler',''));$('course-list').replaceChildren();$('search').value='';resetEdit();show('pager',false);show('admin',false);show('workspace',false)}
async function gate(session){
 const mine=++generation; ++searchSeq; owner=false; clearTimeout(searchTimeout);clearPrivate();
 user=session?.user??null; loadWorkTools(user?.id??null); show('gate',true);show('logout',Boolean(user));
 for(const id of ['auth','refresh','claim-box'])show(id,false);
 if(!user){$('gate-status').textContent='Bir kullanıcı adı seç. Arşiv yönetici onayından sonra açılır.';show('auth',true);show('claim-box',true);return}
 $('gate-status').textContent='Erişim kontrol ediliyor…';
 try{
  const me=check(await db.rpc('notes_is_owner'));
  if(mine!==generation)return;
  if(!me)check(await db.rpc('notes_request_access'));
  const allowed=me||check(await db.rpc('notes_can_read'));
  if(mine!==generation)return;
  owner=me;
  if(!allowed){
   const m=check(await db.from('notes_members').select('status').eq('user_id',user.id).maybeSingle());
   if(mine!==generation)return;
   $('gate-status').textContent=m?.status==='denied'?'Bu hesabın arşiv erişimi kapalı.':'Hesabın kaydedildi. Yönetici onayı bekleniyor.';
   show('refresh',true);show('claim-box',user.email===emailFor('ege-canturk'));return;
  }
  show('gate',false);show('workspace',true);show('admin',owner);page=0;
  await Promise.all([loadCourses(),listDocs(),owner?listRequests():null]);
 }catch(e){if(mine===generation){$('gate-status').textContent='Erişim doğrulanamadı.';show('refresh',true);flash(message(e),true)}}
}
let initialized=false, activeAuthUser=null;
db.auth.onAuthStateChange((event,session)=>{
 if(event==='TOKEN_REFRESHED'||(event==='SIGNED_IN'&&initialized&&activeAuthUser===session?.user?.id))return;
 if(event!=='USER_UPDATED'){initialized=true;activeAuthUser=session?.user?.id??null;setTimeout(()=>gate(session),0)}
});
$('auth').addEventListener('submit',e=>{
 e.preventDefault();const d=new FormData(e.currentTarget), b=e.submitter;
 job(b,async()=>{const handle=String(d.get('handle')).trim(),password=d.get('password');
 if(b.value==='signup')await register({handle,password});
 check(await db.auth.signInWithPassword({email:emailFor(handle),password}));flash('');
 $('auth').elements.password.value='';});
});
$('password-change').onsubmit=e=>{e.preventDefault();job(e.submitter,async()=>{check(await db.auth.updateUser({password:new FormData(e.currentTarget).get('password')}));$('password-change').reset();flash('Şifren güncellendi.');});};
$('logout').onclick=()=>job($('logout'),async()=>{check(await db.auth.signOut());flash('Oturum kapatıldı.');});
$('refresh').onclick=()=>job($('refresh'),async()=>gate(check(await db.auth.getSession()).session));
$('claim').onsubmit=e=>{e.preventDefault();job(e.submitter,async()=>{
 const data=new FormData(e.currentTarget),code=String(data.get('code')).trim(),password=data.get('password'),handle='ege-canturk';
 if(!user){
  try{await register({handle,password,code});}catch(err){if(err.status!==409)throw err;}
  check(await db.auth.signInWithPassword({email:emailFor(handle),password}));
 }
 const ok=check(await db.rpc('notes_claim_owner',{activation_code:code}));$('claim').reset();
 if(!ok)throw Error('Kurulum kodu geçersiz veya süresi dolmuş.');
 flash('Yönetici hesabın etkin.');await gate(check(await db.auth.getSession()).session);
});};

async function loadCourses(){
 const g=generation;const rows=check(await db.rpc('notes_courses'));
 if(g!==generation)return;
 const labels=rows.map(r=>r.course);const prior=$('course').value;
 $('course').replaceChildren(new Option('Tüm dersler',''),...labels.map(s=>new Option(s,s)));
 $('course-list').replaceChildren(...labels.map(s=>new Option(s,s)));
 if(labels.includes(prior))$('course').value=prior;
}
async function listDocs(){
 const seq=++searchSeq, g=generation,t=$('search').value.trim(),course=$('course').value;
 let q=db.from('notes_docs').select(columns,{count:'exact'}).order('updated_at',{ascending:false}).order('id').range(page*limit,(page+1)*limit-1);
 if(course)q=q.eq('course',course);
 if(t)q=q.textSearch('search_vector',t,{type:'websearch',config:'simple'});
 const {data,error,count}=await q;if(seq!==searchSeq||g!==generation)return;
 if(error){$('docs').replaceChildren();show('pager',false);$('result-meta').textContent='Arşiv okunamadı.';throw error;}
 if(page&&page*limit>=count){page=Math.max(0,Math.ceil(count/limit)-1);return listDocs()}
 currentRows=data;renderDocs(count??0);
}
function renderDocs(count){
 $('result-meta').textContent=count===0?'Sonuç yok. Farklı bir sözcük veya ders dene.':count+' not';
 $('docs').replaceChildren(...currentRows.map(d=>{
  const box=el('article','','card doc'), info=el('div',''), actions=el('div','','row');
  info.append(el('h3',d.title),el('p',d.course+(d.description?' · '+d.description:''),'small'));
  actions.append(button('PDF aç',()=>openPdf(d),true));if(owner){actions.append(button('Düzenle',()=>editDoc(d)),button('Kaldır',()=>deleteDoc(d)));}
  box.append(info,actions);return box;
 }));
 show('pager',count>limit);$('prev').disabled=page===0;$('next').disabled=(page+1)*limit>=count;$('page-number').textContent=(page+1)+' / '+Math.max(1,Math.ceil(count/limit));
}
function reportPromise(p){p.catch(e=>flash(message(e),true))}
$('search').oninput=()=>{page=0;clearTimeout(searchTimeout);searchTimeout=setTimeout(()=>reportPromise(listDocs()),250)};
$('course').onchange=()=>{page=0;reportPromise(listDocs())};
$('prev').onclick=()=>{page--;reportPromise(listDocs())};$('next').onclick=()=>{page++;reportPromise(listDocs())};
async function openPdf(d){
 const win=window.open('about:blank','_blank');if(win){win.opener=null;win.document.body.textContent='PDF hazırlanıyor…';}
 try{const session=check(await db.auth.getSession()).session;
  if(!session)throw Error('PDF için tekrar giriş yap.');
  const res=await fetch(PROJECT_URL+'/functions/v1/notes-pdf?id='+encodeURIComponent(d.id),{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+session.access_token,apikey:KEY}});
  if(!res.ok)throw Error('PDF açılamadı. Hesap erişimini kontrol et ve tekrar dene.');
  const href=URL.createObjectURL(new Blob([await res.blob()],{type:'application/pdf'}));
  if(win)win.location.replace(href);else{const a=el('a','');a.href=href;a.download=d.title+'.pdf';a.click();}
  setTimeout(()=>URL.revokeObjectURL(href),120000);
 }catch(e){win?.close();throw e}
}
async function listRequests(){
 const g=generation;const rows=check(await db.from('notes_members').select('user_id,email,status').order('created_at',{ascending:false}).limit(200));
 if(g!==generation||!owner)return;
 rows.sort((a,b)=>(a.status==='pending'?0:1)-(b.status==='pending'?0:1));
 $('requests').replaceChildren(...(rows.length?rows.map(m=>{
 const w=el('div','','request'),r=el('div','','row');w.append(el('div',m.email.split('@')[0]),el('p',statusName[m.status],'small'));
 for(const [value,label] of [['approved','Onayla'],['denied','Erişimi kapat']])if(m.status!==value)r.append(button(label,async()=>{const updated=check(await db.from('notes_members').update({status:value}).eq('user_id',m.user_id).select('status').single());flash(statusName[updated.status]);await listRequests()},value==='approved'));
 w.append(r);return w;
 }):[el('p','Henüz başvuru yok.','small')]));
}
function resetEdit(){$('editor').reset();$('editor-title').textContent='PDF ekle';show('cancel-edit',false)}
$('cancel-edit').onclick=resetEdit;
async function editDoc(d){
 const deep=check(await db.from('notes_docs').select('search_body').eq('id',d.id).single());
 $('admin').open=true; const form=$('editor');for(const key of ['id','title','course','description'])form.elements[key].value=d[key];
 form.elements.search_body.value=deep.search_body;$('editor-title').textContent='PDF düzenle';show('cancel-edit',true);form.elements.title.focus();
}
async function putFile(f){
 if(!f?.size||f.size>20*1024*1024||new TextDecoder().decode(await f.slice(0,5).arrayBuffer())!=='%PDF-')throw Error('20 MB veya daha küçük geçerli bir PDF seç.');
 const path=crypto.randomUUID()+'.pdf';check(await storage.upload(path,f,{contentType:'application/pdf',cacheControl:'0'}));return path;
}
async function removeFile(path){const {error}=await storage.remove([path]);if(error)flash('Katalog güncellendi, ancak eski dosyanın temizliği başarısız oldu.',true);}
async function saveDoc(meta,f,id=''){
 const prev=id?check(await db.from('notes_docs').select('file_path').eq('id',id).single()):null;
 if(!f?.size&&!prev)throw Error('PDF dosyası seç.');
 const newPath=f?.size?await putFile(f):null;
 let updated;
 try{const row={...meta,file_path:newPath??prev.file_path,updated_at:new Date().toISOString()};
  const op=id?db.from('notes_docs').update(row).eq('id',id).eq('file_path',prev.file_path):db.from('notes_docs').insert(row);
  updated=check(await op.select('id').single());
 }catch(e){if(newPath){/* A timeout may have committed; never delete a file still referenced. */
  const lookup=await db.from('notes_docs').select('id').eq('file_path',newPath).maybeSingle();
  if(!lookup.error&&!lookup.data)await removeFile(newPath);
 }throw e}
 if(prev&&newPath)await removeFile(prev.file_path);return updated;
}
async function afterEdit(){page=0;await Promise.all([loadCourses(),listDocs()]);}
$('editor').onsubmit=e=>{e.preventDefault();const d=new FormData(e.currentTarget);job(e.submitter,async()=>{
 const [title,course,description,search_body]=['title','course','description','search_body'].map(k=>String(d.get(k)).trim());
 await saveDoc({title,course,description,search_body},d.get('file'),d.get('id'));resetEdit();await afterEdit();flash('Not kaydedildi.');
})};
$('bulk').onsubmit=e=>{e.preventDefault();const d=new FormData(e.currentTarget);job(e.submitter,async()=>{
 const course=String(d.get('course')).trim(),files=d.getAll('files'),fail=[];let done=0;
 if(files.length>80)throw Error('Bir seferde en fazla 80 dosya seç.');
 for(const f of files){try{await saveDoc({title:f.name.replace(/\.pdf$/i,'').replaceAll('_',' ').slice(0,200),course},f);done++;}
 catch(err){fail.push(f.name+': '+message(err));}flash(done+'/'+files.length+' dosya kaydedildi.');}
 await afterEdit();flash(done+' dosya eklendi.'+(fail.length?' '+fail.length+' dosya eklenemedi.\n'+fail.slice(0,5).join('\n'):''),!!fail.length);
 if(!fail.length)$('bulk').reset();
})};
async function deleteDoc(d){
 if(!confirm('“'+d.title+'” arşivden kaldırılsın mı?'))return;
 const out=check(await db.from('notes_docs').delete().eq('id',d.id).eq('file_path',d.file_path).select('file_path').single());await removeFile(out.file_path);await afterEdit();flash('Not kaldırıldı.');
}
const store={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}}};
const defaultTimer=()=>({min:25,left:1500000,until:0});
let timer=defaultTimer(),toolsUser=null;
const scopedKey=name=>toolsUser?'notes-'+name+'-v2:'+toolsUser:null;
function loadWorkTools(id){
 if(toolsUser===id)return;
 toolsUser=id;timer=defaultTimer();
 $('scratch').value=id?(store.get(scopedKey('scratch'))||''):'';
 if(id){try{const data=JSON.parse(store.get(scopedKey('timer')));if([5,25,50].includes(data?.min)&&[data.left,data.until].every(Number.isFinite))timer=data;}catch{}}
 tick();
}
function remaining(){return Math.max(0,timer.until?timer.until-Date.now():timer.left)}
const saveTimer=()=>{if(toolsUser)store.set(scopedKey('timer'),JSON.stringify(timer));};
function tick(){const millis=remaining(),seconds=Math.ceil(millis/1000);if(!millis&&timer.until){timer={...timer,left:0,until:0};saveTimer();if(!$('workspace').hidden)flash(timer.min===5?'Mola bitti.':'Odak turu tamamlandı!');}
 $('clock').textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
 $('start').textContent=timer.until?'Duraklat':millis===0?'Yeniden başlat':'Başlat';
 document.querySelectorAll('[data-min]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.min===timer.min)));
}
document.querySelectorAll('[data-min]').forEach(b=>b.onclick=()=>{const min=+b.dataset.min;timer={min,left:min*60000,until:0};saveTimer();tick();});
$('start').onclick=()=>{timer=timer.until?{...timer,left:remaining(),until:0}:{...timer,until:Date.now()+(timer.left||timer.min*60000)};saveTimer();tick();};
$('restart').onclick=()=>{timer={...timer,left:timer.min*60000,until:0};saveTimer();tick();};
$('scratch').oninput=()=>{if(toolsUser)store.set(scopedKey('scratch'),$('scratch').value);};
tick();setInterval(tick,500);
