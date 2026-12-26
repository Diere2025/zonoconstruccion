const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),ts=require('typescript');
const exportsModel={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/eerrNative/model.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsModel,Intl,Date,Set,Map,Number,Object,Array,Error});
const {buildReport,validateProvisions,validateHolidays,provisionFieldErrors,period,dailyProgress}=exportsModel;
const sale=(patch={})=>({id:'o',code:'PED1',day:'2026-10-01',sales:1000,freightCharged:100,surchargesCharged:50,cost:400,knownCost:400,exchange:false,status:'Estimación',...patch});
const movement=(patch={})=>({id:'m',day:'2026-10-01',code:'PAG1',concept:'Gasto',category:'Gastos Operativos',type:'egreso',amount:100,personal:0,currency:'ARS',businessUnit:'ZONO',reversed:false,...patch});
const run=(sales=[],moves=[],p={},today='2026-10-31')=>buildReport('2026-10',sales,moves,p,today);

test('explicit MP interest is financial income; reversed interest and investment capital never count as yield',()=>{
 const interest=movement({category:'Inversiones',concept:'MP - Intereses Ganados',type:'ingreso',amount:10.01});
 const r=run([sale()],[interest,{...interest,reversed:true}]);assert.equal(r.totals.otherIncome,10.01);assert.equal(r.totals.revenue,1150);assert.equal(r.totals.expenses,0);assert.equal(r.totals.result,760.01);assert.equal(r.days[0].result,760.01);assert.equal(r.days[0].otherIncome,10.01);assert.equal(r.issues.length,0);
 const ambiguous=run([],[{...interest,concept:'Rescate de inversión'}]);assert.equal(ambiguous.totals.otherIncome,0);assert.equal(ambiguous.totals.result,null);assert.equal(ambiguous.issues.length,1);
});
test('MercadoPago interest stays income after reclassification and annulled pairs stay excluded',()=>{
 const credit=movement({category:'Intereses ganados',concept:'MP - Intereses Ganados',type:'ingreso',amount:8.39});
 const legacy={...credit,category:'Inversiones',businessUnit:'Mov. Financiero'};
 const original={...credit,id:'original',amount:2.83,reversed:true};
 const reversal={...original,id:'reversal',type:'egreso',concept:'Anulación: MP - Intereses Ganados'};
 const report=run([],[credit,legacy,original,reversal]);
 assert.equal(report.totals.otherIncome,16.78);
 assert.equal(report.totals.expenses,0);
 assert.equal(report.totals.result,16.78);
 assert.ok(report.entries.every(entry=>entry.category==='Intereses ganados'));
 assert.equal(report.excludedMovements.length,2);
 assert.ok(report.excludedMovements.every(entry=>entry.category==='Intereses ganados'));
});
test('partial balance includes identified income while unresolved expenses keep full result pending',()=>{const r=run([sale()],[movement({category:'Sin clasificar'})]);assert.equal(r.totals.result,null);assert.equal(r.totals.identifiedBalance,750);assert.equal(r.issues.length,1);});
test('provision errors identify the category and the missing field before saving',()=>{
 const errors=provisionFieldErrors({amount:NaN,status:'estimated',note:''});assert.match(errors.amount,/importe/);assert.match(errors.note,/fundamento/);assert.equal(errors.status,undefined);
 assert.throws(()=>validateProvisions({Sueldos:{amount:20,status:'estimated',note:''}}),/Sueldos: Completá el fundamento/);
 assert.equal(Object.keys(provisionFieldErrors({amount:0,status:'confirmed',note:'No corresponde'})).length,0);
});

test('advertising agency fee is separated while absent fee does not block the accepted cash basis',()=>{
 const advertising=movement({category:'Publicidad',concept:'Compra directa de publicidad',amount:1000});
 const incomplete=run([],[advertising]);assert.equal(incomplete.totals.result,-1000);assert.equal(incomplete.issues.length,0);
 const mapped=run([],[advertising,movement({category:'Publicidad',concept:'Publicidad - Fee Merco (Agencia Publicitaria)',amount:100})]);assert.equal(mapped.groups.find(g=>g.category==='Publicidad').amount,1000);assert.equal(mapped.groups.find(g=>g.category==='Publicidad (Fee)').amount,100);assert.equal(mapped.totals.expenses,1100);
 const explicitZero=run([],[advertising],{'Publicidad (Fee)':{amount:0,status:'confirmed',note:'Sin fee este mes'}});assert.equal(explicitZero.issues.length,0);
});

test('Hipergas supplier payments map to GLP and provision replaces them without duplication',()=>{
 const moves=[1460619.54,1000000,2049243.61].map(amount=>movement({concept:'Hipergas',category:'Proveedores',amount}));
 const r=run([],moves);assert.equal(r.groups.find(g=>g.category==='Insumo GLP').amount,4509863.15);assert.equal(r.totals.expenses,4509863.15);
 const replaced=run([],moves,{'Insumo GLP':{amount:5000000,status:'estimated',note:'Consumo mensual Hipergas'}});assert.equal(replaced.totals.expenses,5000000);assert.equal(replaced.groups.find(g=>g.category==='Insumo GLP').replaced,4509863.15);
});
test('Hipergas explicit debt and transfers retain their exclusion',()=>{const r=run([],[movement({concept:'Hipergas',category:'Proveedores (Deuda)'}),movement({concept:'Hipergas',category:'Movimiento de cuentas'})]);assert.equal(r.totals.expenses,0);assert.equal(r.excludedMovements.length,2);});
test('revenue includes freight and surcharges once; collections and supplier payments are excluded',()=>{const r=run([sale()],[movement(),movement({category:'Recaudación',type:'ingreso',amount:1150}),movement({category:'Proveedores',amount:400})]);assert.equal(r.totals.revenue,1150);assert.equal(r.totals.result,650);assert.equal(r.excludedMovements.length,2);});
test('returns and personal assignments reduce business expense without double counting',()=>{const r=run([sale()],[movement({amount:100,personal:30}),movement({type:'ingreso',amount:20})]);assert.equal(r.totals.expenses,50);assert.equal(r.totals.result,700);});
test('reversals and custody funds never become expenses',()=>{const r=run([sale()],[movement({reversed:true}),movement({category:'Fondos a rendir'}),movement({category:'Extracciones'}),movement({category:'Movimiento de cuentas'})]);assert.equal(r.totals.expenses,0);});
test('provisions replace whole category, including explicit zero',()=>{const r=run([sale()],[movement({category:'Sueldos',amount:500})],{Sueldos:{amount:0,status:'confirmed',note:'No corresponde'}});assert.equal(r.totals.expenses,0);assert.equal(r.groups.find(g=>g.category==='Sueldos').replaced,500);});
test('monthly cents distribute exactly and daily totals reconcile',()=>{const r=run([sale()],[],{Sueldos:{amount:100.01,status:'estimated',note:'Mes'}});assert.equal(r.totals.expenses,100.01);assert.equal(Math.round(r.days.reduce((a,d)=>a+d.expenses,0)*100),10001);assert.equal(Math.round(r.days.reduce((a,d)=>a+d.result,0)*100),Math.round(r.totals.result*100));});
test('selected cutoff allocates provisions using all Monday-to-Saturday days of the month',()=>{
 const r=buildReport('2026-10',[sale(),sale({day:'2026-10-11'})],[movement(),movement({day:'2026-10-11'})],{Sueldos:{amount:2700,status:'estimated',note:'Mes completo'}},'2026-10-24','2026-10-10');
 assert.equal(r.days.find(d=>d.day==='2026-10-04').expenses,0);
 assert.equal(r.days.find(d=>d.day==='2026-10-10').expenses,100);
 assert.equal(r.totals.expenses,1000);
 assert.equal(r.totals.result,-250);
 assert.equal(r.period.cutoff,'2026-10-10');assert.equal(r.period.length,31);assert.equal(r.days.length,10);assert.equal(r.totals.revenue,1150);assert.equal(r.totals.cmv,400);assert.ok(r.entries.every(e=>e.day<='2026-10-10'));
});
test('November rent skips Sundays and adds up to the same monthly amount at close',()=>{
 const provisions={Alquileres:{amount:2229951,status:'estimated',note:'Alquiler mensual'}};
 const payment=movement({day:'2026-11-10',category:'Alquileres',amount:2229951});
 const partial=buildReport('2026-11',[],[payment],provisions,'2026-11-10');
 assert.equal(partial.days[0].expenses,0);
 assert.equal(partial.days[7].expenses,0);
 assert.equal(partial.days[9].expenses,89198.04);
 assert.equal(partial.totals.expenses,713584.32);
 assert.equal(partial.excludedMovements.length,1);
 const closed=buildReport('2026-11',[],[payment],provisions,'2026-11-30');
 assert.equal(closed.entries.length,25);
 assert.equal(closed.totals.expenses,2229951);
});
test('cutoff rejects dates outside the month, nonexistent days and future dates',()=>{for(const [month,until] of [['2026-10','2026-09-30'],['2026-10','2026-10-25'],['2026-10','2026-11-01'],['2024-02','2024-02-30'],['2026-10','10/10/2026'],['2026-10','']])assert.throws(()=>period(month,'2026-10-24',until));assert.equal(period('2024-02','2026-10-24','2024-02-29').days.length,29);});
test('daily chart balances reconcile exactly with the report including interest and negative days',()=>{
 const r=run([sale()],[movement({day:'2026-10-02',amount:1000}),movement({category:'Inversiones',concept:'MP - Intereses Ganados',type:'ingreso',amount:10.01})],{Sueldos:{amount:100.01,status:'estimated',note:'Mes'}});
 const points=dailyProgress(r.days);assert.equal(points.at(-1).cumulativeResult,r.totals.identifiedBalance);assert.equal(points.length,r.days.length);assert.ok(points.some(p=>p.identifiedResult<0));assert.equal(points[0].totalCosts,403.71);
});
test('missing cost remains unknown and blocks a final result',()=>{const r=run([sale({cost:null,knownCost:40})]);assert.equal(r.totals.result,null);assert.equal(r.days[0].result,null);assert.equal(r.missingCosts,1);assert.equal(r.totals.cmv,40);});
test('unclassified or foreign currency movement is visible and blocks result',()=>{for(const patch of [{category:'Sin clasificar'},{currency:'USD'},{businessUnit:''}]){const r=run([sale()],[movement(patch)]);assert.equal(r.totals.result,null);assert.equal(r.issues.length,1);}});
test('exchange replacement cost is included while the review stays pending',()=>{
 const r=run([sale({exchange:true})]);
 assert.equal(r.totals.revenue,0);assert.equal(r.totals.cmv,400);
 assert.equal(r.totals.identifiedBalance,-400);assert.equal(r.totals.result,null);
 assert.match(r.issues[0].reason,/incluido en el CMV/);
});
test('a completed supplier review credits recognized recovery to CMV without hiding missing cost',()=>{
 const review=new Map([['o',{status:'supplier_recognized',supplier:'Proveedor',recognized_amount:400,note:'Reposición',version:1}]]);
 const runReview=s=>buildReport('2026-10',[sale({exchange:true,...s})],[],{},'2026-10-31',undefined,review);
 const complete=runReview({});
 assert.equal(complete.totals.cmv,0);assert.equal(complete.totals.result,0);assert.equal(complete.issues.length,0);
 assert.equal(complete.exchanges[0].restoredCost,400);assert.equal(complete.exchanges[0].netCmvImpact,0);
 assert.equal(complete.exchanges[0].review.recognized_amount,400);
 const incomplete=runReview({cost:null,knownCost:125});
 assert.equal(incomplete.totals.cmv,-275);assert.equal(incomplete.totals.result,null);assert.equal(incomplete.missingCosts,1);
});
test('restocked exchange for another product restores returned cost and applies revenue difference',()=>{
 const context=new Map([['o',{
  claimId:'c1',claimCode:'REC0900',claimCategory:'cambio_cliente',decisionType:'cambio',
  originalOrderCode:'JS28000',returnExchangeId:'r1',returnType:'cambio',
  refundAmount:200000,exchangeAmount:280000,differenceAmount:80000,
  returnedItems:[{
   productId:'p1',productName:'AquaFort 500L',quantity:1,unitPrice:200000,
   unitCost:100000,totalCost:100000,costSource:'Motor de costos',
   restockAction:'reingreso_stock',faultResponsibility:'cliente',factoryDisposition:null,responsibleName:'',
  }],
  returnedCost:100000,restockableReturnedCost:100000,returnedCostComplete:true,
  warrantyStatus:null,suggestedSupplier:'',suggestedResponsibility:'cliente',detail:'Cliente pidió tamaño mayor',
 }]]);
 const r=buildReport('2026-10',[sale({exchange:true,code:'CAMB1600',cost:150000,knownCost:150000})],[],{},'2026-10-31',undefined,new Map(),undefined,[],{},context);
 assert.equal(r.totals.revenue,80000);
 assert.equal(r.totals.cmv,50000);
 assert.equal(r.totals.result,30000);
 assert.equal(r.issues.length,0);
 assert.equal(r.exchanges[0].effectiveStatus,'restocked');
 assert.equal(r.exchanges[0].derivedFromPostventa,true);
 assert.equal(r.exchanges[0].restoredCost,100000);
 assert.equal(r.exchanges[0].netCmvImpact,50000);
 assert.equal(r.exchanges[0].revenueImpact,80000);
});
test('defective returns differentiate factory unusable, factory reusable, supplier warranty and carrier damage',()=>{
 const makeCtx=(resp,disp=null,supplier='')=>new Map([['o',{
  claimId:'c2',claimCode:'REC0901',claimCategory:'falla_producto',decisionType:'garantia',
  originalOrderCode:'JS28001',returnExchangeId:'r2',returnType:'garantia',
  refundAmount:200000,exchangeAmount:200000,differenceAmount:0,
  returnedItems:[{
   productId:'p1',productName:'AquaFort 1000L',quantity:1,unitPrice:200000,
   unitCost:120000,totalCost:120000,costSource:'Motor de costos',
   restockAction:'descarte_defectuoso',faultResponsibility:resp,factoryDisposition:disp,responsibleName:supplier,
  }],
  returnedCost:120000,restockableReturnedCost:0,returnedCostComplete:true,
  warrantyStatus:null,suggestedSupplier:supplier,suggestedResponsibility:resp,detail:'Tanque fisurado',
 }]]);
 const ownUnusable=buildReport('2026-10',[sale({exchange:true,cost:120000,knownCost:120000})],[],{},'2026-10-31',undefined,new Map(),undefined,[],{},makeCtx('fabrica','inutilizable'));
 assert.equal(ownUnusable.totals.cmv,120000);assert.equal(ownUnusable.totals.result,-120000);assert.equal(ownUnusable.issues.length,0);
 assert.equal(ownUnusable.exchanges[0].effectiveStatus,'own_unusable');

 const ownReusable=buildReport('2026-10',[sale({exchange:true,cost:120000,knownCost:120000})],[],{},'2026-10-31',undefined,new Map(),undefined,[],{},makeCtx('fabrica','recuperable'));
 assert.equal(ownReusable.totals.cmv,0);assert.equal(ownReusable.totals.result,0);assert.equal(ownReusable.issues.length,0);
 assert.equal(ownReusable.exchanges[0].effectiveStatus,'own_reusable');

 const supplierPending=buildReport('2026-10',[sale({exchange:true,cost:120000,knownCost:120000})],[],{},'2026-10-31',undefined,new Map(),undefined,[],{},makeCtx('proveedor',null,'Cooper'));
 assert.equal(supplierPending.totals.cmv,120000);assert.equal(supplierPending.totals.result,null);assert.equal(supplierPending.issues.length,1);
 assert.equal(supplierPending.exchanges[0].effectiveStatus,'supplier_requested');

 const carrierCharged=buildReport('2026-10',[sale({exchange:true,cost:120000,knownCost:120000})],[],{},'2026-10-31',undefined,new Map([['o',{status:'carrier_charged',supplier:'Fletero Norte',recognized_amount:100000,restored_cost:null,note:'Descuento liquidación',version:1}]]),undefined,[],{},makeCtx('fletero',null,'Fletero Norte'));
 assert.equal(carrierCharged.totals.cmv,20000);assert.equal(carrierCharged.totals.result,-20000);assert.equal(carrierCharged.issues.length,0);
 assert.equal(carrierCharged.exchanges[0].restoredCost,100000);

 const provClosedCtx=makeCtx('proveedor',null,'Cooper');
 provClosedCtx.get('o').warrantyStatus='cerrado_recuperado';
 provClosedCtx.get('o').warrantyRecoveredAmount=120000;
 provClosedCtx.get('o').warrantyTicketCode='PROV-0001';
 const provRecovered=buildReport('2026-10',[sale({exchange:true,cost:120000,knownCost:120000})],[],{},'2026-10-31',undefined,new Map(),undefined,[],{},provClosedCtx);
 assert.equal(provRecovered.totals.cmv,0);assert.equal(provRecovered.totals.result,0);assert.equal(provRecovered.issues.length,0);
 assert.equal(provRecovered.exchanges[0].effectiveStatus,'supplier_recognized');
 assert.equal(provRecovered.exchanges[0].restoredCost,120000);
});
test('pure return deducts refund from revenue and restores cost only when restocked',()=>{
 const pure=[{
  id:'ret1',day:'2026-10-01',claimCode:'REC0902',originalOrderCode:'JS28002',customerName:'Juan Perez',
  type:'devolucion',refundAmount:200000,differenceAmount:-200000,
  returnedItems:[{
   productId:'p1',productName:'Termotanque 50L',quantity:1,unitPrice:200000,
   unitCost:130000,totalCost:130000,costSource:'Motor de costos',
   restockAction:'reingreso_stock',faultResponsibility:'cliente',factoryDisposition:null,responsibleName:'',
  }],
  restoredCost:130000,returnedCostComplete:true,note:'Devolución en caja cerrada',
 }];
 const r=buildReport('2026-10',[sale({sales:500000,freightCharged:0,surchargesCharged:0,cost:300000,knownCost:300000})],[],{},'2026-10-31',undefined,new Map(),undefined,[],{},new Map(),pure);
 assert.equal(r.totals.revenue,300000);
 assert.equal(r.totals.cmv,170000);
 assert.equal(r.totals.result,130000);
 assert.equal(r.returns.length,1);
 assert.equal(r.returns[0].netImpact,-70000);
});
test('provision validation rejects silent null, unknown category, negative and unsupported precision',()=>{for(const p of [null,[],{Otro:{amount:1,status:'estimated',note:'a'}},{Sueldos:{amount:null,status:'estimated',note:'a'}},{Sueldos:{amount:-1,status:'estimated',note:'a'}},{Sueldos:{amount:1.234,status:'estimated',note:'a'}},{Sueldos:{amount:1,status:'estimated',note:''}}])assert.throws(()=>validateProvisions(p));assert.equal(validateProvisions({Sueldos:{amount:0,status:'confirmed',note:'Cero explícito'}}).Sueldos.amount,0);});
test('period is calendar based even in leap years, rejects future and malformed month',()=>{assert.equal(period('2024-02','2026-10-24').length,29);for(const m of ['2026-13','2026-1','2026-11','2019-01'])assert.throws(()=>period(m,'2026-10-24'));});
test('Meta advertising replaces wallet funding and precargas without duplicating the fee',()=>{
 const expenses=[
  movement({category:'Publicidad',concept:'Binance - Carga de saldo',amount:900}),
  movement({category:'Publicidad',concept:'Publicidad - Fee',amount:40}),
 ];
 const provisions={Publicidad:{amount:1000,status:'estimated',note:'Anterior'}};
 const ads={account:'S731.04',issue:null,days:[{day:'2026-10-01',usd:10,spendArs:150,feeArs:8.25}]};
 const r=buildReport('2026-10',[],expenses,provisions,'2026-10-31',undefined,new Map(),ads);
 assert.equal(r.totals.expenses,158.25);
 assert.equal(r.groups.find(g=>g.category==='Publicidad').replaced,0);
 assert.equal(r.excludedMovements.find(m=>m.amount===900).reason,'Compra de USDT · fondos de Binance');
 assert.equal(r.groups.find(g=>g.category==='Publicidad (Fee)').replaced,40);
 assert.equal(r.excludedMovements.length,2);
 const incomplete=buildReport('2026-10',[],expenses,provisions,'2026-10-31',undefined,new Map(),{...ads,days:[],issue:'Meta no disponible'});
 assert.equal(incomplete.totals.expenses,0);
 assert.equal(incomplete.totals.result,null);
});
test('the Meta closing estimate is identified separately in the EERR and counted only once',()=>{
 const ads={account:'S731.04',issue:null,days:[{
  day:'2026-11-24',usd:820,spendArs:82000,feeArs:8200,
  closingEstimate:{usd:12.54,spendArs:1254,feeArs:125.4},
 }]};
 const report=buildReport('2026-11',[],[],{},'2026-11-30',undefined,new Map(),ads);
 assert.equal(report.totals.expenses,90200);
 assert.equal(report.groups.find(g=>g.category==='Publicidad').amount,82000);
 assert.deepEqual(Array.from(report.entries.filter(e=>e.source==='Estimación de cierre de Meta'),e=>e.amount),[1254,125.4]);
});
test('ARS Meta accounts 1-ZONO and 2-ZONO impute directly in pesos plus 5% recharge fee',()=>{
 const expenses=[
  movement({category:'Publicidad',concept:'Pago Meta 1-Zono',amount:200000}),
 ];
 const ads={
  account:'S731.04',issue:null,purchaseReferences:['PAG-BIN'],
  days:[{day:'2026-10-01',usd:10,spendArs:15000,feeArs:750},{day:'2026-10-02',usd:0,spendArs:0,feeArs:0}],
  arsAccounts:[
   {id:'act_2361501517627802',account:'1-ZONO',availableArs:200000,checkedAt:'2026-10-03T10:00:00Z',feeRate:0.05,days:[{day:'2026-10-01',spendArs:50000,feeArs:2500},{day:'2026-10-02',spendArs:40000,feeArs:2000}],issue:null},
   {id:'act_942497128185607',account:'2-ZONO',availableArs:549999.14,checkedAt:'2026-10-03T10:00:00Z',days:[{day:'2026-10-02',spendArs:25000}],issue:null},
  ],
 };
 const r=buildReport('2026-10',[],expenses,{},'2026-10-31',undefined,new Map(),ads);
 assert.equal(r.groups.find(g=>g.category==='Publicidad').amount,130000);
 assert.equal(r.groups.find(g=>g.category==='Publicidad (Fee)').amount,6500);
 assert.equal(r.totals.expenses,136500);
 assert.equal(r.days.find(d=>d.day==='2026-10-02').expenses,68250);
 assert.equal(r.excludedMovements.length,1);
 assert.equal(r.issues.length,0);
 const withIssue=buildReport('2026-10',[],[],{},'2026-10-31',undefined,new Map(),{...ads,arsAccounts:[{...ads.arsAccounts[0],days:[],issue:'No se pudo leer 1-ZONO'}]});
 assert.equal(withIssue.totals.result,null);
 assert.ok(withIssue.issues.some(i=>i.reference==='Publicidad Meta (1-ZONO)'));
});
test('scrap recovery credit notes add dedicated other-income line in EERR report and matrix without mixing with interest',()=>{
 const exportsMatrix={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/eerrNative/matrix.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsMatrix,require:(id)=>{if(id==='./model')return exportsModel;throw new Error(id);},Intl,Date,Set,Map,Number,Object,Array,Error});
 const interest=movement({day:'2026-10-02',category:'Intereses ganados',concept:'MP - Intereses Ganados',type:'ingreso',amount:1500});
 const scrap=[
  {id:'s1',day:'2026-10-05',reference:'NC SCRAP-001',supplierName:'Polímeros SA',amount:250000,currency:'ARS',note:'Canje 500kg scrap'},
  {id:'s2',day:'2026-10-06',reference:'NC SCRAP-USD',supplierName:'Polímeros SA',amount:100,currency:'USD',note:'En dólares'},
 ];
 const report=buildReport('2026-10',[sale({day:'2026-10-05',sales:400000,freightCharged:0,surchargesCharged:0,cost:250000,knownCost:250000})],[interest],{},'2026-10-31',undefined,new Map(),undefined,[],{},new Map(),[],scrap);
 assert.equal(report.totals.otherIncome,251500);
 assert.equal(report.totals.identifiedBalance,401500);
 assert.equal(report.totals.result,null);
 assert.ok(report.issues.some(i=>i.reference==='NC SCRAP-USD'&&/ARS/.test(i.reason)));
 const scrapEntry=report.entries.find(e=>e.category==='Otros ingresos / recupero de scrap');
 assert.ok(scrapEntry);
 assert.equal(scrapEntry.amount,250000);
 assert.equal(scrapEntry.reference,'NC SCRAP-001');
 const matrix=exportsMatrix.buildMatrix(report);
 const section8=matrix.find(g=>g.title.startsWith('8.'));
 const interestRow=section8.rows.find(r=>r.label==='Intereses ganados');
 const scrapRow=section8.rows.find(r=>r.label==='Otros ingresos / recupero de scrap');
 assert.equal(interestRow.total,1500);
 assert.equal(scrapRow.total,250000);
 assert.equal(scrapRow.values[4],250000);
 assert.equal(interestRow.values[4],0);
});
test('monthly holidays exclude non-working days from proration and working-day calendar counts',()=>{
 assert.deepEqual(Array.from(validateHolidays(['2026-12-25','2026-12-25'],'2026-12')),['2026-12-25']);
 assert.throws(()=>validateHolidays(['2026-12-20'],'2026-12'),/domingos/);
 assert.throws(()=>validateHolidays(['2026-11-25'],'2026-12'),/pertenecer al mes/);
 assert.throws(()=>validateHolidays(['25/12/2026'],'2026-12'),/Feriado inválido/);
 const provisions={Alquileres:{amount:260000,status:'confirmed',note:'Alquiler diciembre'}};
 const partial=buildReport('2026-12',[],[],provisions,'2026-12-26','2026-12-25',new Map(),undefined,[],{},new Map(),[],[],['2026-12-25']);
 assert.equal(partial.calendar.workingDaysTotal,26);
 assert.equal(partial.calendar.workingDaysThroughCutoff,21);
 assert.deepEqual(Array.from(partial.calendar.holidays),['2026-12-25']);
 assert.equal(partial.days.find(d=>d.day==='2026-12-20').expenses,0);
 assert.equal(partial.days.find(d=>d.day==='2026-12-25').expenses,0);
 assert.equal(partial.days.find(d=>d.day==='2026-12-24').expenses,10000);
 assert.equal(partial.totals.expenses,210000);
 assert.ok(partial.notices.some(n=>n.includes('25/12/2026')));
 const closed=buildReport('2026-12',[],[],provisions,'2026-12-31','2026-12-31',new Map(),undefined,[],{},new Map(),[],[],['2026-12-25']);
 assert.equal(closed.calendar.workingDaysThroughCutoff,26);
 assert.equal(closed.totals.expenses,260000);
});
