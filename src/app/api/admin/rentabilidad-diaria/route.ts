import { NextResponse } from 'next/server';
import { requireFinanceAdmin } from '@/lib/financeAdminAccess';
import { costDatabase, readCosts, readHistoricalCostInputs } from '@/lib/costs/server';
import { Purchase, Result, Setting, date, today } from '@/lib/costs/model';
import { buildDailyHistoricalCatalogs, dailyTotals, deliveryDates, isEncomiendaCode, isReferenceOrderCode, isCancelledOrderStatus, orderMargin, Delivered, MarginOrder, InstallationCost } from '@/lib/costs/dailyMargin';
export const runtime='edge';
export const dynamic='force-dynamic';
export async function GET(request:Request){
  const denied=await requireFinanceAdmin(request);if(denied)return NextResponse.json({error:denied.error},{status:denied.status});
  try{
    const url=new URL(request.url),from=url.searchParams.get('from')||today().slice(0,7)+'-01',to=url.searchParams.get('to')||today();
    if(date(from)!==from||date(to)!==to||from>to||Date.parse(to)-Date.parse(from)>366*86400000)return NextResponse.json({error:'Elegí un período válido de hasta un año.'},{status:400});
    const mode=url.searchParams.get('mode')==='replacement'?'replacement':'historical';
    const db=costDatabase();
    const fetchAllDeliveries=async()=>{const list:Delivered[]=[];for(let offset=0;;offset+=1000){const r=await db.from('deliveries').select('order_id,real_delivery_date,status').eq('status','entregado').gte('real_delivery_date',from).lte('real_delivery_date',to).order('id').range(offset,offset+999);if(r.error)throw new Error(r.error.message);list.push(...r.data);if(r.data.length<1000)break;}return list;};
    const fetchMissingIds=async()=>{const set=new Set<string>();for(let offset=0;;offset+=1000){const r=await db.from('deliveries').select('order_id').eq('status','entregado').is('real_delivery_date',null).order('id').range(offset,offset+999);if(r.error)throw new Error(r.error.message);for(const d of r.data)set.add(d.order_id);if(r.data.length<1000)break;}return set;};
    const [state,deliveries,missingIds]=await Promise.all([readCosts(db),fetchAllDeliveries(),fetchMissingIds()]);
    const exclusions:{id:string;code:string;reason:string;scope:string;affectsResult?:boolean}[]=[];
    const ids=[...new Set(deliveries.map(d=>d.order_id))];
    const undated=[...missingIds];
    const idBatches:string[][]=[];for(let i=0;i<ids.length;i+=150)idBatches.push(ids.slice(i,i+150));
    const undatedBatches:string[][]=[];for(let i=0;i<undated.length;i+=150)undatedBatches.push(undated.slice(i,i+150));
    // Fetch every successful attempt for selected orders + undated order checks in parallel.
    const [orderChunks,undatedChunks]=await Promise.all([
      Promise.all(idBatches.map(async batch=>{const [o,d]=await Promise.all([db.from('orders').select('id,legacy_code,total_amount,totals,status,order_items(product_id,product_name,quantity,unit_price,subtotal,historical_unit_cost)').in('id',batch),db.from('deliveries').select('order_id,real_delivery_date,status').eq('status','entregado').in('order_id',batch)]);if(o.error||d.error)throw new Error(o.error?.message||d.error?.message);return {orders:o.data as MarginOrder[],all:d.data as Delivered[]};})),
      Promise.all(undatedBatches.map(async batch=>{const [r,d]=await Promise.all([db.from('orders').select('id,legacy_code,status').in('id',batch),db.from('deliveries').select('order_id,real_delivery_date').eq('status','entregado').not('real_delivery_date','is',null).in('order_id',batch)]);if(r.error||d.error)throw new Error(r.error?.message||d.error?.message);const dated=new Set(d.data.map(delivery=>delivery.order_id));return r.data.filter(o=>!dated.has(o.id)&&!isCancelledOrderStatus(o.status)&&!isEncomiendaCode(o.legacy_code)&&!isReferenceOrderCode(o.legacy_code));})),
    ]);
    const orders:MarginOrder[]=orderChunks.flatMap(c=>c.orders);
    const all:Delivered[]=orderChunks.flatMap(c=>c.all);
    for(const o of undatedChunks.flat()){exclusions.push({id:o.id,code:o.legacy_code||o.id.slice(0,8),reason:'Entrega marcada como realizada sin fecha real; no se puede asignar la ganancia a un día.',scope:'Toda la base: sin fecha para ubicar en el período'});}
    const dates=deliveryDates(all),conflicts=orders.filter(o=>!isCancelledOrderStatus(o.status)&&!isEncomiendaCode(o.legacy_code)&&!isReferenceOrderCode(o.legacy_code)&&(dates.get(o.id)?.size||0)>1);
    const productIds=[...new Set(orders.flatMap(o=>o.order_items.map(i=>i.product_id).filter((id):id is string=>!!id)))];
    const prodBatches:string[][]=[];for(let i=0;i<productIds.length;i+=150)prodBatches.push(productIds.slice(i,i+150));
    const installationCosts:InstallationCost[]=(await Promise.all(prodBatches.map(async batch=>{const r=await db.from('products').select('id,name,cost_price').eq('is_service',true).ilike('name','%Instalaci%').in('id',batch);if(r.error)throw new Error(r.error.message);return r.data.filter(p=>Number(p.cost_price)>0).map(p=>({id:p.id,name:p.name,unitCost:Number(p.cost_price)}));}))).flat();
    for(const o of orders){if(isCancelledOrderStatus(o.status))exclusions.push({id:o.id,code:o.legacy_code||o.id.slice(0,8),reason:'Pedido cancelado o anulado; excluido aunque conserve un registro de entrega.',scope:'Período seleccionado',affectsResult:false});else if(isEncomiendaCode(o.legacy_code))exclusions.push({id:o.id,code:o.legacy_code!,reason:'Código ENC: encomienda; excluida del cálculo por indicación del usuario.',scope:'Período seleccionado',affectsResult:false});else if(isReferenceOrderCode(o.legacy_code))exclusions.push({id:o.id,code:o.legacy_code!,reason:'Código ORIG: pedido antiguo de referencia; no registra una ganancia nueva.',scope:'Período seleccionado',affectsResult:false});else if((dates.get(o.id)?.size||0)>1)exclusions.push({id:o.id,code:o.legacy_code||o.id.slice(0,8),reason:`Varias fechas reales de entrega: ${[...dates.get(o.id)!].join(', ')}. Revisar antes de asignar un día.`,scope:'Período seleccionado'});}
    const validOrders=orders.filter(o=>!isEncomiendaCode(o.legacy_code)&&!isReferenceOrderCode(o.legacy_code)&&!isCancelledOrderStatus(o.status)&&dates.get(o.id)?.size===1);
    let rows:ReturnType<typeof orderMargin>[];
    let detailCatalog=state.current as Result[];
    if(mode==='historical'&&validOrders.length){
      const dayProductCodes=new Map<string,Set<string>>();
      const allProductCodes=new Set<string>();
      const prelim=validOrders.map(o=>{
        const day=[...dates.get(o.id)!][0];
        const m=orderMargin(o,day,state.current,'historical',installationCosts);
        for(const l of m.lines)if(l.productCode){allProductCodes.add(l.productCode);const set=dayProductCodes.get(day)||new Set<string>();set.add(l.productCode);dayProductCodes.set(day,set);}
        return {o,day};
      });
      const maxDay=prelim.reduce((max,{day})=>day>max?day:max,'');
      const hist=await readHistoricalCostInputs(db,allProductCodes,maxDay);
      if(hist){
        const evidence=[...hist.purchases,...((state.supplierQuotes||[]) as Purchase[])];
        const byDay=buildDailyHistoricalCatalogs(hist.definition,evidence,(state.settings||[]) as Setting[],state.current,state.outletLinks||[],dayProductCodes);
        rows=prelim.map(({o,day})=>orderMargin(o,day,byDay.get(day)||state.current,'historical',installationCosts,day)).sort((a,b)=>b.day.localeCompare(a.day)||a.code.localeCompare(b.code));
        if(byDay.size===1)detailCatalog=[...byDay.values()][0];
      }else{
        rows=prelim.map(({o,day})=>orderMargin(o,day,state.current,'historical',installationCosts)).sort((a,b)=>b.day.localeCompare(a.day)||a.code.localeCompare(b.code));
      }
    }else{
      rows=validOrders.map(o=>orderMargin(o,[...dates.get(o.id)!][0],state.current,mode,installationCosts)).sort((a,b)=>b.day.localeCompare(a.day)||a.code.localeCompare(b.code));
    }
    const latestPurchaseMap=new Map<string,Purchase>();
    for(const e of (state.latestPurchases as Purchase[]|undefined)||[]){const k=`${e.code}|${e.date}|${e.cost}|${e.source}`;if(!latestPurchaseMap.has(k))latestPurchaseMap.set(k,e);}
    const usedCodes=new Set(rows.flatMap(o=>o.lines.map(l=>l.productCode).filter(Boolean)));
    const costDetails=detailCatalog.filter(p=>usedCodes.has(p.code)).map(p=>({...p,lines:(p.lines||[]).map(line=>{
      const evidence=latestPurchaseMap.get(`${line.code}|${line.date}|${line.cost}|${line.source}`);
      return {...line,kind:evidence?.kind||null,receipt:evidence?.receipt||null,observed:evidence?.observed||null};
    })}));
    return NextResponse.json({from,to,mode,costDetails,updatedAt:state.updatedAt,orders:rows,days:dailyTotals(rows),missingDate:exclusions.filter(e=>e.scope.startsWith('Toda')).length,exclusions,conflicts:conflicts.map(o=>({code:o.legacy_code||o.id,dates:[...dates.get(o.id)!]})),notice:'Ganancia del pedido = ventas de productos después de descuentos + flete cobrado + recargos registrados − materiales / compra y servicios de instalación registrados. Los gastos de fabricación se muestran solo como referencia y no se descuentan. Los recargos se muestran por separado y se suman íntegramente; los costos de financiación todavía no se descuentan. El flete cobrado se suma íntegramente; el costo del reparto no se descuenta en esta vista.'});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'No se pudo calcular el resultado diario.'},{status:500});}
}
