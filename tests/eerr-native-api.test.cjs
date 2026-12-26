const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,require){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require,Request,Response,URL,Intl,Date,Set,Map,Number,Object,Array,Error});return exports;}
const model=load('src/lib/eerrNative/model.ts');
const exchangeModel=load('src/lib/eerrNative/exchanges.ts');
function api({denied=null,rpcError=null,missing=false,exclusions=[],orders=[],costDetails=[],now,fixtures={}}={}){
 const trace=[];
 let reads=0,writes=0;const db={auth:{getUser:async()=>({data:{user:{id:'actor'}}})},rpc:async(name,params)=>{writes++;trace.push({rpc:name,params});return {data:{version:1},error:rpcError};},from:table=>{
  reads++;const result=table==='eerr_monthly_provisions'?{data:fixtures.eerr_monthly_provisions??null,error:missing?{code:'42P01'}:null}:{data:fixtures[table]??[],error:null};
  const q={then:(resolve,reject)=>Promise.resolve(result).then(resolve,reject)};for(const method of ['select','eq','gte','lt','lte','order','range','in','maybeSingle'])q[method]=(...args)=>{trace.push({table,method,args});return q;};return q;
 }};
 const route=load('src/app/api/admin/finanzas/eerr-native/route.ts',name=>{
  if(name==='next/server')return {NextResponse:{json:(body,init)=>Response.json(body,init)}};
  if(name.includes('financeAdminAccess'))return {requireFinanceAdmin:async()=>denied};
  if(name.includes('costs/server'))return {costDatabase:()=>db};
  if(name.includes('rentabilidad-diaria'))return {GET:async request=>{trace.push({marginUrl:request.url});return Response.json({orders,costDetails,exclusions});}};
  if(name.includes('partnerReporting'))return {partnerAssignments:async()=>new Map()};
  if(name.includes('readBatches'))return {readBatches:async(ids,read)=>{if(ids.length)await read(ids);}};
  if(name.includes('eerrNative/model'))return now ? {...model,localYesterday:()=>model.localYesterday(now)} : model;
  if(name.includes('eerrNative/exchanges'))return exchangeModel;
  if(name.endsWith('/advertising'))return {metaCostStart:'2026-10-01'};
  if(name.endsWith('/advertisingServer'))return {readAdvertising:async()=>undefined};
  throw new Error(name);
 });return {...route,reads:()=>reads,writes:()=>writes,trace};
}
const request=(body)=>new Request('https://erp.test/api/admin/finanzas/eerr-native?month=2026-10',{headers:{authorization:'Bearer test'},...(body?{method:'PUT',body:JSON.stringify(body)}:{})});
test('both native endpoints reject unauthorized access before database reads or writes',async()=>{const a=api({denied:{status:403,error:'Sin permiso'}});assert.equal((await a.GET(request())).status,403);assert.equal((await a.GET(new Request('https://erp.test/api/admin/finanzas/eerr-native?action=access',{headers:{authorization:'Bearer test'}}))).status,403);assert.equal((await a.PUT(request({}))).status,403);assert.equal(a.reads(),0);assert.equal(a.writes(),0);});
test('access check succeeds for authorized admins without database reads',async()=>{const a=api(),r=await a.GET(new Request('https://erp.test/api/admin/finanzas/eerr-native?action=access',{headers:{authorization:'Bearer test'}}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{success:true});assert.equal(a.reads(),0);});
test('missing schema permits read-only preview without silently enabling saving',async()=>{const a=api({missing:true}),r=await a.GET(request()),body=await r.json();assert.equal(r.status,200);assert.equal(body.canSave,false);assert.ok(body.migrationNotice);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(a.writes(),0);});
test('selected cutoff reaches delivery query and ledger cutoff inclusively',async()=>{const a=api(),req=new Request(request().url+'&until=2026-10-10'),response=await a.GET(req),body=await response.json();assert.equal(response.status,200);assert.equal(body.period.cutoff,'2026-10-10');assert.equal(body.days.length,10);const margin=new URL(a.trace.find(t=>t.marginUrl).marginUrl);assert.equal(margin.searchParams.get('from'),'2026-10-01');assert.equal(margin.searchParams.get('to'),'2026-10-10');assert.ok(a.trace.some(t=>t.table==='cash_transactions'&&t.method==='lt'&&t.args[1]==='2026-10-11T00:00:00-03:00'));});
test('report reads closed payroll, skips prior month payments and respects draft status',async()=>{
 const fixtures={
  cash_transactions:[{id:'cash1',created_at:'2026-10-02T15:00:00Z',movement_code:'P1',category:'Sueldos',amount:200,type:'egreso',currency:'ARS',business_unit:'ZONO'}],
  payroll_months:{closed:true,costs:{Sueldos:100000}},
  payroll_payments:[{id:'cash1',month:'2026-09',target:'person',payroll:true}],
 };
 const app=api({fixtures});
 const report=await (await app.GET(request())).json();
 assert.equal(report.totals.expenses,1000);
 assert.match(report.excludedMovements[0].reason,/09\/2026/);
 assert.ok(app.trace.some(item=>item.table==='payroll_payments'&&item.method==='eq'&&item.args[0]==='closed'&&item.args[1]===true));
 fixtures.payroll_months.closed=false;
 fixtures.payroll_payments=[];
 const draft=await (await app.GET(request())).json();
 assert.equal(draft.totals.expenses,200);
 assert.ok(draft.notices.some(text=>text.includes('borrador')));
});
test('invalid cutoff is rejected before database reads',async()=>{const a=api(),response=await a.GET(new Request(request().url+'&until=2026-11-01'));assert.equal(response.status,400);assert.equal(a.reads(),0);});
test('the report stops at yesterday in Buenos Aires and rejects today',async()=>{
 const a=api({now:new Date('2026-10-12T02:59:59Z')});
 const response=await a.GET(request());
 assert.equal(response.status,200);
 const body=await response.json();
 assert.equal(body.period.cutoff,'2026-10-10');
 const margin=new URL(a.trace.find(entry=>entry.marginUrl).marginUrl);
 assert.equal(margin.searchParams.get('to'),'2026-10-10');
 assert.ok(a.trace.some(entry=>entry.table==='cash_transactions'&&entry.method==='lt'&&entry.args[1]==='2026-10-11T00:00:00-03:00'));
 const reads=a.reads();
 const rejected=await a.GET(new Request(request().url+'&until=2026-10-11'));
 assert.equal(rejected.status,400);
 assert.match((await rejected.json()).error,/10\/10\/2026/);
 assert.equal(a.reads(),reads);
});
test('on the first local day of a month the previous month is available in full',async()=>{
 const a=api({now:new Date('2026-11-01T03:00:00Z')});
 const response=await a.GET(request());
 assert.equal(response.status,200);
 assert.equal((await response.json()).period.cutoff,'2026-10-31');
 assert.equal((await a.GET(new Request(request().url.replace('2026-10','2026-11')))).status,400);
});
test('upstream excluded deliveries block result and dates are localized',async()=>{const a=api({exclusions:[{code:'PED1',reason:'Conflicto 2026-10-01'}]}),body=await (await a.GET(request())).json();assert.equal(body.totals.result,null);assert.equal(body.status,'incomplete');assert.equal(body.issues[0].reason,'Conflicto 01/10/2026');});
test('intentional cancellation and ENC exclusions stay visible without blocking the result',async()=>{const a=api({exclusions:[{code:'ANULADO',reason:'Pedido anulado',affectsResult:false},{code:'ENC1',reason:'Encomienda',affectsResult:false}]}),body=await (await a.GET(request())).json();assert.equal(body.totals.result,0);assert.equal(body.issues.length,0);assert.equal(body.omittedOrders.length,2);});
test('invalid provision cannot reach RPC and stale writes produce conflict',async()=>{const a=api();assert.equal((await a.PUT(request({month:'2026-10',version:0,provisions:{Sueldos:{amount:-1,status:'estimated',note:'Prueba'}}}))).status,400);assert.equal(a.writes(),0);const stale=api({rpcError:{code:'40001',message:'Recargar'}});assert.equal((await stale.PUT(request({month:'2026-10',version:0,provisions:{}}))).status,409);});
test('linked Postventa exchange restores restocked product cost and reflects price difference in EERR API',async()=>{
 const a=api({
  orders:[{id:'ex-1',code:'CAMB1558',day:'2026-10-05',sales:0,freightCharged:0,surchargesCharged:0,cost:180000,knownCost:180000,exchange:true,status:'Cambio',lines:[{name:'Tanque 1000L',quantity:1}]}],
  costDetails:[{id:'prod-old',name:'Tanque 500L',material:110000}],
  fixtures:{
   customer_claims:[{id:'cl-1',claim_code:'REC0877',order_id:'orig-1',order_code:'JS26651',claim_category:'cambio_cliente',decision_type:'cambio',detail:'Cambio por capacidad mayor',return_exchange_id:'ret-1',exchange_order_id:'ex-1',exchange_order_code:'CAMB1558'}],
   returns_exchanges:[{id:'ret-1',order_id:'orig-1',claim_id:'cl-1',claim_code:'REC0877',type:'cambio',status:'Resuelto',refund_amount:180000,exchange_amount:260000,difference_amount:80000,resolution_message:'Cambio 500L por 1000L',created_at:'2026-10-05T14:00:00Z'}],
   return_items:[{id:'ri-1',return_id:'ret-1',product_id:'prod-old',quantity:1,unit_price:180000,restock_action:'reingreso_stock',fault_responsibility:'cliente',factory_disposition:null,responsible_name:''}],
   products:[{id:'prod-old',name:'Tanque 500L',cost_price:110000}],
  },
 });
 const res=await a.GET(request());
 assert.equal(res.status,200);
 const body=await res.json();
 assert.equal(body.totals.revenue,80000);
 assert.equal(body.totals.cmv,70000);
 assert.equal(body.totals.result,10000);
 assert.equal(body.issues.length,0);
 assert.equal(body.exchanges[0].effectiveStatus,'restocked');
 assert.equal(body.exchanges[0].restoredCost,110000);
 assert.equal(body.exchanges[0].context.claimCode,'REC0877');
});
test('historical CAMB without return_items surfaces delivery_detail, condition hint and supplier/brand suggestion',async()=>{
 const a=api({
  orders:[
   {id:'ex-cooper',code:'CAMB1542',day:'2026-10-10',sales:0,freightCharged:0,surchargesCharged:0,cost:160000,knownCost:160000,exchange:true,status:'Cambio',lines:[{name:'Cooper - Termotanque ELÉCTRICO 50L (TCE50) Sup/Inf',quantity:1}]},
   {id:'ex-aqua',code:'CAMB1540',day:'2026-10-11',sales:0,freightCharged:0,surchargesCharged:0,cost:120000,knownCost:120000,exchange:true,status:'Cambio',lines:[{name:'AquaFort - TRIC 600L Gris',quantity:1}]},
   {id:'ex-ret',code:'CAMB1547',day:'2026-10-14',sales:0,freightCharged:0,surchargesCharged:0,cost:90000,knownCost:90000,exchange:true,status:'Cambio',lines:[{name:'TF - Llave paso 20 mm',quantity:6}]},
  ],
  fixtures:{
   orders:[
    {id:'ex-cooper',delivery_detail:'01 - REC0868 - Retirar un Cooper - Termotanque ELÉCTRICO 50L (TCE50) Sup/Inf con falla',delivery_notes:null},
    {id:'ex-aqua',delivery_detail:'01 - REC0866 - Retirar un AquaFort - TRIC 600L Gris con falla',delivery_notes:null},
    {id:'ex-ret',delivery_detail:'01 - REC0871 - Retirar productos termofusion en perfecto estado y hacer la devolucion .LOS PRODUCTOS CARGADOS SON LOS QUE DEBE DEVOLVER EN PERFECTO ESTADO, NO LLEVEN NADA!',delivery_notes:null},
   ],
  },
 });
 const res=await a.GET(request());
 assert.equal(res.status,200);
 const body=await res.json();
 const cooper=body.exchanges.find(e=>e.code==='CAMB1542');
 assert.equal(cooper.context.claimCode,'REC0868');
 assert.equal(cooper.context.detailHint.kind,'defective_supplier');
 assert.equal(cooper.context.detailHint.suggestedSupplier,'Cooper');
 const aqua=body.exchanges.find(e=>e.code==='CAMB1540');
 assert.equal(aqua.context.detailHint.kind,'defective_own');
 assert.equal(aqua.context.detailHint.suggestedStatus,'own_unusable');
 const ret=body.exchanges.find(e=>e.code==='CAMB1547');
 assert.equal(ret.context.detailHint.kind,'return_only_restock');
 assert.equal(ret.context.detailHint.suggestedStatus,'restocked');
 assert.equal(ret.context.detailHint.suggestFullRestoredCost,true);
});
test('supplier scrap recovery credit notes flow automatically into EERR API using net amount and skipping voided bills',async()=>{
 const a=api({
  fixtures:{
   supplier_service_documents:[
    {
     bill_id:'b1',document_type:'Nota de Crédito',description:'Canje scrap 400kg',eerr_impact:'scrap_recovery',eerr_amount:320000,
     bill:{id:'b1',number:'Nota de Crédito · SCRAP-0001',bill_date:'2026-10-08',currency:'ARS',declared_total:387200,status:'Conciliado',supplier:{name:'Proveedor Scrap'}},
    },
    {
     bill_id:'b2',document_type:'Nota de Crédito',description:'Anulada',eerr_impact:'scrap_recovery',eerr_amount:50000,
     bill:{id:'b2',number:'Nota de Crédito · SCRAP-0002',bill_date:'2026-10-09',currency:'ARS',declared_total:50000,status:'Anulado',supplier:{name:'Proveedor Scrap'}},
    },
   ],
  },
 });
 const res=await a.GET(request());
 assert.equal(res.status,200);
 const body=await res.json();
 assert.equal(body.totals.otherIncome,320000);
 assert.equal(body.totals.result,320000);
 const entry=body.entries.find(e=>e.category==='Otros ingresos / recupero de scrap');
 assert.ok(entry);
 assert.equal(entry.reference,'NC SCRAP-0001');
 assert.equal(entry.amount,320000);
 assert.match(entry.source,/Proveedor Scrap/);
});
test('monthly holidays are loaded on GET, validated on PUT and forwarded to save_eerr_provisions',async()=>{
 const a=api({
  fixtures:{
   eerr_monthly_provisions:{provisions:{Alquileres:{amount:2600,status:'confirmed',note:'Alquiler'}},holidays:['2026-10-12'],version:2,updated_at:'2026-10-01T10:00:00Z'},
  },
 });
 const getRes=await a.GET(request());
 assert.equal(getRes.status,200);
 const body=await getRes.json();
 assert.deepEqual(body.holidays,['2026-10-12']);
 assert.equal(body.calendar.workingDaysTotal,26);
 assert.equal(body.days.find(d=>d.day==='2026-10-12').expenses,0);
 assert.equal(body.totals.expenses,2600);
 const badPut=await a.PUT(request({month:'2026-10',version:2,provisions:{},holidays:['2026-10-04']}));
 assert.equal(badPut.status,400);
 assert.equal(a.writes(),0);
 const okPut=await a.PUT(request({month:'2026-10',version:2,provisions:{},holidays:['2026-10-12']}));
 assert.equal(okPut.status,200);
 const rpcCall=a.trace.find(t=>t.rpc==='save_eerr_provisions');
 assert.deepEqual(Array.from(rpcCall.params.p_holidays),['2026-10-12']);
});
