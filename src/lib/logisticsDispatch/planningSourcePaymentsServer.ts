import {fetchSpreadsheetValues} from '@/lib/googleSheets';
import {nextDate} from '@/lib/paymentPlanning/model';
import {SOURCE_IDS,sheetDate,sheetAmount,normalized,normalizeAccount,movementFingerprint} from './model';
import {planningRows} from './planningServer';
import {planningPaymentStates} from './planningPaymentsServer';
type Row=Record<string,any>;
const chunkArray=<T,>(items:T[],size:number):T[][]=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
/** Preview corrected source LOGs against an existing payment's date, account, concept and amount. No writes. */
export async function planningSourcePaymentPreview(db:any,plans:Row[]){
 const byCode=new Map<string,string>();for(const p of plans){if(p.status==='cancelled')continue;const h=Array.isArray(p.logistics_dispatches)?p.logistics_dispatches[0]:p.logistics_dispatches;byCode.set(h.code,p.dispatch_id);}
 // Canonical references already identify a payment, regardless of its payment day
 // or whether Caja uses the carrier's name and the ERP a generic concept.
 const [values,identified]=await Promise.all([
  fetchSpreadsheetValues(SOURCE_IDS.cash,"'Caja'!A2:Q12000"),
  planningPaymentStates(db,plans)
 ]);
 const source=values.flatMap((v,row)=>{const code=String(v[0]||'').trim().toUpperCase(),date=sheetDate(v[1]),amount=sheetAmount(v[4]);return /^LOG_REC_\d+[A-Z]?$/.test(code)&&date&&amount!==null&&amount>0&&normalized(v[3])==='gasto'&&normalized(v[6])==='servicio de flete'?[{code,date,amount,type:'egreso',concept:v[2]||'',account:v[14]||'',row:row+2,category:'Servicio de Flete'}]:[];});
 const sourceTotalByCode=new Map<string,number>();
 for(const s of source)sourceTotalByCode.set(s.code,(sourceTotalByCode.get(s.code)||0)+Math.round(s.amount*100));
 const settled=new Set(identified.filter((p:Row)=>{const h=Array.isArray(p.logistics_dispatches)?p.logistics_dispatches[0]:p.logistics_dispatches;const total=sourceTotalByCode.get(h.code)||0;return total>0&&Math.round((p.paymentState.paidAmount||0)*100)===total&&p.paymentState.state!=='needs_review';}).map((p:Row)=>(Array.isArray(p.logistics_dispatches)?p.logistics_dispatches[0]:p.logistics_dispatches).code));
 const relevant=source.filter(s=>byCode.has(s.code)&&!settled.has(s.code));if(!relevant.length)return {rows:[],issues:[]};
 const dates=relevant.map(s=>s.date).sort();
 const ledger=await planningRows(db.from('cash_transactions').select('id,type,amount,currency,financial_account_id,concept,category,sub_category,notes,created_at,movement_code,reversal_of_transaction_id,financial_accounts(name)').eq('type','egreso').gte('created_at',dates[0]+'T00:00:00-03:00').lt('created_at',nextDate(dates[dates.length-1])+'T00:00:00-03:00').order('id'));
 const dateFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'});
 const date=(stamp:string)=>{const parts=Object.fromEntries(dateFmt.formatToParts(new Date(stamp)).map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}`;};
 const accountKey=(value:string)=>normalizeAccount(value).replace(/^efectivospesos$/,'efectivopesos');
 const key=(row:any)=>movementFingerprint({...row,account:accountKey(row.account)});
 const ledgerGroups=new Map<string,Row[]>(),sourceGroups=new Map<string,typeof source>();
 for(const row of ledger){if(row.currency!=='ARS'||row.reversal_of_transaction_id)continue;const a=Array.isArray(row.financial_accounts)?row.financial_accounts[0]:row.financial_accounts;const fingerprint=key({...row,date:date(row.created_at),account:a?.name||''});const list=ledgerGroups.get(fingerprint);if(list)list.push(row);else ledgerGroups.set(fingerprint,[row]);}
 for(const row of source){const fingerprint=key(row);const list=sourceGroups.get(fingerprint);if(list)list.push(row);else sourceGroups.set(fingerprint,[row]);}
 const ledgerChunks=chunkArray(ledger.map(t=>t.id),150);
 const [allocResults,linkGroups]=await Promise.all([
  Promise.all(ledgerChunks.map(async chunk=>{const result=await db.from('logistics_freight_payment_allocations').select('transaction_id').in('transaction_id',chunk);if(result.error&&!['42P01','PGRST205'].includes(result.error.code))throw result.error;return (result.data||[]) as Row[];})),
  Promise.all(ledgerChunks.map(chunk=>planningRows(db.from('logistics_dispatch_movements').select('transaction_id,dispatch_id').in('transaction_id',chunk).order('transaction_id'))))
 ]);
 const allocatedIds=new Set<string>();
 allocResults.flat().forEach((a:Row)=>allocatedIds.add(a.transaction_id));
 // A confirmed payment can use a generic concept and contain shares of other LOGs.
 // Recognize it only to suppress a stale source warning, never to create a new link.
 const confirmedSourceKeys=new Map<string,Row[]>(),sourceIdentityCounts=new Map<string,number>();
 const sourceIdentity=(row:Row)=>key({...row,concept:''});
 for(const s of source){const k=sourceIdentity(s);sourceIdentityCounts.set(k,(sourceIdentityCounts.get(k)||0)+1);}
 const linked=new Map<string,string>();
 linkGroups.flat().forEach(l=>linked.set(l.transaction_id,l.dispatch_id));
 for(const tx of ledger){if(tx.currency!=='ARS'||tx.reversal_of_transaction_id)continue;const a=Array.isArray(tx.financial_accounts)?tx.financial_accounts[0]:tx.financial_accounts;const k=sourceIdentity({...tx,date:date(tx.created_at),account:a?.name||''});const list=confirmedSourceKeys.get(k);if(list)list.push(tx);else confirmedSourceKeys.set(k,[tx]);}
 const candidateIds=[...new Set(ledger.filter(t=>allocatedIds.has(t.id)||linked.has(t.id)).map(t=>t.id))];
 const reversedConfirmed=new Set<string>();
 if(candidateIds.length){
  const revGroups=await Promise.all(chunkArray(candidateIds,150).map(chunk=>planningRows(db.from('cash_transactions').select('id,reversal_of_transaction_id').in('reversal_of_transaction_id',chunk).order('id'))));
  revGroups.flat().forEach(r=>reversedConfirmed.add(r.reversal_of_transaction_id));
 }
 const covered=(s:Row)=>{const k=sourceIdentity(s),matches=confirmedSourceKeys.get(k)||[];return sourceIdentityCounts.get(k)===1&&matches.length===1&&!reversedConfirmed.has(matches[0].id)&&(allocatedIds.has(matches[0].id)||linked.get(matches[0].id)===byCode.get(s.code));};
 const rows:Row[]=[],issues:Row[]=[];
 for(const s of relevant){if(covered(s))continue;const fingerprint=key(s),matches=ledgerGroups.get(fingerprint)||[];if(matches.length!==1||sourceGroups.get(fingerprint)?.length!==1){issues.push({code:s.code,row:s.row,amount:s.amount,paymentDate:s.date,message:matches.length?'Coincidencia ambigua: revisar manualmente.':'Pago registrado en Caja; no se identificó su movimiento en el ERP. Revisar importación o referencia del pago.'});continue;}if(allocatedIds.has(matches[0].id))continue;rows.push({dispatchId:byCode.get(s.code),transactionId:matches[0].id,transaction:matches[0],source:{...s,spreadsheetId:SOURCE_IDS.cash},needsClassification:normalized(matches[0].category)!=='servicio de flete'&&normalized(matches[0].sub_category)!=='servicio de flete'});}
 const reversed=new Set<string>();
 if(rows.length){
  const rowRevGroups=await Promise.all(chunkArray(rows.map(x=>x.transactionId),150).map(chunk=>planningRows(db.from('cash_transactions').select('id,reversal_of_transaction_id').in('reversal_of_transaction_id',chunk).order('id'))));
  rowRevGroups.flat().forEach(x=>reversed.add(x.reversal_of_transaction_id));
 }
 return {rows:rows.filter(r=>!reversed.has(r.transactionId)),issues};
}
