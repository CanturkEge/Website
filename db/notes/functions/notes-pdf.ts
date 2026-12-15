const origin="https://egecanturk.dev";
const common={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type",
 "Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin, Authorization","Cache-Control":"private, no-store, max-age=0",
 "CDN-Cache-Control":"no-store","Surrogate-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reject=(status:number)=>new Response(null,{status,headers:common});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return reject(204);
 if(req.method!=="POST")return reject(405);
 const authorization=req.headers.get("authorization");
 if(!authorization||!/^Bearer [A-Za-z0-9_.-]{20,4096}$/.test(authorization))return reject(401);
 try{
  const id=new URL(req.url).searchParams.get("id");
  if(!id||!/^[a-f0-9-]{36}$/.test(id))return reject(400);
  const url=Deno.env.get("SUPABASE_URL"), key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), anon=Deno.env.get("SUPABASE_ANON_KEY");
  const user=await fetch(url+"/auth/v1/user",{headers:{apikey:anon!,Authorization:authorization}});
  if(!user.ok)return reject(401);
  const query=await fetch(url+"/rest/v1/notes_docs?select=file_path&id=eq."+id,
     {headers:{apikey:anon!,Authorization:authorization,"Cache-Control":"no-cache"}});
  if(!query.ok)return reject(403);
  const [row]=await query.json();
  if(!row?.file_path||!/^[a-f0-9-]{36}\.pdf$/.test(row.file_path))return reject(404);
  const response=await fetch(url+"/storage/v1/object/authenticated/notes-private/"+row.file_path,
     {headers:{apikey:key!,Authorization:"Bearer "+key,"Cache-Control":"no-cache"}});
  if(!response.ok)return reject(404);
  return new Response(response.body,{headers:{...common,"Content-Type":"application/pdf"}});
 }catch{return reject(503);}
});
