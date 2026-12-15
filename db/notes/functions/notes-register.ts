const origin = "https://egecanturk.dev";
const cors = {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "content-type,authorization,apikey,x-client-info", "Access-Control-Allow-Methods": "POST,OPTIONS", "Vary":"Origin"};
const respond=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async (req) => {
 if(req.method==="OPTIONS") return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST") return respond({error:"Method"},405);
 try {
  const reader=req.body?.getReader();if(!reader)return respond({error:"Geçersiz istek."},400);
  let size=0;const parts:Uint8Array[]=[];
  while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>2500){await reader.cancel();return respond({error:"İstek çok uzun."},413);}parts.push(part.value);}
  let input;try{input=JSON.parse(await new Blob(parts).text());}catch{return respond({error:"Geçersiz istek."},400);}
  const {handle,password,code}=input??{};
  if(typeof handle!=="string"||!/^[a-z0-9][a-z0-9-]{2,23}$/.test(handle)||
     typeof password!=="string"||password.length<12||new TextEncoder().encode(password).length>72||
     (handle==="ege-canturk"&&(typeof code!=="string"||!/^[a-f0-9]{48}$/.test(code))))
     return respond({error:"Kullanıcı adını, şifreyi veya kurulum kodunu kontrol et."},400);
  const url=Deno.env.get("SUPABASE_URL"), key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const headers={"apikey":key!,"Authorization":"Bearer "+key!,"Content-Type":"application/json"};
  const ip=req.headers.get("cf-connecting-ip")??req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()??"unknown";
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key+"\n"+ip)));
  const fingerprint=Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("");
  const rate=await fetch(url+"/rest/v1/rpc/notes_registration_allowed",{method:"POST",headers,body:JSON.stringify({fingerprint,owner_code:handle==="ege-canturk"?code:null})});
  if(!rate.ok||await rate.json()!==true)return respond({error:"Kayıt şu an kabul edilmedi. Biraz sonra tekrar dene veya kurulum kodunu kontrol et."},429);
  const created=await fetch(url+"/auth/v1/admin/users",{method:"POST",headers,body:JSON.stringify({email:handle+"@accounts.egecanturk.dev",password,email_confirm:true})});
  if(!created.ok){if([400,409,422].includes(created.status))return respond({error:"Kullanıcı adı zaten alınmış olabilir."},409);
  return respond({error:"Kayıt şu an tamamlanamadı."},503);}
  return respond({ok:true},201);
 } catch{return respond({error:"Kayıt şu an tamamlanamadı."},503);}
});
