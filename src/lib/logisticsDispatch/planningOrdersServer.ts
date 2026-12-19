import {planningRows} from './planningServer';
import {deriveLoadOrders,deliveredOrderRecords} from './planningOrders';
import {fetchSpreadsheetValueRanges} from '@/lib/googleSheets';
import {SOURCE_IDS} from './model';
import {projectCorrectedDeliveredRows} from './identityCorrectionServer';
type Row=Record<string,any>;
const chunkArray=<T,>(items:T[],size:number):T[][]=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
async function fetchSlimDeliveredRows(db:any):Promise<string[][]>{
 const [ab,runs,zoneCarrier,codes]=await fetchSpreadsheetValueRanges(SOURCE_IDS.logistics,[
  "'🔴 Entregados'!A3:B12000",
  "'🔴 Entregados'!N3:N12000",
  "'🔴 Entregados'!CA3:CB12000",
  "'🔴 Entregados'!CO3:CO12000"
 ]);
 const length=Math.max(ab.length,runs.length,zoneCarrier.length,codes.length);
 const compact:string[][]=[];
 for(let i=0;i<length;i++){
  const code=codes[i]?.[0];
  if(!code)continue;
  const row:string[]=[];
  row[0]=ab[i]?.[0]||'';
  row[1]=ab[i]?.[1]||'';
  row[13]=runs[i]?.[0]||'';
  row[78]=zoneCarrier[i]?.[0]||'';
  row[79]=zoneCarrier[i]?.[1]||'';
  row[92]=code;
  compact.push(row);
 }
 return projectCorrectedDeliveredRows(db,compact);
}
export type DeliveredRowsPrefetch=Promise<{ok:true;values:string[][]}|{ok:false}>;
export function prefetchDeliveredRows(db:any):DeliveredRowsPrefetch{
 return fetchSlimDeliveredRows(db).then(values=>({ok:true as const,values})).catch(()=>({ok:false as const}));
}
export async function planningOrderLoads(db:any,plans:Row[],prefetchedDelivered?:DeliveredRowsPrefetch){
 if(!plans.length)return [];
 const planByDispatch=new Map<string,Row>(plans.map(p=>[p.dispatch_id,p]));
 // Historical orders still originate in Entregados; native route orders take precedence.
 // Start the slim 6-column Entregados read in parallel with native DB queries (or reuse Phase 1 prefetch).
 const deliveredPromise:DeliveredRowsPrefetch=prefetchedDelivered||prefetchDeliveredRows(db);
 const routeGroups=await Promise.all(chunkArray(plans.map(p=>p.dispatch_id),150).map(ids=>planningRows(db.from('logistics_dispatch_routes').select('dispatch_id,route_sheets(id,run_number)').in('dispatch_id',ids).order('route_sheet_id'))));
 const routes=routeGroups.flat().map(l=>({...l,route:Array.isArray(l.route_sheets)?l.route_sheets[0]:l.route_sheets})).filter(l=>l.route);
 const routesBySheetId=new Map<string,Row[]>();
 for(const r of routes){const list=routesBySheetId.get(r.route.id);if(list)list.push(r);else routesBySheetId.set(r.route.id,[r]);}
 const uniqueSheetIds=[...routesBySheetId.keys()];
 const deliveryGroups=uniqueSheetIds.length?await Promise.all(chunkArray(uniqueSheetIds,60).map(ids=>planningRows(db.from('deliveries').select('route_sheet_id,order_id,predominant_zone,orders(legacy_code)').in('route_sheet_id',ids).order('id')))):[];
 const records:any[]=[];
 for(const d of deliveryGroups.flat()){
  const order=Array.isArray(d.orders)?d.orders[0]:d.orders;
  for(const r of routesBySheetId.get(d.route_sheet_id)||[]){
   const p=planByDispatch.get(r.dispatch_id);if(!p)continue;
   const h=Array.isArray(p.logistics_dispatches)?p.logistics_dispatches[0]:p.logistics_dispatches;
   records.push({code:h.code,date:p.planned.deliveryDate,runNumber:r.route.run_number,orderCode:order?.legacy_code||d.order_id,zone:d.predominant_zone||''});
  }
 }
 const delivered=await deliveredPromise;
 if(!delivered.ok){
  return deriveLoadOrders(plans,records).map(p=>({...p,orderSourceWarning:'No se pudo consultar Entregados. Los datos sin pedidos vinculados todavía no están confirmados.'}));
 }
 const native=new Set(records.map(r=>r.code+'|'+r.runNumber));
 return deriveLoadOrders(plans,[...records,...deliveredOrderRecords(delivered.values).filter(r=>!native.has(r.code+'|'+r.runNumber))]);
}
