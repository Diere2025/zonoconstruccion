import {allocationLinks} from './settlementAccountingServer';
import {planningRows} from './planningServer';
import {dispatchPaymentState} from './planningPayments';
type Row = Record<string, any>;
const chunkArray=<T,>(items:T[],size:number):T[][]=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
export async function planningPaymentStates(db: any, plans: Row[]) {
 const ids = [...new Set(plans.map(p=>p.dispatch_id))];
 // No payment-date filter: a trip can be paid days later or in multiple movements.
 const columns = 'id,type,amount,currency,category,sub_category,concept,notes,created_at,movement_code,reversal_of_transaction_id,financial_accounts(name),payment_methods(name)';
 const byCode = new Map<string,string>();
 for (const plan of plans) {const header=Array.isArray(plan.logistics_dispatches)?plan.logistics_dispatches[0]:plan.logistics_dispatches;if(header?.code)byCode.set(header.code,plan.dispatch_id);}
 const [linkGroups,reviewed]=await Promise.all([
  Promise.all(chunkArray(ids,150).map(chunk=>planningRows(db.from('logistics_dispatch_movements').select(`*,cash_transactions(${columns})`).in('dispatch_id',chunk).order('transaction_id')))),
  byCode.has('LOG_REC_05395B')?planningRows(db.from('cash_transactions').select(columns).eq('movement_code','PAG-0000004278').order('id')):Promise.resolve([] as Row[])
 ]);
 const links: Row[] = linkGroups.flat();
 // Explicit owner confirmation: Osuna's separate 23/09 trip, already paid.
 if(byCode.has('LOG_REC_05395B')&&reviewed.length===1&&reviewed[0].id==='a24830f6-48ef-46e9-b6b9-b6908071408a'&&reviewed[0].type==='egreso'&&reviewed[0].currency==='ARS'&&Number(reviewed[0].amount)===40000){
  for(let i=links.length-1;i>=0;i--)if(links[i].transaction_id===reviewed[0].id)links.splice(i,1);
  links.push({dispatch_id:byCode.get('LOG_REC_05395B'),transaction_id:reviewed[0].id,purpose:'freight_fee',method:'owner_reviewed',cash_transactions:reviewed[0]});
 }
 // Notes are descriptive evidence. Only persisted links or confirmed allocations establish payment ownership.
 const effectiveLinks=await allocationLinks(db,links,ids,columns);
 const transactions = [...new Set(effectiveLinks.flatMap(l=>{const tx=Array.isArray(l.cash_transactions)?l.cash_transactions[0]:l.cash_transactions;return tx?.id?[tx.id]:[];}))];
 const reversed = new Set<string>();
 if(transactions.length){
  const reversalGroups=await Promise.all(chunkArray(transactions,150).map(chunk=>planningRows(db.from('cash_transactions').select('id,reversal_of_transaction_id').in('reversal_of_transaction_id',chunk).order('id'))));
  reversalGroups.flat().forEach(r=>reversed.add(r.reversal_of_transaction_id));
 }
 const linksByDispatch=new Map<string,Row[]>();
 for(const l of effectiveLinks){const list=linksByDispatch.get(l.dispatch_id);if(list)list.push(l);else linksByDispatch.set(l.dispatch_id,[l]);}
 return plans.map(p=>({...p,paymentState:dispatchPaymentState(p,linksByDispatch.get(p.dispatch_id)||[],reversed)}));
}
