type Row=Record<string,any>;
const isEncomienda=(o:Row)=>o.outcome==='errand'||/^ENC(?:\d|\b)/i.test(String(o.order_code||''));
const isChange=(o:Row)=>o.outcome==='exchange'||/^CAMB\d+$/i.test(String(o.order_code||''));
const cents=(x:number)=>Math.round(x*100)/100;
const formatDay=(iso?:string|null)=>{const m=String(iso||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}/${m[2]}/${m[1]}`:String(iso||'');};
const normalizeStatus=(s:unknown)=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const deliveryStatusLabel=(s:unknown)=>{const k=normalizeStatus(s);if(k==='pendiente_ruteo')return 'pendiente de ruteo';if(k==='en_recorrido')return 'en recorrido';if(k==='fallido')return 'fallido';if(k==='entregado')return 'entregado';return String(s||'sin estado');};
function diagnoseMissingMargin(diag:Row|undefined,dispatchDate:string):string{
 if(!diag)return 'Sin resultado en Resultado diario de entregas';
 const orderStatus=normalizeStatus(diag.orderStatus);
 const deliveries:Row[]=Array.isArray(diag.deliveries)?diag.deliveries:[];
 if(orderStatus.includes('cancelad')||orderStatus.includes('anulad')){
  const hasFailed=deliveries.some(d=>normalizeStatus(d.status)==='fallido');
  return hasFailed?'Cancelado en el ERP (entrega marcada como fallida; revisar si corresponde reactivar)':'Cancelado o anulado en el ERP';
 }
 const deliveredRows=deliveries.filter(d=>normalizeStatus(d.status)==='entregado');
 if(deliveredRows.length){
  const dates=[...new Set(deliveredRows.map(d=>String(d.real_delivery_date||'').slice(0,10)).filter(Boolean))];
  if(!dates.length)return 'Entregado en el ERP sin fecha real de entrega';
  if(dates.length>1)return `Varias fechas reales de entrega en el ERP (${dates.map(formatDay).join(', ')})`;
  if(dates[0]!==dispatchDate)return `En el ERP figura entregado el ${formatDay(dates[0])} (otra fecha o fuera del período; revisar entrega duplicada)`;
  return 'Sin resultado en Resultado diario de entregas';
 }
 if(deliveries.length){
  const labels=[...new Set(deliveries.map(d=>deliveryStatusLabel(d.status)))];
  return diag.employeeWithdrawal?`Retiro de empleado sin entrega registrada en Retiros de empleados (estado: ${labels.join(', ')})`:`Sin entrega cerrada en el ERP (estado: ${labels.join(', ')})`;
 }
 return diag.orderStatus?`Pedido "${diag.orderStatus}" sin registro de entrega en el ERP`:'Sin resultado en Resultado diario de entregas';
}
export function dispatchProfitability(dispatches:Row[], margins:Row[],exclusions:Row[]=[],orderDiagnostics:Row[]=[]):Row[]{
 const excluded=new Map(exclusions.map(e=>[e.id,e.reason]));const index=new Map(margins.map(m=>[m.id,m]));const diagIndex=new Map(orderDiagnostics.map(d=>[d.id,d]));const owners=new Map<string,Set<string>>();
 for(const d of dispatches)for(const o of d.realCosts?.orders||[])if(o.outcome==='delivered'&&!isChange(o)&&!isEncomienda(o)&&o.order_id){const set=owners.get(o.order_id)||new Set<string>();set.add(d.code);owners.set(o.order_id,set);}
 return dispatches.map(d=>{const grouped=new Map<string,Row>();for(const o of d.realCosts?.orders||[]){if(o.outcome!=='delivered'||isChange(o)||isEncomienda(o))continue;const key=o.order_id||o.order_code;const prior=grouped.get(key);if(prior){prior.codes.push(o.order_code);prior.freight=prior.freight===null||o.costDeliveredOnly===null?null:cents(prior.freight+o.costDeliveredOnly);}else grouped.set(key,{id:o.order_id,codes:[o.order_code],freight:o.costDeliveredOnly??null});}
 const orders=[...grouped.values()].map(o=>{if(d.realCosts?.costBasis==='cash_unconfirmed')o.freight=null;const m=index.get(o.id);const reason=!o.id?'Pedido sin vincular':(owners.get(o.id)?.size||0)>1?'Pedido entregado en varios recorridos: revisar vínculo':!m?excluded.get(o.id)||diagnoseMissingMargin(diagIndex.get(o.id),d.delivery_date):m.day!==d.delivery_date?'La fecha real de entrega difiere del recorrido':null;const revenue=!reason&&m&&!m.exchange?cents(m.sales+m.freightCharged+m.surchargesCharged):null;const before=!reason&&m&&m.margin!==null?m.margin:null;return {...o,revenue,before,after:before!==null&&o.freight!==null?cents(before-o.freight):null,reason:reason||(!m||m.margin===null?(m?.reasons||['Costo pendiente']).join(' · '):o.freight===null?'Flete pendiente':null),estimated:!!m&&String(m.status).includes('Estimación')};});
 const applicable=d.realCosts?.status!=='not_applicable';const paid=applicable?(d.realCosts?.costBasis==='cash_unconfirmed'?null:d.realCosts?.serviceCostAmount??d.realCosts?.paidAmount??null):0;const missingRevenue=orders.filter(o=>o.revenue===null).length;const missingMargin=orders.filter(o=>o.before===null).length;
 const revenue=missingRevenue?null:cents(orders.reduce((n,o)=>n+(o.revenue||0),0));const before=missingMargin?null:cents(orders.reduce((n,o)=>n+(o.before||0),0));const validFee=!applicable||d.realCosts?.status==='located'&&!d.realCosts?.conflictingOrders?.length&&d.realCosts?.costBasis!=='cash_unconfirmed';
 return {...d,profit:{applicable,actualCashPaid:d.realCosts?.paidAmount??null,costBasis:d.realCosts?.costBasis,excludedChanges:(d.realCosts?.orders||[]).filter(isChange).map((o:Row)=>o.order_code),orders,revenue,before,paid,after:before!==null&&paid!==null&&validFee?cents(before-paid):null,freightPercent:revenue!==null&&revenue>0&&paid!==null&&validFee?paid/revenue*100:null,missingRevenue,missingMargin,estimatedOrders:orders.filter(o=>o.estimated).length,costReviewRequired:d.realCosts?.costBasis==='cash_unconfirmed'}};
 });
}
export function totalDispatchProfit(rows:Row[]){const included=rows.filter(r=>r.profit?.applicable);const sum=(key:string)=>included.some(r=>r.profit[key]===null)?null:cents(included.reduce((n,r)=>n+(r.profit[key]||0),0));const delivered=included.reduce((n,r)=>n+(r.realCosts?.deliveredCount||0),0),planned=included.reduce((n,r)=>n+(r.realCosts?.orders||[]).filter((o:Row)=>!['errand','no_departure','exchange'].includes(o.outcome)).length,0);const revenue=sum('revenue'),paid=sum('paid'),before=sum('before'),after=sum('after');return {routes:included.length,delivered,planned,deliveryIndex:planned?delivered/planned*100:null,costPerDelivery:paid!==null&&delivered?paid/delivered:null,revenue,paid,before,after,freightPercent:revenue!==null&&revenue>0&&paid!==null?paid/revenue*100:null,pendingRoutes:included.filter(r=>r.profit.after===null).length,estimatedOrders:included.reduce((n,r)=>n+r.profit.estimatedOrders,0)};}
