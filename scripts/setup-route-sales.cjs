// Additive database setup; all schedules remain OFF until live preview passes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {Client}=require('pg');
process.loadEnvFile('.env.local');
const dir='output/route-sales',worker='zono-route-sales',account='b6174428e949acf36731604b99f1a5a1';
fs.mkdirSync(dir,{recursive:true});
async function cf(endpoint,method='GET',body){
 let token=process.env.CLOUDFLARE_API_TOKEN;
 if(!token&&process.env.APPDATA){
  const config=fs.readFileSync(path.join(process.env.APPDATA,'xdg.config/.wrangler/config/default.toml'),'utf8');
  token=config.match(/oauth_token\s*=\s*"([^"]+)"/)?.[1];
 }
 if(!token)throw Error('Falta sesión Cloudflare o CLOUDFLARE_API_TOKEN');
 const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${endpoint}`,{method,headers:{Authorization:'Bearer '+token,...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
 const d=await r.json();if(!d.success)throw Error('Cloudflare HTTP '+r.status);return d.result;
}
function control(){const f=dir+'/control-token';if(!fs.existsSync(f))fs.writeFileSync(f,crypto.randomBytes(32).toString('hex'));return fs.readFileSync(f,'utf8').trim();}
async function database(apply){
 const db=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:10000});await db.connect();
 try{
  await db.query('begin');await db.query("set local lock_timeout='3s'");
  for(const file of ['database/db_migration_20261104_route_sales.sql','database/db_migration_20261104_route_sale_numbering.sql','database/db_migration_20261205_route_sales_sources.sql','database/db_migration_20261221_zticket_integration.sql']){
   const sql=fs.readFileSync(file,'utf8').replace(/^begin;\s*/,'').replace(/commit;\s*$/,'');
   await db.query(sql);
  }
  await db.query(`insert into route_sales_sources(seller_id,seller_name,whaticket_user_id,detect_from,scanned_through)
    select seller_id,seller_name,whaticket_user_id,now(),now() from route_sales_config where whaticket_user_id is not null
    on conflict(seller_id) do nothing`);
  if(apply){await db.query('commit');console.log('Registro de avisos instalado; se conserva la activación existente.');return;}
  const assert=require('node:assert/strict');
  const key='test:'+crypto.randomUUID();const claim=async k=>(await db.query('select claim_route_sales_run($1) id',[k])).rows[0].id;
  const id=await claim(key);assert.ok(id);assert.equal(await claim(key+':other'),null);await db.query("update route_sales_runs set status='completed' where id=$1",[id]);assert.equal(await claim(key),null);
  const row=(await db.query("insert into route_sales(source,source_key,seller_name,summary,locality,date_label,status) values('manual',$1,'Prueba','Termo 50','Cañuelas','05/11','pending') returning id",[key])).rows[0];
  assert.equal((await db.query('select * from claim_route_sale_notice($1)',[row.id])).rows.length,1);
  assert.equal((await db.query('select * from claim_route_sale_notice($1)',[row.id])).rows.length,0);
  await db.query("update route_sales set delivery_started_at=now()-interval '11 minutes' where id=$1",[row.id]);
  assert.equal((await db.query('select * from claim_route_sale_notice($1)',[row.id])).rows.length,0);
  assert.equal((await db.query('select delivery_state from route_sales where id=$1',[row.id])).rows[0].delivery_state,'uncertain');
  const number=(await db.query('select notice_number from route_sales where id=$1',[row.id])).rows[0].notice_number;
  assert.ok(number>0);
  await db.query("update route_sales set status='loaded',delivery_state='idle' where id=$1",[row.id]);
  await db.query('select assign_route_sale_number($1)',[row.id]);
  assert.equal((await db.query('select notice_number from route_sales where id=$1',[row.id])).rows[0].notice_number,number);
  const next=(await db.query("insert into route_sales(source,source_key,seller_name,summary,locality,date_label,status) values('manual',$1,'Prueba','Termo 50','Localidad de prueba','A coordinar','pending') returning id",[key+':next'])).rows[0];
  await db.query('select assign_route_sale_number($1)',[next.id]);
  assert.equal((await db.query('select notice_number from route_sales where id=$1',[next.id])).rows[0].notice_number,number+1);
  const review=(await db.query("insert into route_sales(source,source_key,seller_name,summary,locality,date_label,status) values('manual',$1,'Prueba','Termo 50','Localidad de prueba','A coordinar','review') returning id",[key+':review'])).rows[0];
  await db.query('select assign_route_sale_number($1)',[review.id]);
  assert.equal((await db.query('select notice_number from route_sales where id=$1',[review.id])).rows[0].notice_number,null);
  assert.equal((await db.query("select has_table_privilege('anon','route_sales','select') allowed")).rows[0].allowed,false);
  assert.equal((await db.query("select has_function_privilege('authenticated','claim_route_sales_run(text)','execute') allowed")).rows[0].allowed,false);
  await db.query('rollback');console.log('PASS SQL: ejecución única, exclusión, envío incierto sin duplicación, numeración correlativa estable al cargar ERP y permisos; rollback completo.');
 }catch(e){await db.query('rollback');throw e;}finally{await db.end();}
}
async function main(){
 const mode=process.argv[2];if(['check-db','apply-db'].includes(mode))return database(mode==='apply-db');
 if(mode==='verify-repository'){
  const p=await cf('/pages/projects/zono-erp');
  const env=p.deployment_configs?.production?.env_vars||{};
  console.log(JSON.stringify({project:p.name,productionBranch:p.production_branch,telegramConfigured:!!env.LOGISTICS_TELEGRAM_BOT_TOKEN,source:p.source?.config&&{owner:p.source.config.owner,repo_name:p.source.config.repo_name,production_branch:p.source.config.production_branch}}));return;
 }
 const {CRONS}=await import('../workers/route-sales/core.mjs');
 if(mode==='preflight'){
  const w=await fetch('https://api.whaticket.com/api/v1/me',{headers:{Authorization:'Bearer '+process.env.WHATICKET_AUDIT_TOKEN}});
  const z=process.env.ZTICKET_INTEGRATION_TOKEN
   ? await fetch(String(process.env.ZTICKET_BASE_URL||'https://zticket.zono.com.ar').replace(/\/+$/,'')+'/integration/v1/health',{headers:{Authorization:'Bearer '+process.env.ZTICKET_INTEGRATION_TOKEN}})
   : null;
  const o=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'gpt-4.1',store:false,input:'Return only OK.',max_output_tokens:16})});
  const result={checkedAt:new Date().toISOString(),whaticket:w.status,zticket:z?z.status:null,openai:o.status,ready:w.ok&&(!z||z.ok)&&o.ok};
  fs.writeFileSync(dir+'/preflight.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
  if(!result.ready)throw Error('No activar: APIs sin acceso');
  const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();try{
   const current=(await db.query('select whaticket_user_id from route_sales_config where id=true')).rows[0];
   const userId=process.env.WHATICKET_SELLER_USER_ID||current?.whaticket_user_id;if(!userId)throw Error('Se debe configurar WHATICKET_SELLER_USER_ID');
   await db.query(`with primary_source as (
     update route_sales_config set whaticket_user_id=$1,model='gpt-4.1' where id=true
     returning seller_id,seller_name,whaticket_user_id
    ) insert into route_sales_sources(seller_id,seller_name,whaticket_user_id,detect_from,scanned_through)
      select seller_id,seller_name,whaticket_user_id,now(),now() from primary_source
      on conflict(seller_id) do update set seller_name=excluded.seller_name,whaticket_user_id=excluded.whaticket_user_id`,[userId]);
  }finally{await db.end();}return;
 }
 const endpoint='/workers/scripts/'+worker;
 if(mode==='deploy'){
  const preflight=JSON.parse(fs.readFileSync(dir+'/preflight.json'));if(!preflight.ready||Date.now()-Date.parse(preflight.checkedAt)>3600000)throw Error('Falta preflight vigente');
  require('node:child_process').execFileSync(process.execPath,['--test','tests/route-sales.test.cjs'],{stdio:'inherit'});
  const db=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:10000});await db.connect();
  try{
   const {rows}=await db.query('select seller_name from route_sales_sources where enabled');
   const primary=(await db.query('select seller_name from route_sales_config where id=true')).rows[0]?.seller_name;
   if(!rows.some(row=>row.seller_name===primary))throw Error('La cuenta principal todavía no está habilitada para esta versión');
  }finally{await db.end();}
  const bindings=[{name:'SUPABASE_URL',type:'plain_text',text:process.env.NEXT_PUBLIC_SUPABASE_URL},{name:'ROUTE_SALES_UNSENT_FROM',type:'plain_text',text:'2026-12-03T03:00:00Z'},...(process.env.ZTICKET_INTEGRATION_TOKEN?[{name:'ZTICKET_BASE_URL',type:'plain_text',text:process.env.ZTICKET_BASE_URL||'https://zticket.zono.com.ar'}]:[])];
  const form=new FormData();
  form.set('metadata',new Blob([JSON.stringify({main_module:'index.mjs',compatibility_date:'2026-11-04',observability:{enabled:true},limits:{cpu_ms:300000},keep_bindings:['secret_text'],bindings})],{type:'application/json'}));
  for(const mod of ['index.mjs','core.mjs','interpret.mjs']){
   form.set(mod,new Blob([fs.readFileSync('workers/route-sales/'+mod,'utf8')],{type:'application/javascript+module'}),mod);
  }
  await cf(endpoint,'PUT',form);
  if(process.env.ZTICKET_INTEGRATION_TOKEN){
   await cf(endpoint+'/secrets','PUT',{name:'ZTICKET_INTEGRATION_TOKEN',type:'secret_text',text:process.env.ZTICKET_INTEGRATION_TOKEN});
  }
  const sub=await cf('/workers/subdomain');await cf(endpoint+'/subdomain','POST',{enabled:true,previews_enabled:false});
  const deployment={url:`https://${worker}.${sub.subdomain}.workers.dev`,at:new Date().toISOString()};fs.writeFileSync(dir+'/deployment.json',JSON.stringify(deployment,null,2));console.log(JSON.stringify(deployment));return;
 }
 if(mode==='activate'){
  const preview=JSON.parse(fs.readFileSync(dir+'/preview.json'));
  if(!preview.success)throw Error('Falta vista previa real exitosa');
  if(!fs.existsSync(dir+'/bootstrap.json')||!fs.existsSync(dir+'/erp-release-verified.json'))throw Error('Falta importar avisos históricos y verificar despliegue ERP');
  const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();try{await db.query('update route_sales_config set enabled=true where id=true');await cf(endpoint+'/schedules','PUT',CRONS.map(cron=>({cron})));}catch(e){await db.query('update route_sales_config set enabled=false where id=true');throw e;}finally{await db.end();}console.log('Horarios activados');return;
 }
 if(!['status','preview','run'].includes(mode))throw Error('Modo inválido');
 const deployment=JSON.parse(fs.readFileSync(dir+'/deployment.json'));const response=await fetch(deployment.url+'/'+mode,{method:mode==='status'?'GET':'POST',headers:{Authorization:'Bearer '+control()},signal:AbortSignal.timeout(13*60000)});
 const result=await response.json();fs.writeFileSync(dir+'/'+mode+'.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(!response.ok)throw Error('Worker HTTP '+response.status);
 if(mode==='status')console.log(JSON.stringify({installedSchedules:await cf(endpoint+'/schedules')}));
}
main().catch(e=>{console.error(e.code||e.message);process.exitCode=1});
