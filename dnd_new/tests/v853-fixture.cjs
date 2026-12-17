const fs=require('node:fs'),path=require('node:path');
module.exports=async db=>{
  const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
  await db.exec(read('v83-update.sql'));
  await db.exec('create schema kadim_moderation_v85; create table kadim_moderation_v85.staff_seats_v88(user_id uuid); alter table campaigns add column name text,add column code text;');
  await db.exec(read('supabase/migrations/20261217202428_kadim_save_integrity_v853.sql'));
};
