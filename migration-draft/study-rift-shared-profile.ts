const origin="https://egecanturk.dev";
const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST,OPTIONS","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Vary":"Origin","Cache-Control":"private, no-store","Content-Type":"application/json"};
const reply=(code:number,data:unknown)=>new Response(JSON.stringify(data),{status:code,headers});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{error:"Geçersiz işlem."});
 const site=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const auth=req.headers.get("authorization");
 if(!auth||!/^Bearer [A-Za-z0-9_.-]{20,4096}$/.test(auth))return reply(401,{error:"Çalışma hesabına giriş yap."});
 try{
  const u=await fetch(site+"/auth/v1/user",{headers:{apikey:anon!,Authorization:auth},signal:AbortSignal.timeout(10000)});
  if(!u.ok)return reply(401,{error:"Çalışma hesabına tekrar giriş yap."});
  const account=await u.json();
  if(!/^[0-9a-f-]{36}$/i.test(account.id)||!String(account.email).endsWith("@accounts.egecanturk.dev"))return reply(403,{error:"Çalışma hesabı gerekli."});
  const raw=await req.text();
  if(raw.length>512)return reply(413,{error:"İstek çok uzun."});
  const data=JSON.parse(raw), username=String(data.username??"").trim().toLowerCase();
  if(!/^[a-z0-9_]{3,24}$/.test(username))return reply(400,{error:"Oyun adı 3–24 karakter; harf, rakam veya alt çizgi."});
  if(data.action!=="claim")return reply(400,{error:"Geçersiz işlem."});
  const res=await fetch(site+"/rest/v1/rpc/study_rift_create_shared_profile",{method:"POST",headers:{apikey:service!,Authorization:"Bearer "+service,"Content-Type":"application/json"},body:JSON.stringify({account_id:account.id,chosen_name:username}),signal:AbortSignal.timeout(10000)});
  if(!res.ok)return reply(503,{error:"Oyun profili oluşturulamadı."});
  const state=await res.json();
  if(state==="created")return reply(200,{username});
  return reply(409,{error:state==="not_open"?"Ortak oyun hesabı henüz açılmadı.":"Bu oyun adı veya hesabın zaten kayıtlı."});
 }catch{return reply(503,{error:"Şu an bağlantı kurulamadı."});}
});
