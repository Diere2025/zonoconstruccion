const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),ts=require('typescript'),assert=require('node:assert/strict');
function load(file,imports={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,process:{env:{}},Date,Number,String,JSON,AbortSignal,Error,console:{warn(){},error(){}},require:n=>imports[n]||{}});return exports;}
const m=load('src/lib/support/telegram.ts');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const job={id:id(1),ticket_id:id(2),ticket_number:5192,title:'No podemos crear la rendición',creator_name:'Carolina Ibarra',priority:'high',status:'new',chat_id:'-123',attempts:1,claim_token:id(3)};
const payload=m.supportTelegramMessage(job);assert(payload.text.includes('INC-005192'));assert(payload.text.includes('Carolina Ibarra'));assert(payload.text.includes('🟠 Alta'));assert(payload.text.includes('Estado: 🕒 Pendiente'));assert.equal(payload.message_id,undefined);assert.equal(payload.reply_markup.inline_keyboard[0][0].url,'https://erp.zono.com.ar/incidencias/'+id(2));assert(!payload.parse_mode);
for(const [priority,label] of Object.entries({low:'Baja',medium:'Media',high:'Alta',critical:'Crítica'}))assert(m.supportTelegramMessage({...job,priority}).text.includes(label));
for(const [status,label] of Object.entries({new:'🕒 Pendiente',in_progress:'🔧 En atención',waiting_requester:'💬 Esperando respuesta',waiting_validation:'👀 En revisión por quien la generó',closed:'✅ Cerrada',cancelled:'⛔ Cancelada'}))assert(m.supportTelegramMessage({...job,status}).text.includes(`Estado: ${label}`));
const editPayload=m.supportTelegramMessage({...job,status:'waiting_validation',telegram_message_id:987});assert.equal(editPayload.message_id,987);assert(editPayload.text.includes('En revisión por quien la generó'));
assert.throws(()=>m.supportTelegramMessage({...job,ticket_id:'https://other.invalid'}),/inválida/);
function senderDb(item=job){const patches=[];let claimed=false;return {patches,rpc:async(name,input)=>{assert.equal(name,'support_claim_telegram_jobs');assert.equal(input.p_ticket,item.ticket_id);if(claimed)return {data:[]};claimed=true;return {data:[item]}},from(table){assert.equal(table,'support_telegram_jobs');const q={update(p){patches.push(p);return q},eq(){return q},then(resolve){return Promise.resolve({error:null}).then(resolve)}};return q}};}
(async()=>{
 let candidate=null;
 const discovery={from:table=>{assert.equal(table,'support_telegram_candidates');return {upsert:async row=>{candidate=row;return {error:null}}}}};
 assert.equal(await m.captureSupportTelegramGroup({message:{text:'/incidencias',chat:{id:-123,title:'Incidencias',type:'group'}}},discovery),true);assert.equal(candidate.chat_id,'-123');assert(!('enabled' in candidate));
 candidate=null;assert.equal(await m.captureSupportTelegramGroup({message:{text:'/incidencias',chat:{id:-123,title:'Otro grupo',type:'group'}}},discovery),false);assert.equal(candidate,null);
 assert.equal(await m.captureSupportTelegramGroup({message:{text:'saldo',chat:{id:-123,title:'Incidencias',type:'group'}}},discovery),false);
 // /pendientes command formatting & chat authorization
 const emptyChunks=m.formatPendingSupportTelegramMessages([]);
 assert.equal(emptyChunks.length,1);assert(emptyChunks[0].includes('No hay incidencias pendientes'));
 const listChunks=m.formatPendingSupportTelegramMessages([
  {id:id(30),number:5502,title:'Error en <Tesorería> & Socios',priority:'medium',status:'new'},
  {id:id(31),number:5501,title:'Revisar saldo',priority:'high',status:'waiting_validation'},
 ]);
 assert.equal(listChunks.length,1);
 assert(listChunks[0].includes('Incidencias pendientes (1)'));
 assert(listChunks[0].includes('https://erp.zono.com.ar/incidencias/'+id(30)));
 assert(listChunks[0].includes('Error en &lt;Tesorería&gt; &amp; Socios'));
 assert(listChunks[0].includes('En revisión / Esperando respuesta (1)'));
 assert(listChunks[0].includes('https://erp.zono.com.ar/incidencias/'+id(31)));
 let sentPendingBody=null;
 const cmdDb=(chatId='-123',enabled=true)=>({
  from(table){assert.equal(table,'support_telegram_settings');return {select(){return {eq(){return {maybeSingle:async()=>({data:{enabled,chat_id:chatId},error:null})}}}}};},
  rpc:async name=>{assert.equal(name,'support_telegram_pending_incidents');return {data:[{id:id(30),number:5502,title:'Test pendiente',priority:'high',status:'new'}],error:null};}
 });
 assert.equal(await m.handleSupportTelegramCommand({message:{text:'/pendientes',chat:{id:-999},message_id:77}},{db:cmdDb('-123',true),token:'fixture',fetcher:async()=>{throw Error('must not send to wrong chat')}}),false);
 assert.equal(await m.handleSupportTelegramCommand({message:{text:'/pendientes@ModificacionesZono_Bot',chat:{id:-123},message_id:77}},{db:cmdDb('-123',true),token:'fixture',fetcher:async(url,options)=>{assert(url.endsWith('/sendMessage'));sentPendingBody=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,result:{message_id:999}})}}}),true);
 assert.equal(sentPendingBody.chat_id,'-123');assert.equal(sentPendingBody.reply_to_message_id,77);assert.equal(sentPendingBody.parse_mode,'HTML');assert(sentPendingBody.text.includes('INC-005502'));assert(sentPendingBody.text.includes('https://erp.zono.com.ar/incidencias/'+id(30)));
 let requests=0;const db=senderDb(),fetcher=async(url,options)=>{requests++;assert(url.endsWith('/sendMessage'));assert.equal(JSON.parse(options.body).chat_id,'-123');return {ok:true,json:async()=>({ok:true,result:{message_id:123}})}};
 assert.equal((await m.dispatchSupportTelegram(job.ticket_id,{db,fetcher,token:'fixture'})).sent,1);await m.dispatchSupportTelegram(job.ticket_id,{db,fetcher,token:'fixture'});assert.equal(requests,1);assert.equal(db.patches[0].state,'sent');
 const editJob={...job,status:'closed',telegram_message_id:123};
 const edited=senderDb(editJob);
 let editUrl='',editBody=null;
 assert.equal((await m.dispatchSupportTelegram(editJob.ticket_id,{db:edited,token:'fixture',fetcher:async(url,options)=>{editUrl=url;editBody=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,result:{message_id:123}})}}})).sent,1);
 assert(editUrl.endsWith('/editMessageText'));assert.equal(editBody.message_id,123);assert(editBody.text.includes('✅ Cerrada'));assert.equal(edited.patches[0].state,'sent');
 const notModified=senderDb(editJob);
 assert.equal((await m.dispatchSupportTelegram(editJob.ticket_id,{db:notModified,token:'fixture',fetcher:async()=>({ok:false,status:400,json:async()=>({ok:false,error_code:400,description:'Bad Request: message is not modified'})})})).sent,1);
 assert.equal(notModified.patches[0].state,'sent');
 const goneEdit=senderDb(editJob);
 assert.equal((await m.dispatchSupportTelegram(editJob.ticket_id,{db:goneEdit,token:'fixture',fetcher:async()=>({ok:false,status:400,json:async()=>({ok:false,error_code:400,description:'Bad Request: message to edit not found'})})})).failed,1);
 assert.equal(goneEdit.patches[0].state,'error');assert.equal(goneEdit.patches[0].attempts,5);
 const lostEdit=senderDb(editJob);
 assert.equal((await m.dispatchSupportTelegram(editJob.ticket_id,{db:lostEdit,token:'fixture',fetcher:async()=>{throw Error('network glitch with secret')}})).failed,1);
 assert.equal(lostEdit.patches[0].state,'error');assert(!JSON.stringify(lostEdit.patches).includes('secret'));
 const failed=senderDb();await m.dispatchSupportTelegram(job.ticket_id,{db:failed,token:'fixture',fetcher:async()=>({ok:false,status:429,json:async()=>({ok:false,error_code:429,description:'secret must not be stored',parameters:{retry_after:45}})})});assert.equal(failed.patches[0].state,'error');assert(!JSON.stringify(failed.patches).includes('secret'));
 const lost=senderDb();await m.dispatchSupportTelegram(job.ticket_id,{db:lost,token:'fixture',fetcher:async()=>{throw Error('fixture token in network error')}});assert.equal(lost.patches[0].state,'unknown');assert(!JSON.stringify(lost.patches).includes('fixture'));
 assert.equal((await m.dispatchSupportTelegram()).configured,false);
 let notify=0,saveError=false,sendError=false;
 const route=load('src/app/api/support/[...path]/route.ts',{
  '@/lib/support/server':{authorize:async()=>({db:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{id:job.ticket_id},error:null})})})}),rpc:async()=>({data:{id:job.ticket_id},error:saveError?Error('save failed'):null})},user:{id:id(4)}}),body:async()=>({action:'close_admin'}),json:(data,status=200)=>({data,status})},
  '@/lib/support/validation':{SupportError:class extends Error{},object:v=>v,uuid:v=>v,operation:()=>({key:id(5),version:1,data:{}}),databaseError:e=>{if(e)throw e}},
  '@/lib/support/telegram':{dispatchSupportTelegram:async ticket=>{notify++;assert.equal(ticket,job.ticket_id);if(sendError)throw Error('telegram failure')}}
 });
 const req={method:'POST',nextUrl:{searchParams:new URLSearchParams(),pathname:'/api/support/tickets'}},ctx={params:Promise.resolve({path:['tickets']})};
 assert.equal((await route.POST(req,ctx)).status,201);assert.equal(notify,1);sendError=true;assert.equal((await route.POST(req,ctx)).status,201);saveError=true;assert.equal((await route.POST(req,ctx)).status,503);assert.equal(notify,2);
 saveError=false;sendError=false;
 const actionReq={method:'POST',nextUrl:{searchParams:new URLSearchParams(),pathname:'/api/support/tickets/'+job.ticket_id+'/actions'}},actionCtx={params:Promise.resolve({path:['tickets',job.ticket_id,'actions']})};
 assert.equal((await route.POST(actionReq,actionCtx)).status,200);assert.equal(notify,3);sendError=true;assert.equal((await route.POST(actionReq,actionCtx)).status,200);assert.equal(notify,4);
 const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[path.resolve('.codex-tmp/supplier-account-check')]})),sql=new PGlite();
 try{
  await sql.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create table sellers(id uuid primary key,full_name text);create table support_profiles(user_id uuid primary key,seller_id uuid);
   create table support_tickets(id uuid primary key,number bigint,created_by uuid,assignee_id uuid,sector_id uuid,title text,priority text,status text default 'new',workflow text,created_at timestamptz default now());
   create or replace function public.support_notification_subscribed(p_user uuid,p_creator uuid,p_assignee uuid,p_sector uuid) returns boolean language sql as $$ select true $$;
   insert into sellers values('${id(10)}','Carolina Ibarra');insert into support_profiles values('${id(11)}','${id(10)}');`);
  const migration=fs.readFileSync('database/db_migration_v235_support_telegram.sql','utf8');await sql.exec(migration);await sql.exec(migration);
  const statusMigration=fs.readFileSync('database/db_migration_v292_support_telegram_status_sync.sql','utf8');await sql.exec(statusMigration);await sql.exec(statusMigration);
  const pendingMigration=fs.readFileSync('database/db_migration_v293_support_telegram_pending_command.sql','utf8');await sql.exec(pendingMigration);await sql.exec(pendingMigration);
  const skipClosedMigration=fs.readFileSync('database/db_migration_v295_support_telegram_skip_closed_unsent.sql','utf8');await sql.exec(skipClosedMigration);await sql.exec(skipClosedMigration);
  const create=async(n,workflow='incident',status='new')=>sql.query('insert into support_tickets(id,number,created_by,assignee_id,sector_id,title,priority,status,workflow,created_at) values($1,$2,$3,null,null,$4,$5,$6,$7,now())',[id(n),n,id(11),'Ticket de prueba','critical',status,workflow]);
  await create(20);assert.equal((await sql.query('select * from support_telegram_jobs')).rows.length,0);
  await sql.exec("update support_telegram_settings set enabled=true,chat_id='-123' where id");await create(21);await create(22,'shipping');
  let jobs=(await sql.query('select * from support_telegram_jobs')).rows;assert.equal(jobs.length,1);assert.equal(jobs[0].creator_name,'Carolina Ibarra');assert.equal(jobs[0].priority,'critical');assert.equal(jobs[0].status,'new');
  await sql.exec(`update support_tickets set title='Modificado',status='in_progress' where id='${id(21)}'`);
  jobs=(await sql.query('select * from support_telegram_jobs')).rows;assert.equal(jobs.length,1);assert.equal(jobs[0].title,'Modificado');assert.equal(jobs[0].status,'in_progress');
  let claimed=(await sql.query('select * from support_claim_telegram_jobs($1,1)',[id(21)])).rows;assert.equal(claimed.length,1);assert.equal(claimed[0].attempts,1);assert.equal((await sql.query('select * from support_claim_telegram_jobs($1,1)',[id(21)])).rows.length,0);
  await sql.exec("update support_telegram_jobs set claimed_at=now()-interval '3 minutes'");await sql.query('select * from support_claim_telegram_jobs()');assert.equal((await sql.query('select state from support_telegram_jobs')).rows[0].state,'unknown');
  // Simulate a sent Telegram message and verify status transitions re-queue editMessageText
  await sql.exec(`update support_telegram_jobs set state='sent',telegram_message_id=555,attempts=1 where ticket_id='${id(21)}'`);
  await sql.exec(`update support_tickets set status='waiting_validation' where id='${id(21)}'`);
  let updatedJob=(await sql.query(`select state,status,attempts,telegram_message_id,claim_token from support_telegram_jobs where ticket_id='${id(21)}'`)).rows[0];
  assert.equal(updatedJob.state,'pending');assert.equal(updatedJob.status,'waiting_validation');assert.equal(updatedJob.attempts,0);assert.equal(updatedJob.claim_token,null);
  claimed=(await sql.query('select * from support_claim_telegram_jobs($1,1)',[id(21)])).rows;assert.equal(claimed.length,1);assert.equal(claimed[0].status,'waiting_validation');assert.equal(Number(claimed[0].telegram_message_id),555);
  // Stuck edit transitions to retryable error instead of unknown
  await sql.exec(`update support_telegram_jobs set claimed_at=now()-interval '3 minutes' where ticket_id='${id(21)}'`);
  claimed=(await sql.query('select * from support_claim_telegram_jobs($1,1)',[id(21)])).rows;assert.equal(claimed.length,1);assert.equal(claimed[0].attempts,2);
  await sql.exec(`update support_telegram_jobs set state='sent' where ticket_id='${id(21)}'`);
  await create(23);await sql.exec("update support_telegram_jobs set state='error',next_attempt_at=now()+interval '1 hour' where state='pending'");assert.equal((await sql.query('select * from support_claim_telegram_jobs()')).rows.length,0);
  await sql.exec("update support_telegram_jobs set next_attempt_at=now()-interval '1 second' where state='error'");assert.equal((await sql.query('select * from support_claim_telegram_jobs()')).rows.length,1);
  // Closing a never-sent ticket skips Telegram delivery instead of sending a late closed alert; reopening restores it
  await create(25,'incident','closed');assert.equal((await sql.query('select * from support_telegram_jobs where ticket_id=$1',[id(25)])).rows.length,0);
  await create(26);
  await sql.exec(`update support_tickets set status='closed' where id='${id(26)}'`);
  let skippedJob=(await sql.query('select state,status,telegram_message_id from support_telegram_jobs where ticket_id=$1',[id(26)])).rows[0];
  assert.equal(skippedJob.state,'skipped');assert.equal(skippedJob.status,'closed');assert.equal(skippedJob.telegram_message_id,null);
  assert.equal((await sql.query('select * from support_claim_telegram_jobs($1,1)',[id(26)])).rows.length,0);
  await sql.exec(`update support_tickets set status='in_progress' where id='${id(26)}'`);
  assert.equal((await sql.query('select * from support_claim_telegram_jobs($1,1)',[id(26)])).rows.length,1);
  // Closing an already-sent ticket still queues editMessageText
  await sql.exec(`update support_tickets set status='closed' where id='${id(21)}'`);
  assert.equal((await sql.query('select * from support_claim_telegram_jobs($1,1)',[id(21)])).rows.length,1);
  await sql.exec(`update support_telegram_jobs set state='sent' where ticket_id='${id(21)}'`);
  await sql.exec(`update support_tickets set status='waiting_validation' where id='${id(21)}'`);
  for(const role of ['anon','authenticated']){const permissions=(await sql.query(`select has_table_privilege('${role}','support_telegram_jobs','select') r,has_function_privilege('${role}','support_claim_telegram_jobs(uuid,integer)','execute') x,has_function_privilege('${role}','support_telegram_pending_incidents()','execute') p`)).rows[0];assert.equal(permissions.r,false);assert.equal(permissions.x,false);assert.equal(permissions.p,false);}
  const pendingRows=(await sql.query('select number,status from support_telegram_pending_incidents()')).rows;
  assert(pendingRows.some(r=>Number(r.number)===21&&r.status==='waiting_validation'));
  assert(!pendingRows.some(r=>Number(r.number)===22));
  await sql.exec('begin');await create(24);await sql.exec('rollback');assert.equal((await sql.query('select * from support_telegram_jobs where ticket_id=$1',[id(24)])).rows.length,0);
 }finally{await sql.close()}
 console.log('PASS support Telegram: creator/priority/status/link, create & action handlers nonblocking, editMessageText sync, durable queue, incident-only, retries and atomic claims, ambiguous sends held, private jobs and rollback.');
})().catch(e=>{console.error(e);process.exitCode=1});
