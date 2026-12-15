const origin="https://egecanturk.dev";
const legacyUrl="https://okxtjzyudhsvenetpmin.supabase.co";
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST,OPTIONS","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-rift-legacy","Vary":"Origin","Cache-Control":"private, no-store","Content-Type":"application/json"};
const reply=(status:number,d:unknown)=>new Response(JSON.stringify(d),{status,headers});
const allowedToken=(s:unknown): s is string=>typeof s==="string"&&s.length<=4600&&jwt.test(s);
async function checkedFetch(url:string, opts:RequestInit = {}) {
 return fetch(url,{...opts,signal:AbortSignal.timeout(12000)});
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{error:"Geçersiz işlem."});
 const targetUrl=Deno.env.get("SUPABASE_URL"),targetKey=Deno.env.get("SUPABASE_ANON_KEY"),adminKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const oldKey=Deno.env.get("STUDY_RIFT_LEGACY_PUBLIC_KEY");
 if(!targetUrl||!targetKey||!adminKey||!oldKey)return reply(503,{error:"Hesap taşıma servisi henüz açık değil."});
 const current=req.headers.get("authorization")?.replace(/^Bearer /i,"");
 const old=req.headers.get("x-rift-legacy")||"";
 if(!allowedToken(current))return reply(401,{error:"Önce ortak çalışma hesabında oturum aç."});
 // Tokens travel in two authorization headers and are never stored or printed.
 if(!allowedToken(old))return reply(400,{error:"Eski Study Rift oturumu eksik."});
 try{
  const [dst,src]=await Promise.all([
   checkedFetch(targetUrl+"/auth/v1/user",{headers:{apikey:targetKey,Authorization:"Bearer "+current}}),
   checkedFetch(legacyUrl+"/auth/v1/user",{headers:{apikey:oldKey,Authorization:"Bearer "+old}})
  ]);
  if(!dst.ok||!src.ok)return reply(401,{error:"İki hesapta da yeniden oturum açıp tekrar dene."});
  const [to,from]=await Promise.all([dst.json(),src.json()]);
  if(!uuid.test(to.id)||!uuid.test(from.id)||!String(to.email).endsWith("@accounts.egecanturk.dev"))
   return reply(403,{error:"Yalnızca geçerli çalışma hesabına aktarım yapılabilir."});
  const auth={apikey:oldKey,Authorization:"Bearer "+old};
  const [pr,sv]=await Promise.all([
   checkedFetch(legacyUrl+"/rest/v1/study_rift_profiles?select=username,display_name&user_id=eq."+from.id,{headers:auth}),
   checkedFetch(legacyUrl+"/rest/v1/study_rift_saves?select=state,revision,updated_at&user_id=eq."+from.id,{headers:auth})
  ]);
  if(!pr.ok||!sv.ok)return reply(503,{error:"Eski oyun kaydı okunamadı. Hiçbir kayıt değiştirilmedi."});
  const [[p],[save]]=await Promise.all([pr.json(),sv.json()]);
  if(!p||!save)return reply(404,{error:"Bu eski hesapta Study Rift kaydı bulunamadı."});
  const imported=await checkedFetch(targetUrl+"/rest/v1/rpc/study_rift_import_verified",{method:"POST",headers:{
   apikey:adminKey,Authorization:"Bearer "+adminKey,"Content-Type":"application/json"
  },body:JSON.stringify({original_id:from.id,unified_id:to.id,old_name:p.username,display:p.display_name,payload:save.state,old_revision:save.revision,saved_at:save.updated_at})});
  if(!imported.ok)return reply(503,{error:"Taşıma tamamlanmadı; eski kayıt değiştirilmedi."});
  const state=await imported.json();
  if(state==="linked"||state==="already_linked")return reply(200,{ok:true});
  if(state==="not_open")return reply(409,{error:"Hesap taşıma şu anda kapalı."});
  return reply(409,{error:"Bu hesaba güvenle otomatik aktarım yapılamıyor; kayıtların değiştirilmedi."});
 }catch{return reply(503,{error:"Oyun bağlantısı kurulamadı; mevcut kayıt değiştirilmedi."});}
});
