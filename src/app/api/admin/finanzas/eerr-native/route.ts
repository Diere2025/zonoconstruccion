import {NextResponse} from 'next/server';
import {requireFinanceAdmin} from '@/lib/financeAdminAccess';
import {costDatabase} from '@/lib/costs/server';
import {GET as marginReport} from '../../rentabilidad-diaria/route';
import {partnerAssignments} from '@/lib/financialOperations/partnerReporting';
import {readBatches} from '@/lib/financialOperations/readBatches';
import {buildReport,displayDate,localToday,localYesterday,period,validateProvisions,type CurrencyExchangeResult,type Movement,type Sale} from '@/lib/eerrNative/model';
import {validateExchangeReview,type ExchangeReview} from '@/lib/eerrNative/exchanges';
import {metaCostStart} from '@/lib/eerrNative/advertising';
import {readAdvertising} from '@/lib/eerrNative/advertisingServer';
export const runtime='edge';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:Request){
 const denied=await requireFinanceAdmin(request);if(denied)return reply({error:denied.error},denied.status);
 try{
  const url=new URL(request.url),latestDay=localYesterday();
  if(url.searchParams.get('action')==='access')return reply({success:true});
  const p=period(url.searchParams.get('month')||'',latestDay,url.searchParams.get('until')??undefined);const db=costDatabase();
  const marginUrl=new URL(request.url);marginUrl.searchParams.set('from',p.start);marginUrl.searchParams.set('to',p.cutoff);marginUrl.searchParams.set('mode','historical');
  const next=new Date(Date.parse(p.cutoff+'T12:00:00Z')+86400000).toISOString().slice(0,10);

  const fetchPeriodTransactions=async()=>{
    const list:any[]=[];
    for(let offset=0;;offset+=500){
      const r=await db.from('cash_transactions').select('id,movement_code,created_at,concept,category,type,amount,currency,business_unit,reversal_of_transaction_id').gte('created_at',p.start+'T00:00:00-03:00').lt('created_at',next+'T00:00:00-03:00').order('id').range(offset,offset+499);
      if(r.error)throw new Error(r.error.message);
      list.push(...r.data);
      if(r.data.length<500)break;
    }
    return list;
  };
  const fetchFxOps=async()=>{
    const results:CurrencyExchangeResult[]=[];
    for(let offset=0;;offset+=500){
      const fxOps=await db.from('financial_operations').select('id,detail').eq('operation_type','currency_exchange').eq('status','posted').order('id').range(offset,offset+499);
      if(fxOps.error)break;
      for(const op of fxOps.data||[]){
        const input=(op.detail as {input?:Record<string,unknown>}|null)?.input;
        const day=typeof input?.effective_date==='string'?input.effective_date:'';
        const diff=Number(input?.exchange_difference_ars||0);
        if(!day||day<p.start||day>p.cutoff||!Number.isFinite(diff)||diff===0)continue;
        results.push({
          id:op.id,
          day,
          code:`FX-${op.id.slice(0,8).toUpperCase()}`,
          concept:typeof input?.concept==='string'&&input.concept?input.concept:'Compra / Venta de Moneda Extranjera',
          amountArs:diff,
          category:typeof input?.exchange_difference_category==='string'&&input.exchange_difference_category?input.exchange_difference_category:undefined,
        });
      }
      if((fxOps.data||[]).length<500)break;
    }
    return results;
  };
  const fetchCompOps=async()=>{
    const list:Movement[]=[];
    for(let offset=0;;offset+=500){
      const compOps=await db.from('financial_operations').select('id,effective_date,detail').eq('operation_type','partner_equity').eq('status','posted').gte('effective_date',p.start).lte('effective_date',p.cutoff).order('id').range(offset,offset+499);
      if(compOps.error)break;
      for(const op of compOps.data||[]){
        const detail=(op.detail as Record<string,unknown>|null)||{};
        const input=(detail.input as Record<string,unknown>|undefined)||{};
        if(input.action!=='reimbursement'||input.reimbursement_mode!=='compensation')continue;
        const day=typeof input.effective_date==='string'&&input.effective_date?input.effective_date:String(op.effective_date||'');
        const amount=Number(input.amount||0);
        const category=String(detail.expense_category||input.category||'').trim();
        if(!day||day<p.start||day>p.cutoff||!Number.isFinite(amount)||amount<=0||!category)continue;
        const conceptLabel=[detail.expense_concept||input.concept,input.reference].map(v=>String(v||'').trim()).filter(Boolean).join(' · ')||'Compensación por gasto de socio';
        list.push({
          id:op.id,
          code:`COMP-${op.id.slice(0,8).toUpperCase()}`,
          day,
          concept:conceptLabel,
          category,
          type:'egreso',
          amount,
          personal:0,
          currency:String(detail.withdrawal_currency||'ARS'),
          businessUnit:String(detail.business_unit||input.business_unit||'ZONO'),
          reversed:false,
        });
      }
      if((compOps.data||[]).length<500)break;
    }
    return list;
  };

  // Wave 1: run all independent data sources in parallel
  const [marginResponse,config,advertising,raw,payroll,exchangeResults,compMovements]=await Promise.all([
    marginReport(new Request(marginUrl,{headers:request.headers})),
    db.from('eerr_monthly_provisions').select('provisions,version,updated_at').eq('month',p.start).maybeSingle(),
    p.start>=metaCostStart?readAdvertising(db,request,p.days):undefined,
    fetchPeriodTransactions(),
    db.from('payroll_months').select('costs,closed').eq('month',p.month).maybeSingle(),
    fetchFxOps(),
    fetchCompOps(),
  ]);
  const margin=await marginResponse.json();if(!marginResponse.ok)throw new Error(margin.error||'No se pudo leer rentabilidad.');
  const missingMigration=!!config.error&&['42P01','PGRST205'].includes(config.error.code);if(config.error&&!missingMigration)throw new Error(config.error.message);
  const missingPayroll=!!payroll.error&&['42P01','PGRST205'].includes(payroll.error.code);
  if(payroll.error&&!missingPayroll)throw new Error('No se pudo verificar la liquidación de sueldos.');

  const sales=margin.orders as Sale[];
  const rawIds=raw.map(r=>r.id);
  const candidatePayrollIds=!missingPayroll
    ? raw.filter(r=>!r.reversal_of_transaction_id&&r.type==='egreso'&&['Sueldos','Eventuales','Impuestos','IIGG','Gastos Operativos'].includes(r.category||'')).map(r=>r.id)
    : [];
  const exchangeSaleIds=sales.filter(sale=>sale.exchange).map(sale=>sale.id);

  // Wave 2: run all dependent lookups in parallel
  const reversed=new Set<string>();
  const payrollLinkById=new Map<string,{month:string;target:string|null;payroll:boolean|null}>();
  const reviews=new Map<string,ExchangeReview>();
  let canReviewExchanges=true;

  const [,assignments]=await Promise.all([
    readBatches(rawIds,async ids=>{for(let offset=0;;offset+=500){const r=await db.from('cash_transactions').select('id,reversal_of_transaction_id').in('reversal_of_transaction_id',ids).order('id').range(offset,offset+499);if(r.error)throw new Error(r.error.message);r.data.forEach(x=>reversed.add(x.reversal_of_transaction_id));if(r.data.length<500)break;}}),
    partnerAssignments(db,rawIds),
    candidatePayrollIds.length?readBatches(candidatePayrollIds,async ids=>{
      const links=await db.from('payroll_payments').select('id,month,target,payroll').eq('closed',true).in('id',ids);
      if(links.error)throw new Error('No se pudieron conciliar los pagos de sueldos.');
      for(const link of links.data)payrollLinkById.set(link.id,link);
    }):Promise.resolve(),
    exchangeSaleIds.length?readBatches(exchangeSaleIds,async ids=>{
      const {data,error}=await db.from('eerr_exchange_reviews').select('order_id,status,supplier,recognized_amount,note,version').in('order_id',ids);
      if(error){
        if(['42P01','PGRST205'].includes(error.code)){canReviewExchanges=false;return;}
        throw error;
      }
      for(const {order_id,...review} of data) reviews.set(order_id,review as ExchangeReview);
    }):Promise.resolve(),
  ]);

  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'});
  const movements:Movement[]=raw.map(r=>{
    const isRev=!!r.reversal_of_transaction_id||reversed.has(r.id);
    const movement:Movement={id:r.id,code:r.movement_code||r.id,day:fmt.format(new Date(r.created_at)),concept:r.concept||'',category:r.category||'',type:r.type,amount:Number(r.amount),personal:(assignments.get(r.id)||[]).reduce((n,a)=>n+a.amount,0),currency:r.currency||'',businessUnit:r.business_unit||'',reversed:isRev};
    if(!isRev){
      const link=payrollLinkById.get(r.id);
      if(link&&(link.target||link.payroll)){
        movement.payrollMonth=link.month;
        movement.unmatchedPayroll=!link.target;
      }
    }
    return movement;
  });
  movements.push(...compMovements);
  const provisions=validateProvisions(config.data?.provisions||{});
  const report=buildReport(p.month,sales,movements,provisions,latestDay,p.cutoff,reviews,advertising,exchangeResults,payroll.data?.closed?payroll.data.costs:{});
  if(missingPayroll)report.notices.push('El módulo de sueldos aún no está instalado. Se mantienen las precargas y los movimientos.');
  else if(payroll.data?.closed===false)report.notices.push('Hay una liquidación en borrador. El EERR usa las precargas y los movimientos hasta que confirmes el período.');
  const allExclusions=(margin.exclusions||[]) as {code:string;reason:string;scope:string;affectsResult?:boolean}[];
  const exclusions=allExclusions.filter(e=>e.affectsResult!==false);
  const omittedOrders=allExclusions.filter(e=>e.affectsResult===false);
  // A missing or conflicting delivery date must not silently yield a complete result.
  if(exclusions.length){report.issues.push(...exclusions.map(e=>({reference:e.code,reason:e.reason.replace(/\b\d{4}-\d{2}-\d{2}\b/g,displayDate)})));report.status='incomplete';report.totals.result=null;}
  return reply({...report,advertising,omittedOrders,provisions,version:config.data?.version||0,canSave:!missingMigration,canReviewExchanges,costUpdatedAt:margin.updatedAt,generatedAt:new Date().toISOString(),migrationNotice:missingMigration?'Falta habilitar la precarga mensual en la base de datos.':null});
 }catch(e){return reply({error:e instanceof Error?e.message:'No se pudo calcular el EERR nativo.'},400);}
}
export async function PATCH(request:Request){
 const denied=await requireFinanceAdmin(request);if(denied)return reply({error:denied.error},denied.status);
 try{
  const {orderId,review:input}=await request.json();
  if(typeof orderId!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(orderId))throw new Error('Pedido inválido.');
  const {version,...review}=validateExchangeReview(input);
  const db=costDatabase();
  const {data,error}=await db.auth.getUser(request.headers.get('authorization')!.replace(/^Bearer\s+/i,''));
  if(error||!data.user)return reply({error:'La sesión venció.'},401);
  const saved=await db.rpc('save_eerr_exchange_review',{p_actor:data.user.id,p_order:orderId,p_version:version,p_review:review});
  if(saved.error)return reply({error:saved.error.message},saved.error.code==='40001'?409:saved.error.code==='42501'?403:400);
  const {status,supplier,recognized_amount,note,version:nextVersion}=saved.data;
  return reply({review:{status,supplier,recognized_amount,note,version:nextVersion}});
 }catch(e){return reply({error:e instanceof Error?e.message:'No se pudo guardar la revisión.'},400);}
}
export async function PUT(request:Request){
 const denied=await requireFinanceAdmin(request);if(denied)return reply({error:denied.error},denied.status);
 try{const body=await request.json(),p=period(body.month,localToday()),provisions=validateProvisions(body.provisions);if(!Number.isSafeInteger(body.version)||body.version<0)throw new Error('Versión inválida.');
  const db=costDatabase(),token=request.headers.get('authorization')!.replace(/^Bearer\s+/i,'');const auth=await db.auth.getUser(token);if(auth.error||!auth.data.user)return reply({error:'La sesión venció.'},401);
  const r=await db.rpc('save_eerr_provisions',{p_actor:auth.data.user.id,p_month:p.start,p_version:body.version,p_provisions:provisions});if(r.error)return reply({error:r.error.message},r.error.code==='40001'?409:400);
  return reply({saved:true,version:r.data.version});
 }catch(e){return reply({error:e instanceof Error?e.message:'No se pudo guardar la precarga.'},400);}
}
