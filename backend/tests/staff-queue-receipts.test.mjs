import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', TARGET='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const migration=await readFile(new URL('../supabase/migrations/20270209090000_staff_queue_receipts.sql',import.meta.url),'utf8');
const cases=[
 ['staff_chat_report_resolve','p_report uuid,p_action text,p_reason text,p_hours integer default null','void',{p_report:TARGET,p_action:'dismiss',p_reason:'Reviewed'}],
 ['comment_staff_delete','p_comment_id uuid,p_reason text','void',{p_comment_id:TARGET,p_reason:'Reviewed'}],
 ['staff_decide_appeal','p_appeal_id uuid,p_status text,p_note text','void',{p_appeal_id:TARGET,p_status:'denied',p_note:'Reviewed'}],
 ['staff_decide_business_claim','p_claim_id uuid,p_status text,p_note text','void',{p_claim_id:TARGET,p_status:'rejected',p_note:'Reviewed'}],
 ['business_review_moderate','p_review_id uuid,p_decision text,p_reason text','void',{p_review_id:TARGET,p_decision:'hide',p_reason:'Reviewed'}],
 ['business_review_decide','p_business_id uuid,p_status text,p_note text,p_evidence text,p_verify boolean default true','void',{p_business_id:TARGET,p_status:'rejected',p_note:'Reviewed',p_evidence:'Fixture'}],
 ['staff_resolve_correction','p_report_id uuid,p_status text,p_note text','void',{p_report_id:TARGET,p_status:'dismissed',p_note:'Reviewed'}],
 ['map_correction_decide','p_submission_id uuid,p_decision text,p_place_name text default null,p_details text default null,p_directions_query text default null,p_latitude numeric default null,p_longitude numeric default null,p_source_note text default null,p_source_url text default null','uuid',{p_submission_id:TARGET,p_decision:'reject'}],
 ['staff_support_update','p_id uuid,p_status text,p_priority text,p_category text,p_assign_me boolean','void',{p_id:TARGET,p_status:'open',p_priority:null,p_category:null,p_assign_me:false}],
 ['admin_member_message','p_user_id uuid,p_title text,p_body text','integer',{p_user_id:TARGET,p_title:'Fixture',p_body:'Synthetic private body'}],
 ['support.reply','p_id uuid,p_body text,p_internal boolean,p_status text','jsonb',{p_id:TARGET,p_body:'Synthetic private body',p_internal:false,p_status:'open'}],
];
async function fixture() {
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
 create table public.staff_profiles(user_id uuid primary key,is_active boolean not null,must_change_password boolean not null);
 create table public.fixture_capability(allowed boolean);insert into fixture_capability values(true);
 create table public.fixture_changes(name text,actor uuid);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function public.has_capability(text) returns boolean language sql as $$select allowed from public.fixture_capability$$;
 create function public.chat_is_staff() returns boolean language sql as $$select public.has_capability('chat')$$;
 create function public.staff_enquiry_authorized() returns boolean language sql as $$select public.has_capability('support')$$;
 create function public.staff_roles_authorized() returns boolean language sql as $$select public.has_capability('owner')$$;
 insert into auth.users values('${A}',now()),('${B}',now());insert into staff_profiles values('${A}',true,false),('${B}',true,false);`);
 for(const [name,params,result] of cases) {
  const rpc=name==='support.reply'?'staff_support_reply':name;
  const answer=result==='void'?'return;':result==='uuid'?`return '${TARGET}'::uuid;`:result==='integer'?'return 1;':`return '{"requester_email":"private@example.invalid","status":"open"}'::jsonb;`;
  const failure=name==='comment_staff_delete'?`if p_reason='fail-after-write' then raise exception 'synthetic_action_failure';end if;`:'';
  await db.exec(`create function public.${rpc}(${params}) returns ${result} language plpgsql security definer set search_path='' as $$begin
    if not public.has_capability('original-guard') then raise exception using errcode='42501',message='original_guard';end if;
    insert into public.fixture_changes values('${name}',auth.uid());${failure}${answer}end$$;`);
 }
 await db.exec(migration);await db.exec(`set role authenticated;select set_config('test.uid','${A}',false)`);
 return db;
}
async function execute(db,id,name,args) {return (await db.query('select public.staff_queue_execute($1,$2,$3) receipt',[id,name,args])).rows[0].receipt;}
async function owner(db,sql) {await db.exec('reset role');try{return await db.exec(sql);}finally{await db.exec('set role authenticated');}}

test('all reviewed queued signatures execute once, preserve results and return durable same-payload receipts',async()=>{
 const db=await fixture();try{
  for(const [index,[name,,,args]] of cases.entries()){
   const id=`operation-${index}`;
   const first=await execute(db,id,name,args);assert.equal(first.ok,true);assert.equal(first.replayed,false);
   const replay=await execute(db,id,name,args);assert.equal(replay.replayed,true);assert.deepEqual(replay.result,name==='support.reply'?{saved:true}:first.result);
   const status=(await db.query('select public.staff_queue_receipt($1) s',[id])).rows[0].s;
   assert.equal(status.found,true);assert.equal(status.name,name);assert.ok(status.completedAt);
   assert.equal(status.arguments,undefined);assert.equal(status.result,undefined);assert.doesNotMatch(JSON.stringify(status),/private@example|Synthetic private/);
  }
  await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from fixture_changes')).rows[0].n,cases.length);
  assert.doesNotMatch(JSON.stringify((await db.query('select * from staff_queue_receipts')).rows),/private@example|Synthetic private/,'receipts do not duplicate support contacts or decision bodies');
 }finally{await db.close();}
});
test('receipt and action roll back together, while ID/payload/action conflicts never execute',async()=>{
 const db=await fixture();try{
  const args={p_comment_id:TARGET,p_reason:'fail-after-write'};
  await assert.rejects(execute(db,'failure','comment_staff_delete',args),/synthetic_action_failure/);
  await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from fixture_changes')).rows[0].n,0);assert.equal((await db.query('select count(*)::int n from staff_queue_receipts')).rows[0].n,0);await db.exec('set role authenticated');
  await execute(db,'same','comment_staff_delete',{...args,p_reason:'Reviewed'});
  await assert.rejects(execute(db,'same','comment_staff_delete',{...args,p_reason:'Changed body'}),/queue_operation_conflict/);
  await assert.rejects(execute(db,'same','staff_decide_appeal',cases[2][3]),/queue_operation_conflict/);
  await owner(db,`delete from fixture_changes`);
  assert.equal((await execute(db,'same','comment_staff_delete',{...args,p_reason:'Reviewed'})).replayed,true,'committed receipt survives separately changed target state');
 }finally{await db.close();}
});
test('receipt lookup and execution are account-bound and never allow arbitrary RPCs or table access',async()=>{
 const db=await fixture();try{
  await execute(db,'owned','support.reply',cases[10][3]);
  await db.exec(`select set_config('test.uid','${B}',false)`);
  assert.deepEqual((await db.query("select public.staff_queue_receipt('owned') s")).rows[0].s,{found:false});
  assert.equal((await execute(db,'owned','support.reply',cases[10][3])).replayed,false,'another account cannot replay or access the first account receipt');
  for(const sql of ['select * from staff_queue_receipts',"delete from staff_queue_receipts","select public.staff_queue_allowed('support.reply')"]){await assert.rejects(db.query(sql),e=>e.code==='42501');}
  await assert.rejects(execute(db,'evil','admin_danger_wipe_content',{}),e=>e.code==='42501');
  await db.exec('reset role;set role anon');await assert.rejects(execute(db,'anon','support.reply',cases[10][3]),e=>e.code==='42501');
  await assert.rejects(db.query("select public.staff_queue_receipt('owned')"),e=>e.code==='42501');
 }finally{await db.close();}
});
test('replays and status reads require current verification, staff status and capabilities',async()=>{
 const db=await fixture();try{
  await execute(db,'owned','support.reply',cases[10][3]);
  for(const [disable,restore] of [
   ["update fixture_capability set allowed=false","update fixture_capability set allowed=true"],
   [`update staff_profiles set is_active=false where user_id='${A}'`,`update staff_profiles set is_active=true where user_id='${A}'`],
   [`update staff_profiles set must_change_password=true where user_id='${A}'`,`update staff_profiles set must_change_password=false where user_id='${A}'`],
   [`update auth.users set email_confirmed_at=null where id='${A}'`,`update auth.users set email_confirmed_at=now() where id='${A}'`],
  ]){
   await owner(db,disable);await assert.rejects(execute(db,'owned','support.reply',cases[10][3]),e=>e.code==='42501');
   await assert.rejects(db.query("select public.staff_queue_receipt('owned')"),e=>e.code==='42501');await owner(db,restore);
  }
 }finally{await db.close();}
});
test('bounded scalar payloads, valid IDs, no broadcasts and daily admission without deleting receipts',async()=>{
 const db=await fixture();try{
  for(const [id,name,args] of [['bad/id','support.reply',{}],['nested','support.reply',{p_body:{x:'private'}}],['oversized','support.reply',{p_body:'á'.repeat(20000)}],['unknown','support.reply',{service_role:'no'}],['broadcast','admin_member_message',{p_title:'Fixture',p_body:'Fixture',p_user_id:null}]]){
   await assert.rejects(execute(db,id,name,args),e=>e.code==='22023');
  }
  await execute(db,'admitted','support.reply',cases[10][3]);
  await owner(db,`insert into staff_queue_receipts(actor_id,operation_id,action_name,arguments_digest,completed_at) select '${A}', 'capacity-'||i,'support.reply',sha256(convert_to('{}','UTF8')),now() from generate_series(1,499) i`);
  await assert.rejects(execute(db,'over-capacity','support.reply',cases[10][3]),/queue_daily_capacity/);
  assert.equal((await execute(db,'admitted','support.reply',cases[10][3])).replayed,true,'capacity never blocks reconciliation of an existing receipt');
 }finally{await db.close();}
});
