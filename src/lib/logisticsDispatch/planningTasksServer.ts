import {settlementTerms} from './settlementAccountingServer';
import {applySettlementTerms} from './settlementAccounting';
import {planningRows} from './planningServer';
type Row=Record<string,any>;
const chunkArray=<T,>(items:T[],size:number):T[][]=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
export type SharedTasksPrefetch={records:Row[];terms:Row[];reviews:Row[]};
export async function prefetchSharedTasksData(db:any,ids:string[]):Promise<SharedTasksPrefetch>{
 if(!ids.length)return {records:[],terms:[],reviews:[]};
 const idChunks=chunkArray(ids,150);
 const [recordGroups,terms,reviews]=await Promise.all([
  Promise.all(idChunks.map(chunk=>planningRows(db.from('logistics_dispatch_liquidations').select('*,support_tickets(title,status,assignee_id,description,created_at)').in('dispatch_id',chunk).order('dispatch_id')))),
  settlementTerms(db,ids),
  Promise.all(idChunks.map(chunk=>planningRows(db.from('logistics_dispatch_review_tasks').select('*,support_tickets(title,status,description)').in('dispatch_id',chunk).order('dispatch_id')))).then(g=>g.flat()).catch((e:any)=>{if(['42P01','PGRST205'].includes(e?.code))return [] as Row[];throw e;})
 ]);
 return {records:recordGroups.flat(),terms,reviews};
}
export async function planningSharedTasks(db:any,plans:Row[],recipient:Row|null,prefetched?:SharedTasksPrefetch){
 if(!plans.length)return {plans:[],liquidations:[],tasks:[]};
 const {records,terms,reviews}=prefetched||await prefetchSharedTasksData(db,plans.map(p=>p.dispatch_id));
 const recordByDispatch=new Map<string,Row>();
 for(const r of records)if(!recordByDispatch.has(r.dispatch_id))recordByDispatch.set(r.dispatch_id,r);
 const approvedPlans=plans.map(p=>{const approved=recordByDispatch.get(p.dispatch_id),state=p.paymentState;if(!approved||!state)return p;const difference=state.paidAmount!==null?Math.round((state.paidAmount-Number(approved.total))*100)/100:null,minorDifference=difference!==null&&difference!==0&&state.paidAmount>0&&Math.abs(difference)<100?difference:null,partial=state.paidAmount!==null&&Math.round(state.paidAmount*100)<Math.round(Number(approved.total)*100)&&minorDifference===null;return {...p,paymentState:{...state,expectedAmount:Number(approved.total),remainingAmount:minorDifference!==null?0:Math.max(0,Number(approved.total)-(state.paidAmount||0)),minorDifference,state:state.state==='needs_review'?state.state:partial?'partial':state.state,liquidated:!partial&&state.liquidated}};});
 const adjusted=applySettlementTerms(approvedPlans,terms,records);
 const adjustedByDispatch=new Map<string,Row>(adjusted.map(p=>[p.dispatch_id,p]));
 const liquidations=records.map(r=>{const adj=adjustedByDispatch.get(r.dispatch_id);return {...r.fee,...(adj?.settlementTerms?{total:Number(adj.settlementTerms.net_amount),deductions:adj.settlementTerms.deductions}:{}),dispatchId:r.dispatch_id,status:adj?.paymentState?.liquidated?'paid':'ready',supportTicketId:r.support_ticket_id};});
 const tasks:Row[]=records.map(r=>{const adj=adjustedByDispatch.get(r.dispatch_id),t=Array.isArray(r.support_tickets)?r.support_tickets[0]:r.support_tickets;return {id:r.support_ticket_id,dispatchId:r.dispatch_id,assigneeId:t?.assignee_id||recipient?.id,assigneeName:recipient?.name||'Administración',title:t?.title||'Revisar pago de flete',summary:t?.description||'',amount:adj?.paymentState?.expectedAmount??Number(r.total),status:t?.status==='closed'?'completed':'pending',paymentRecorded:adj?.paymentState?.liquidated===true,createdAt:t?.created_at||r.approved_at,href:'/incidencias/'+r.support_ticket_id};});
 const taskDispatchIds=new Set(tasks.map(t=>t.dispatchId));
 for(const r of reviews){
  if(taskDispatchIds.has(r.dispatch_id))continue;
  taskDispatchIds.add(r.dispatch_id);
  const adj=adjustedByDispatch.get(r.dispatch_id),t=Array.isArray(r.support_tickets)?r.support_tickets[0]:r.support_tickets;
  tasks.push({id:r.support_ticket_id,dispatchId:r.dispatch_id,assigneeId:recipient?.id,assigneeName:recipient?.name||'Administración',title:t?.title||'Revisar flete',summary:t?.description||'',amount:adj?.paymentState?.expectedAmount??null,status:t?.status==='closed'?'completed':'pending',paymentRecorded:adj?.paymentState?.liquidated===true,createdAt:r.created_at,href:'/incidencias/'+r.support_ticket_id});
 }
 return {plans:adjusted,liquidations,tasks};
}
