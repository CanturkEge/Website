const fs=require('node:fs'),path=require('node:path');
const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
module.exports=async db=>{
 await require('./v853-fixture.cjs')(db);
 await db.exec(read('v81-update.sql')+read('v82-update.sql'));
 await db.exec("create table account_sessions_v54(user_id uuid,token_hash text,expires_at timestamptz);create function digest(text,text) returns bytea language sql as $$select convert_to($1,'UTF8')$$;");
 await db.exec(read('v60-update.sql'));
 for(const [file,name] of [['v31-update.sql','character_choices_set'],['v52-update.sql','character_choices_set_v52']]){
  const body=read(file).match(new RegExp('create or replace function public\\.'+name+'\\([\\s\\S]+?\\$\\$;','i'))[0];
  await db.exec(body.replace('function public.','function kadim_moderation_v85.'));
 }
 await db.exec(read('supabase/migrations/20261217212500_kadim_combat_rules_854.sql'));
};
