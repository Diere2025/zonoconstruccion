import {planningRows} from './planningServer';
import {mergeAllocatedPayments,validatePaymentAllocation,validateSettlementTerms} from './settlementAccounting';
type Row=Record<string,any>;
const missingTable=(e:any)=>['42P01','PGRST205'].includes(e?.code);
const chunkArray=<T,>(items:T[],size:number):T[][]=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
export async function allocationLinks(db:any,links:Row[],dispatchIds:string[],columns:string){
 try {
  // An original full-payment link can belong to a different date/LOG than the allocations.
  const ids=[...new Set(links.map(l=>l.transaction_id))].filter(id=>/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id));
  const [allocationGroups,occupiedGroups,refundRows]=await Promise.all([
   Promise.all(chunkArray(dispatchIds,150).map(chunk=>planningRows(db.from('logistics_freight_payment_allocations').select(`*,cash_transactions(${columns})`).in('dispatch_id',chunk).order('transaction_id')))),
   Promise.all(chunkArray(ids,150).map(chunk=>planningRows(db.from('logistics_freight_payment_allocations').select('transaction_id').in('transaction_id',chunk).order('transaction_id')))),
   Promise.all(chunkArray(dispatchIds,150).map(chunk=>planningRows(db.from('logistics_freight_refunds').select(`*,cash_transactions!transaction_id(${columns})`).in('dispatch_id',chunk).order('transaction_id')))).then(groups=>groups.flat()).catch(e=>{if(missingTable(e))return [] as Row[];throw e;})
  ]);
  const allocations:Row[]=allocationGroups.flat();
  const occupied=new Set(allocations.map(a=>a.transaction_id));
  occupiedGroups.flat().forEach(r=>occupied.add(r.transaction_id));
  const merged=mergeAllocatedPayments(links.filter(l=>!occupied.has(l.transaction_id)),allocations);
  merged.push(...refundRows.map((r:Row)=>({...r,purpose:'freight_refund',refund_payment_id:r.payment_transaction_id})));
  return merged;
 }catch(e){if(missingTable(e))return links;throw e;}
}
export async function settlementTerms(db:any,ids:string[]){
 if(!ids.length)return [];
 try{const groups=await Promise.all(chunkArray(ids,150).map(chunk=>planningRows(db.from('logistics_freight_settlement_terms').select('*').in('dispatch_id',chunk).order('dispatch_id'))));return groups.flat();}catch(e){if(missingTable(e))return [];throw e;}
}
export async function dispatchCostTerms(db:any,ids:string[]):Promise<Row[]>{
 if(!ids.length)return [];
 const idChunks=chunkArray(ids,150);
 const [terms,fees,plans]=await Promise.all([
  settlementTerms(db,ids),
  Promise.all(idChunks.map(chunk=>planningRows(db.from('logistics_dispatch_liquidations').select('dispatch_id,total,fee').in('dispatch_id',chunk).order('dispatch_id')))).then(g=>g.flat()).catch(e=>{if(missingTable(e))return [] as Row[];throw e;}),
  Promise.all(idChunks.map(chunk=>planningRows(db.from('logistics_dispatch_plans').select('dispatch_id,actual').in('dispatch_id',chunk).order('dispatch_id')))).then(g=>g.flat()).catch(e=>{if(missingTable(e))return [] as Row[];throw e;})
 ]);
 const termById=new Map(terms.map(t=>[t.dispatch_id,t])),feeById=new Map(fees.map(f=>[f.dispatch_id,f])),planById=new Map(plans.map(p=>[p.dispatch_id,p]));
 return ids.flatMap(id=>{
  const term=termById.get(id),fee=feeById.get(id);if(!term&&!fee)return [];
  const extras=planById.get(id)?.actual?.extras||[];
  const snapshot=term?.extra_snapshot??(fee?.fee?.additions||[]).filter((a:Row)=>a.extraId).map((a:Row)=>({...a,id:a.extraId}));
  const same=(a:Row,b:Row)=>a.id===b.id&&Number(a.amount)===Number(b.amount)&&a.label===b.label&&a.reference===b.reference;
  const pending=term?.provisional===true||(!term&&fee?.fee?.provisional===true)||extras.length!==snapshot.length||extras.some((e:Row)=>!snapshot.some((s:Row)=>same(e,s)));
  return [{...(term||{dispatch_id:id,gross_amount:Number(fee!.total),deductions:[]}),cost_pending:pending}];
 });
}
export async function paymentForAllocation(db:any,code:string){
 if(!/^PAG-\d+$/.test(code))throw new Error('Indicá el código PAG del movimiento registrado.');
 const rows=await planningRows(db.from('cash_transactions').select('id,movement_code,type,amount,currency,category,sub_category,concept,notes,created_at,reversal_of_transaction_id,financial_accounts(name),payment_methods(name)').eq('movement_code',code).order('id'));
 const tx=rows[0];
 if(rows.length!==1||tx.type!=='egreso'||tx.currency!=='ARS'||Number(tx.amount)<=0||tx.reversal_of_transaction_id||![tx.category,tx.sub_category].some(v=>String(v||'').trim().toLowerCase()==='servicio de flete'))throw new Error('El código debe identificar un pago activo de Servicio de Flete en pesos.');
 const [reversed,allocations]=await Promise.all([
  db.from('cash_transactions').select('id').eq('reversal_of_transaction_id',tx.id).limit(1),
  planningRows(db.from('logistics_freight_payment_allocations').select('*,logistics_dispatches(code)').eq('transaction_id',tx.id).order('dispatch_id')).catch(e=>{if(missingTable(e))return [] as Row[];throw e;})
 ]);
 if(reversed.error)throw reversed.error;if(reversed.data?.length)throw new Error('El movimiento fue revertido.');
 return {transaction:tx,allocations};
}
export async function saveSettlementAccounting(db:any,actor:string,body:Row){
 const permission=await db.rpc('can_manage_financial_operations',{p_user_id:actor});if(permission.error)throw permission.error;if(permission.data!==true)throw Object.assign(new Error('Sin permiso de Tesorería para confirmar saldos o distribuir pagos.'),{status:403});
 if(body.action==='accept-freight-difference'){
  const r=await db.rpc('accept_logistics_freight_difference',{p_actor:actor,p_dispatch:body.dispatchId,p_version:body.termsVersion,p_paid:body.paidAmount,p_reason:String(body.reason||'').trim()});if(r.error)throw r.error;return r.data;
 }
 if(body.action==='save-settlement-terms'){
  const terms=validateSettlementTerms(body);
  const r=await db.rpc('save_logistics_freight_settlement_terms',{p_actor:actor,p_dispatch:body.dispatchId,p_version:body.termsVersion??0,p_terms:{...terms,extraSnapshot:body.extraSnapshot||[]}});if(r.error)throw r.error;return r.data;
 }
 const fresh=await paymentForAllocation(db,String(body.movementCode||'').trim());
 if(fresh.transaction.id!==body.transactionId||Number(fresh.transaction.amount)!==Number(body.movementAmount))throw new Error('El movimiento cambió. Volvé a consultarlo.');
 if(!body.transactionSnapshot||['id','movement_code','type','currency','category','sub_category','concept','notes','created_at','reversal_of_transaction_id'].some(key=>fresh.transaction[key]!==body.transactionSnapshot[key]))throw new Error('El movimiento cambió. Volvé a consultarlo.');
 const allocations=validatePaymentAllocation(body,Number(fresh.transaction.amount));
 const r=await db.rpc('allocate_logistics_freight_payment',{p_actor:actor,p_transaction:fresh.transaction.id,p_expected:fresh.transaction,p_previous:body.previousAllocations||[],p_rows:allocations});if(r.error)throw r.error;return r.data;
}
