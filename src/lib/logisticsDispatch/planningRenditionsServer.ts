import {planningRows} from './planningServer';
type Row=Record<string,any>;
const chunkArray=<T,>(items:T[],size:number):T[][]=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
/** Use persisted LOG/route relationships; never guess a rendition from date or driver. */
export async function planningRenditions(db:any,plans:Row[]){
 if(!plans.length)return [];
 const attached=new Map<string,Map<string,Row>>();
 const add=(id:string,s:Row)=>{if(!s||s.status==='archived')return;const rows=attached.get(id)||new Map();rows.set(s.id,s);attached.set(id,rows);};
 const columns='id,code,status,settlement_date,carrier_name,route_sheet_id,expected_cash,counted_cash,difference,shortage_recovered';
 const idChunks=chunkArray(plans.map(p=>p.dispatch_id),150);
 const [linkGroups,routeGroups]=await Promise.all([
  Promise.all(idChunks.map(ids=>planningRows(db.from('logistics_dispatch_settlements').select(`dispatch_id,treasury_settlements(${columns})`).in('dispatch_id',ids).order('settlement_id')))),
  Promise.all(idChunks.map(ids=>planningRows(db.from('logistics_dispatch_routes').select('dispatch_id,route_sheet_id').in('dispatch_id',ids).order('route_sheet_id'))))
 ]);
 linkGroups.flat().forEach(l=>add(l.dispatch_id,Array.isArray(l.treasury_settlements)?l.treasury_settlements[0]:l.treasury_settlements));
 const dispatchesByRoute=new Map<string,string[]>();
 for(const r of routeGroups.flat()){const list=dispatchesByRoute.get(r.route_sheet_id);if(list)list.push(r.dispatch_id);else dispatchesByRoute.set(r.route_sheet_id,[r.dispatch_id]);}
 const routeIds=[...dispatchesByRoute.keys()];
 if(routeIds.length){
  const settlementGroups=await Promise.all(chunkArray(routeIds,150).map(ids=>planningRows(db.from('treasury_settlements').select(columns).in('route_sheet_id',ids).neq('status','archived').order('id'))));
  for(const s of settlementGroups.flat())for(const dispatchId of dispatchesByRoute.get(s.route_sheet_id)||[])add(dispatchId,s);
 }
 return plans.map(p=>({...p,renditions:[...(attached.get(p.dispatch_id)?.values()||[])].map(s=>({...s,shortage:Math.max(0,-Number(s.difference||0)),href:'/admin/rendiciones?rendicion='+encodeURIComponent(s.id)}))}));
}
