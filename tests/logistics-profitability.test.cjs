const fs=require('fs'),vm=require('vm'),ts=require('typescript'),assert=require('assert/strict');const m={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/logisticsDispatch/profitability.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:m,Map,Set,Number,String});const margin=(id,sales,profit)=>({id,day:'2026-10-10',sales,freightCharged:10,surchargesCharged:5,margin:profit,status:'Estimación parcial'});const route=(code,paid,orders)=>({code,delivery_date:'2026-10-10',realCosts:{status:'located',paidAmount:paid,orders:orders.map(([order_code,order_id,cost,outcome='delivered'])=>({order_code,order_id,costDeliveredOnly:cost,outcome})),conflictingOrders:[]}});
const rows=m.dispatchProfitability([route('A',100,[['JS1','1',100],['JS2','2',null,'postponed']]),route('B',20,[['JS3','3',20]])],[margin('1',1000,200),margin('2',3000,900),margin('3',100,10)]);assert.equal(rows[0].profit.revenue,1015);assert.equal(rows[0].profit.after,100);assert.equal(rows[0].profit.orders.length,1);assert.equal(rows[1].profit.after,-10);const t=m.totalDispatchProfit(rows);assert.equal(t.revenue,1130);assert.equal(t.after,90);assert.equal(t.freightPercent,120/1130*100);
const missing=m.dispatchProfitability([route('A',100,[['JS1','1',100]])],[]);assert.equal(missing[0].profit.after,null);assert.equal(m.totalDispatchProfit(missing).freightPercent,null);
const duplicate=m.dispatchProfitability([route('A',10,[['JS1','1',10]]),route('B',10,[['JS1','1',10]])],[margin('1',1000,200)]);assert(duplicate.every(r=>r.profit.revenue===null));
const combined=m.dispatchProfitability([route('A',100,[['JS1','1',50],['JS2','1',50]])],[margin('1',1000,200)]);assert.equal(combined[0].profit.revenue,1015);assert.equal(combined[0].profit.orders.length,1);assert.equal(combined[0].profit.after,100);
const wrongDate=m.dispatchProfitability([route('A',10,[['JS1','1',10]])],[{...margin('1',100,20),day:'2026-10-09'}]);assert.equal(wrongDate[0].profit.after,null);
const noDelivery=m.dispatchProfitability([route('A',100,[['JS1','1',null,'postponed']])],[]);assert.equal(noDelivery[0].profit.after,-100);
console.log('PASS invoice components, weighted percentages, loss, postponement, missing margin, conflicting routes, compound order deduplication and dates.');

rows[0].realCosts.deliveredCount=1;rows[1].realCosts.deliveredCount=1;const efficiency=m.totalDispatchProfit(rows);assert.equal(efficiency.delivered,2);assert.equal(efficiency.deliveryIndex,2/3*100);assert.equal(efficiency.costPerDelivery,60);console.log('PASS weighted delivery index and cost per delivered order.');

const withChanges=m.dispatchProfitability([route('A',100,[['JS1','1',100],['CAMB1511','change',0,'exchange'],['CAMB1508','repeat',0,'exchange']]),route('B',10,[['CAMB1508','repeat',0,'exchange']])],[margin('1',1000,200)]);assert.equal(withChanges[0].profit.revenue,1015);assert.equal(withChanges[0].profit.after,100);assert.equal(withChanges[0].profit.orders.length,1);assert.equal(withChanges[0].profit.excludedChanges.length,2);assert.equal(withChanges[0].profit.missingMargin,0);const ordinaryMissing=m.dispatchProfitability([route('A',100,[['JS1','1',100],['CAMB1511','change',0,'exchange']])],[]);assert.equal(ordinaryMissing[0].profit.after,null);console.log('PASS CAMB never blocks normal invoice/profit totals; unresolved ordinary orders still remain pending.');

const withENC=m.dispatchProfitability([route('A',100,[['JS1','1',100],['ENC602','enc',null,'delivered']])],[margin('1',1000,200)]);assert.equal(withENC[0].profit.orders.length,1);assert.equal(withENC[0].profit.after,100);console.log('PASS ENC never counts as delivery revenue or blocks route profitability.');

const diagCases=m.dispatchProfitability(
  [route('A',100,[['JS27171','o1',33],['LK01896','o2',33],['RMRH00155','o3',34]])],
  [],
  [],
  [
    {id:'o1',orderStatus:'Cancelado',deliveries:[{status:'fallido',real_delivery_date:'2026-10-10'}]},
    {id:'o2',orderStatus:'Entregado',deliveries:[{status:'entregado',real_delivery_date:'2026-12-01'}]},
    {id:'o3',orderStatus:'Pendiente',employeeWithdrawal:true,deliveries:[{status:'pendiente_ruteo',real_delivery_date:null}]},
  ]
);
assert.match(diagCases[0].profit.orders[0].reason,/Cancelado en el ERP.*fallida/i);
assert.match(diagCases[0].profit.orders[1].reason,/01\/12\/2026/);
assert.match(diagCases[0].profit.orders[2].reason,/Retiro de empleado.*pendiente de ruteo/i);
console.log('PASS specific ERP diagnostics replace generic Sin resultado message.');
