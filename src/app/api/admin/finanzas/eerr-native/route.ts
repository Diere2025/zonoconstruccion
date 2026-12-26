import {NextResponse} from 'next/server';
import {requireFinanceAdmin} from '@/lib/financeAdminAccess';
import {costDatabase,readCosts} from '@/lib/costs/server';
import {GET as marginReport} from '../../rentabilidad-diaria/route';
import {partnerAssignments} from '@/lib/financialOperations/partnerReporting';
import {readBatches} from '@/lib/financialOperations/readBatches';
import {buildReport,displayDate,localToday,localYesterday,period,validateHolidays,validateProvisions,type CurrencyExchangeResult,type Movement,type Sale,type ScrapRecoveryIncome} from '@/lib/eerrNative/model';
import {analyzeExchangeDetail,validateExchangeReview,type ExchangeReview,type FactoryDisposition,type FaultResponsibility,type LinkedExchangeContext,type LinkedReturnedItem,type PureReturnImpact} from '@/lib/eerrNative/exchanges';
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

type CashTransactionRow = {
  id: string;
  movement_code?: string | null;
  created_at: string;
  concept?: string | null;
  category?: string | null;
  type: string;
  amount: number | string;
  currency?: string | null;
  business_unit?: string | null;
  reversal_of_transaction_id?: string | null;
};
type ClaimLinkRow = {
  id: string;
  claim_code?: string | null;
  order_id?: string | null;
  order_code?: string | null;
  claim_category?: string | null;
  decision_type?: string | null;
  detail?: string | null;
  return_exchange_id?: string | null;
  exchange_order_id?: string | null;
  exchange_order_code?: string | null;
  customer_name?: string | null;
  workflow_stage?: string | null;
};
type ReturnExchangeRow = {
  id: string;
  order_id?: string | null;
  claim_id?: string | null;
  claim_code?: string | null;
  type?: string | null;
  status?: string | null;
  refund_amount?: number | string | null;
  exchange_amount?: number | string | null;
  difference_amount?: number | string | null;
  resolution_message?: string | null;
  created_at: string;
};
type ReturnItemRow = {
  id: string;
  return_id: string;
  product_id?: string | null;
  quantity?: number | string | null;
  unit_price?: number | string | null;
  restock_action?: string | null;
  fault_responsibility?: string | null;
  factory_disposition?: string | null;
  responsible_name?: string | null;
};
type WarrantyClaimRow = {
  id: string;
  return_id?: string | null;
  claim_id?: string | null;
  ticket_code?: string | null;
  product_id?: string | null;
  supplier_id?: string | null;
  supplier_name?: string | null;
  supplier_claim_status?: string | null;
  customer_resolution?: string | null;
  recovered_amount?: number | string | null;
};
type PureOrderRow = {
  id: string;
  legacy_code?: string | null;
  customer_name?: string | null;
};
type ExchangeOrderDetailRow = {
  id: string;
  delivery_detail?: string | null;
  delivery_notes?: string | null;
};

  const fetchPeriodTransactions=async()=>{
    const list:CashTransactionRow[]=[];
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
  const fetchScrapRecoveries=async()=>{
    const list:ScrapRecoveryIncome[]=[];
    for(let offset=0;;offset+=500){
      const r=await db.from('supplier_service_documents')
        .select('bill_id,document_type,description,eerr_impact,eerr_amount,bill:supplier_bills!inner(id,number,bill_date,currency,declared_total,status,supplier:suppliers(name))')
        .eq('document_type','Nota de Crédito')
        .eq('eerr_impact','scrap_recovery')
        .eq('bill.status','Conciliado')
        .gte('bill.bill_date',p.start)
        .lte('bill.bill_date',p.cutoff)
        .order('bill_id')
        .range(offset,offset+499);
      if(r.error){
        if(['42P01','PGRST205','42703'].includes(r.error.code||''))break;
        throw new Error(r.error.message);
      }
      for(const row of r.data||[]){
        const bill=Array.isArray(row.bill)?row.bill[0]:row.bill;
        if(!bill||bill.status!=='Conciliado')continue;
        const day=String(bill.bill_date||'');
        if(!day||day<p.start||day>p.cutoff)continue;
        const supplier=Array.isArray(bill.supplier)?bill.supplier[0]:bill.supplier;
        const amount=Number(row.eerr_amount??bill.declared_total??0);
        if(!Number.isFinite(amount)||amount<=0)continue;
        const cleanNumber=String(bill.number||'').replace(/^Nota de Crédito\s*·\s*/i,'').trim()||String(bill.id||'').slice(0,8);
        list.push({
          id:String(row.bill_id),
          day,
          reference:`NC ${cleanNumber}`,
          supplierName:String(supplier?.name||'').trim(),
          amount,
          currency:String(bill.currency||'ARS'),
          note:String(row.description||'').trim()||'Recupero de scrap',
        });
      }
      if((r.data||[]).length<500)break;
    }
    return list;
  };

  // Wave 1: run all independent data sources in parallel
  const fetchProvisions=async()=>{
    const primary=await db.from('eerr_monthly_provisions').select('provisions,holidays,version,updated_at').eq('month',p.start).maybeSingle();
    if(primary.error?.code==='42703'){
      const fallback=await db.from('eerr_monthly_provisions').select('provisions,version,updated_at').eq('month',p.start).maybeSingle();
      return {...fallback,data:fallback.data?{...fallback.data,holidays:[]}:null};
    }
    return primary;
  };
  const [marginResponse,config,advertising,raw,payroll,exchangeResults,compMovements,scrapRecoveries]=await Promise.all([
    marginReport(new Request(marginUrl,{headers:request.headers})),
    fetchProvisions(),
    p.start>=metaCostStart?readAdvertising(db,request,p.days):undefined,
    fetchPeriodTransactions(),
    db.from('payroll_months').select('costs,closed').eq('month',p.month).maybeSingle(),
    fetchFxOps(),
    fetchCompOps(),
    fetchScrapRecoveries(),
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
  const claimsByExchangeOrder=new Map<string,ClaimLinkRow>();
  const exchangeOrderDetails=new Map<string,ExchangeOrderDetailRow>();
  const pureReturnRows:ReturnExchangeRow[]=[];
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
      const {data,error}=await db.from('eerr_exchange_reviews').select('order_id,status,supplier,recognized_amount,restored_cost,note,version').in('order_id',ids);
      if(error){
        if(['42P01','PGRST205'].includes(error.code)){canReviewExchanges=false;return;}
        // Backward-compatibility if v305 column wasn't applied yet
        if(error.code==='42703'){
          const fallback=await db.from('eerr_exchange_reviews').select('order_id,status,supplier,recognized_amount,note,version').in('order_id',ids);
          if(fallback.error)throw fallback.error;
          for(const {order_id,...review} of fallback.data||[]) reviews.set(order_id,{...review,restored_cost:null} as ExchangeReview);
          return;
        }
        throw error;
      }
      for(const {order_id,...review} of data||[]) reviews.set(order_id,{...review,restored_cost:review.restored_cost??null} as ExchangeReview);
    }):Promise.resolve(),
    exchangeSaleIds.length?readBatches(exchangeSaleIds,async ids=>{
      const {data,error}=await db.from('customer_claims').select('id,claim_code,order_id,order_code,claim_category,decision_type,detail,return_exchange_id,exchange_order_id,exchange_order_code').in('exchange_order_id',ids);
      if(error){
        if(['42P01','PGRST205','42703'].includes(error.code))return;
        throw error;
      }
      for(const claim of data||[]){
        if(claim.exchange_order_id&&!claimsByExchangeOrder.has(claim.exchange_order_id)){
          claimsByExchangeOrder.set(claim.exchange_order_id,claim);
        }
      }
    }):Promise.resolve(),
    exchangeSaleIds.length?readBatches(exchangeSaleIds,async ids=>{
      const {data,error}=await db.from('orders').select('id,delivery_detail,delivery_notes').in('id',ids);
      if(error){
        if(['42P01','PGRST205','42703'].includes(error.code))return;
        throw error;
      }
      for(const ord of (data||[]) as ExchangeOrderDetailRow[]){
        exchangeOrderDetails.set(ord.id,ord);
      }
    }):Promise.resolve(),
    (async()=>{
      const {data,error}=await db.from('returns_exchanges').select('id,order_id,claim_id,claim_code,type,status,refund_amount,exchange_amount,difference_amount,resolution_message,created_at').eq('type','devolucion').gte('created_at',p.start+'T00:00:00-03:00').lt('created_at',next+'T00:00:00-03:00');
      if(error){
        if(['42P01','PGRST205','42703'].includes(error.code))return;
        throw error;
      }
      for(const row of data||[]){
        const st=String(row.status||'').trim().toLowerCase();
        if(st==='resuelto'||st==='completado')pureReturnRows.push(row);
      }
    })(),
  ]);

  // Wave 3: Enrich linked exchanges & pure returns with return_items, warranties, and product unit costs
  const exchangeContexts=new Map<string,LinkedExchangeContext>();
  const pureReturns:PureReturnImpact[]=[];
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'});

  const claimReturnIds=new Set<string>();
  for(const claim of claimsByExchangeOrder.values()){
    if(claim.return_exchange_id)claimReturnIds.add(claim.return_exchange_id);
  }
  const pureReturnClaimIds=[...new Set(pureReturnRows.map(r=>r.claim_id).filter(Boolean))] as string[];
  const pureReturnOrderIds=[...new Set(pureReturnRows.map(r=>r.order_id).filter(Boolean))] as string[];

  const returnsById=new Map<string,ReturnExchangeRow>();
  for(const r of pureReturnRows)returnsById.set(r.id,r);
  const pureClaimsById=new Map<string,ClaimLinkRow>();
  const pureOrdersById=new Map<string,PureOrderRow>();

  const missingReturnIds=[...claimReturnIds].filter(id=>!returnsById.has(id));
  if(missingReturnIds.length||pureReturnClaimIds.length||pureReturnOrderIds.length){
    await Promise.all([
      missingReturnIds.length?readBatches(missingReturnIds,async ids=>{
        const {data,error}=await db.from('returns_exchanges').select('id,order_id,claim_id,claim_code,type,status,refund_amount,exchange_amount,difference_amount,resolution_message,created_at').in('id',ids);
        if(error&&!['42P01','PGRST205','42703'].includes(error.code))throw error;
        for(const r of data||[])returnsById.set(r.id,r);
      }):Promise.resolve(),
      pureReturnClaimIds.length?readBatches(pureReturnClaimIds,async ids=>{
        const {data,error}=await db.from('customer_claims').select('id,claim_code,order_code,customer_name,exchange_order_id,workflow_stage').in('id',ids);
        if(error&&!['42P01','PGRST205','42703'].includes(error.code))throw error;
        for(const c of data||[])pureClaimsById.set(c.id,c);
      }):Promise.resolve(),
      pureReturnOrderIds.length?readBatches(pureReturnOrderIds,async ids=>{
        const {data,error}=await db.from('orders').select('id,legacy_code,customer_name').in('id',ids);
        if(error&&!['42P01','PGRST205','42703'].includes(error.code))throw error;
        for(const o of data||[])pureOrdersById.set(o.id,o);
      }):Promise.resolve(),
    ]);
  }

  // Exclude pure returns that actually belong to a claim with a CAMB order (avoid double-counting)
  const effectivePureReturns=pureReturnRows.filter(r=>{
    if(claimReturnIds.has(r.id))return false;
    const linkedClaim=r.claim_id?pureClaimsById.get(r.claim_id):null;
    if(linkedClaim?.exchange_order_id)return false;
    if(linkedClaim?.workflow_stage==='anulado'||linkedClaim?.workflow_stage==='rechazado')return false;
    return true;
  });

  const allReturnIds=[...new Set([...claimReturnIds,...effectivePureReturns.map(r=>r.id)])];
  if(allReturnIds.length||claimsByExchangeOrder.size||exchangeOrderDetails.size){
    const returnItemsByReturnId=new Map<string,ReturnItemRow[]>();
    const warrantiesByReturnId=new Map<string,WarrantyClaimRow[]>();

    if(allReturnIds.length){
      await Promise.all([
        readBatches(allReturnIds,async ids=>{
          const res=await db.from('return_items').select('id,return_id,product_id,quantity,unit_price,restock_action,fault_responsibility,factory_disposition,responsible_name').in('return_id',ids);
          let rows:ReturnItemRow[]|null=res.data as ReturnItemRow[]|null;
          let err=res.error;
          if(err?.code==='42703'){
            const fallback=await db.from('return_items').select('id,return_id,product_id,quantity,unit_price,restock_action').in('return_id',ids);
            rows=fallback.data as ReturnItemRow[]|null;
            err=fallback.error;
          }
          if(err&&!['42P01','PGRST205'].includes(err.code))throw err;
          for(const item of rows||[]){
            const arr=returnItemsByReturnId.get(item.return_id)||[];
            arr.push(item);
            returnItemsByReturnId.set(item.return_id,arr);
          }
        }),
        readBatches(allReturnIds,async ids=>{
          const res=await db.from('warranty_claims').select('id,return_id,claim_id,ticket_code,product_id,supplier_id,supplier_name,supplier_claim_status,customer_resolution,recovered_amount').in('return_id',ids);
          let rows:WarrantyClaimRow[]|null=res.data as WarrantyClaimRow[]|null;
          let err=res.error;
          if(err?.code==='42703'){
            const fallback=await db.from('warranty_claims').select('id,return_id,product_id,supplier_id,supplier_claim_status,customer_resolution').in('return_id',ids);
            rows=fallback.data as WarrantyClaimRow[]|null;
            err=fallback.error;
          }
          if(err&&!['42P01','PGRST205'].includes(err.code))throw err;
          for(const w of rows||[]){
            if(!w.return_id)continue;
            const arr=warrantiesByReturnId.get(w.return_id)||[];
            arr.push(w);
            warrantiesByReturnId.set(w.return_id,arr);
          }
        }),
      ]);
    }

    const returnedProdIds=[...new Set([...returnItemsByReturnId.values()].flat().map(i=>i.product_id).filter(Boolean))] as string[];
    const warrantySupplierIds=new Set<string>([...warrantiesByReturnId.values()].flat().map(w=>w.supplier_id).filter(Boolean) as string[]);
    const productsById=new Map<string,{id:string;name:string;cost_price:number|null}>();
    const productSupplierMap=new Map<string,string>();
    const suppliersById=new Map<string,string>();

    if(returnedProdIds.length){
      await Promise.all([
        readBatches(returnedProdIds,async ids=>{
          const {data,error}=await db.from('products').select('id,name,cost_price').in('id',ids);
          if(error&&!['42P01','PGRST205','42703'].includes(error.code))throw error;
          for(const prod of data||[])productsById.set(prod.id,{id:prod.id,name:prod.name||'',cost_price:prod.cost_price!=null?Number(prod.cost_price):null});
        }),
        readBatches(returnedProdIds,async ids=>{
          const {data,error}=await db.from('product_supplier_relations').select('product_id,supplier_id').in('product_id',ids);
          if(error&&!['42P01','PGRST205','42703'].includes(error.code))return;
          for(const rel of data||[]){
            if(rel.product_id&&rel.supplier_id&&!productSupplierMap.has(rel.product_id)){
              productSupplierMap.set(rel.product_id,rel.supplier_id);
              warrantySupplierIds.add(rel.supplier_id);
            }
          }
        }),
      ]);
    }

    const supplierIds=[...warrantySupplierIds];
    if(supplierIds.length){
      await readBatches(supplierIds,async ids=>{
        const {data,error}=await db.from('suppliers').select('id,name').in('id',ids);
        if(error&&!['42P01','PGRST205','42703'].includes(error.code))return;
        for(const sup of data||[])suppliersById.set(sup.id,String(sup.name||'').trim());
      });
    }

    // Build cost lookup from margin.costDetails + full cost engine if any returned product wasn't in margin.costDetails
    const normName=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');
    type CostItem={id?:string|null;equivalentIds?:string[];name?:string;material?:number|null};
    let costCatalog:CostItem[]=Array.isArray(margin.costDetails)?margin.costDetails:[];
    const lookupEngineCost=(catalog:CostItem[],productId:string|null,productName:string):number|null=>{
      if(productId){
        const byId=catalog.find(c=>c.id===productId||(Array.isArray(c.equivalentIds)&&c.equivalentIds.includes(productId)));
        if(byId&&byId.material!=null&&Number.isFinite(Number(byId.material)))return Number(byId.material);
      }
      if(productName){
        const target=normName(productName);
        if(target){
          const byName=catalog.find(c=>c.name&&normName(c.name)===target);
          if(byName&&byName.material!=null&&Number.isFinite(Number(byName.material)))return Number(byName.material);
        }
      }
      return null;
    };

    const needsFullCatalog=returnedProdIds.some(pid=>{
      const prod=productsById.get(pid);
      return lookupEngineCost(costCatalog,pid,prod?.name||'')===null;
    });
    if(needsFullCatalog&&typeof readCosts==='function'){
      try{
        const fullCosts=await readCosts(db);
        if(Array.isArray(fullCosts?.current)&&fullCosts.current.length){
          costCatalog=[...costCatalog,...fullCosts.current];
        }
      }catch{
        // Fallback to margin.costDetails & products.cost_price
      }
    }

    const mapReturnItems=(rawItems:ReturnItemRow[]):{items:LinkedReturnedItem[];returnedCost:number;restockableReturnedCost:number;returnedCostComplete:boolean}=>{
      let returnedCost=0;
      let restockableReturnedCost=0;
      let returnedCostComplete=true;
      const items:LinkedReturnedItem[]=rawItems.map(ri=>{
        const prod=ri.product_id?productsById.get(ri.product_id):null;
        const productName=prod?.name||'Producto devuelto';
        const qty=Number(ri.quantity||0);
        const engineUnit=lookupEngineCost(costCatalog,ri.product_id||null,productName);
        const fallbackUnit=prod&&prod.cost_price!=null&&prod.cost_price>0?prod.cost_price:null;
        const unitCost=engineUnit!==null?engineUnit:fallbackUnit;
        const costSource=engineUnit!==null?'Motor de costos (materiales / compra)':fallbackUnit!==null?'Costo catálogo producto':'Sin costo identificado';
        const totalCost=unitCost!==null&&qty>0?Math.round(unitCost*qty*100)/100:null;
        const restockAction=ri.restock_action==='descarte_defectuoso'?'descarte_defectuoso':'reingreso_stock';
        const faultResponsibility=(['cliente','proveedor','fabrica','fletero','zono'].includes(String(ri.fault_responsibility||''))
          ?String(ri.fault_responsibility)
          :(restockAction==='reingreso_stock'?'cliente':'zono')) as FaultResponsibility;
        const factoryDisposition=(['inutilizable','para_reparar','recuperable'].includes(String(ri.factory_disposition||''))
          ?String(ri.factory_disposition)
          :null) as FactoryDisposition|null;
        const supplierFromRel=ri.product_id&&productSupplierMap.get(ri.product_id)?suppliersById.get(productSupplierMap.get(ri.product_id)!)||'':'';
        const responsibleName=String(ri.responsible_name||'').trim()||(faultResponsibility==='proveedor'?supplierFromRel:'');
        if(totalCost!==null){
          returnedCost+=totalCost;
          if(restockAction==='reingreso_stock')restockableReturnedCost+=totalCost;
        }else if(qty>0){
          returnedCostComplete=false;
        }
        return {
          productId:ri.product_id||null,
          productName,
          quantity:qty,
          unitPrice:Number(ri.unit_price||0),
          unitCost,
          totalCost,
          costSource,
          restockAction,
          faultResponsibility,
          factoryDisposition,
          responsibleName,
        };
      });
      return {
        items,
        returnedCost:Math.round(returnedCost*100)/100,
        restockableReturnedCost:Math.round(restockableReturnedCost*100)/100,
        returnedCostComplete,
      };
    };

    const exchangeSalesById=new Map<string,Sale>(sales.filter(s=>s.exchange).map(s=>[s.id,s]));
    const contextExchangeIds=new Set<string>([...claimsByExchangeOrder.keys(),...exchangeOrderDetails.keys()]);
    for(const exchangeOrderId of contextExchangeIds){
      const claim=claimsByExchangeOrder.get(exchangeOrderId)||null;
      const ordDetailRow=exchangeOrderDetails.get(exchangeOrderId)||null;
      const orderDetailText=[ordDetailRow?.delivery_detail,ordDetailRow?.delivery_notes]
        .map(v=>String(v||'').trim())
        .filter((v,idx,arr)=>Boolean(v)&&arr.indexOf(v)===idx)
        .join('\n');
      const claimDetailText=String(claim?.detail||'').trim();
      if(!claim&&!orderDetailText)continue;

      const ret=claim?.return_exchange_id?returnsById.get(claim.return_exchange_id):null;
      const rawItems=ret?returnItemsByReturnId.get(ret.id)||[]:[];
      const warranties=ret?warrantiesByReturnId.get(ret.id)||[]:[];
      const mapped=mapReturnItems(rawItems);
      const warrantyStatus=warranties.length?String(warranties[0].supplier_claim_status||''):null;
      const warrantyTicketCode=warranties.length&&warranties[0].ticket_code?String(warranties[0].ticket_code):null;
      const warrantyRecoveredAmount=warranties.reduce((sum,w)=>sum+(w.recovered_amount!=null&&Number(w.recovered_amount)>0?Number(w.recovered_amount):0),0);
      const warrantySupplierName=warranties.length?(String(warranties[0].supplier_name||'').trim()||(warranties[0].supplier_id?suppliersById.get(warranties[0].supplier_id)||'':'')):'';
      const firstDamaged=mapped.items.find(i=>i.restockAction==='descarte_defectuoso');
      const linkedSupplier=firstDamaged?.responsibleName||warrantySupplierName||mapped.items.find(i=>i.responsibleName)?.responsibleName||'';
      const saleLines=exchangeSalesById.get(exchangeOrderId)?.lines?.filter(l=>!l.discount).map(l=>l.name)||[];
      const detailHint=analyzeExchangeDetail({
        orderDetail:orderDetailText,
        claimDetail:claimDetailText,
        productNames:saleLines,
        linkedSupplier,
      });
      const extractedClaimCode=String(claim?.claim_code||'').trim()||(orderDetailText.match(/\bREC\d+\b/i)?.[0]?.toUpperCase()||'');
      const extractedOrigOrder=String(claim?.order_code||'').trim()||(orderDetailText.match(/\b(?:JS|LK|PJ|DB|MV|ML)\d+\b/i)?.[0]?.toUpperCase()||'');
      const suggestedSupplier=linkedSupplier||detailHint?.suggestedSupplier||'';
      const suggestedResponsibility=firstDamaged?.faultResponsibility||(warranties.length?'proveedor':mapped.items[0]?.faultResponsibility??null);
      exchangeContexts.set(exchangeOrderId,{
        claimId:claim?.id||null,
        claimCode:extractedClaimCode,
        claimCategory:String(claim?.claim_category||''),
        decisionType:String(claim?.decision_type||''),
        originalOrderCode:extractedOrigOrder,
        returnExchangeId:ret?.id||claim?.return_exchange_id||null,
        returnType:String(ret?.type||claim?.decision_type||'cambio'),
        refundAmount:Number(ret?.refund_amount||0),
        exchangeAmount:Number(ret?.exchange_amount||0),
        differenceAmount:Number(ret?.difference_amount||0),
        returnedItems:mapped.items,
        returnedCost:mapped.returnedCost,
        restockableReturnedCost:mapped.restockableReturnedCost,
        returnedCostComplete:mapped.returnedCostComplete,
        warrantyStatus,
        warrantyRecoveredAmount:warrantyRecoveredAmount>0?Math.round(warrantyRecoveredAmount*100)/100:null,
        warrantyTicketCode,
        suggestedSupplier,
        suggestedResponsibility,
        detail:claimDetailText,
        orderDetail:orderDetailText,
        detailHint,
      });
    }

    for(const ret of effectivePureReturns){
      const rawItems=returnItemsByReturnId.get(ret.id)||[];
      const mapped=mapReturnItems(rawItems);
      const claim=ret.claim_id?pureClaimsById.get(ret.claim_id):null;
      const order=ret.order_id?pureOrdersById.get(ret.order_id):null;
      const day=fmt.format(new Date(ret.created_at));
      pureReturns.push({
        id:ret.id,
        day,
        claimCode:String(ret.claim_code||claim?.claim_code||''),
        originalOrderCode:String(claim?.order_code||order?.legacy_code||''),
        customerName:String(claim?.customer_name||order?.customer_name||''),
        type:String(ret.type||'devolucion'),
        refundAmount:Number(ret.refund_amount||0),
        differenceAmount:Number(ret.difference_amount||0),
        returnedItems:mapped.items,
        restoredCost:mapped.restockableReturnedCost,
        returnedCostComplete:mapped.returnedCostComplete,
        note:String(ret.resolution_message||'').trim(),
      });
    }
  }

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
  const holidays=validateHolidays(config.data?.holidays??[],p.month);
  const report=buildReport(p.month,sales,movements,provisions,latestDay,p.cutoff,reviews,advertising,exchangeResults,payroll.data?.closed?payroll.data.costs:{},exchangeContexts,pureReturns,scrapRecoveries,holidays);
  if(missingPayroll)report.notices.push('El módulo de sueldos aún no está instalado. Se mantienen las precargas y los movimientos.');
  else if(payroll.data?.closed===false)report.notices.push('Hay una liquidación en borrador. El EERR usa las precargas y los movimientos hasta que confirmes el período.');
  const allExclusions=(margin.exclusions||[]) as {code:string;reason:string;scope:string;affectsResult?:boolean}[];
  const exclusions=allExclusions.filter(e=>e.affectsResult!==false);
  const omittedOrders=allExclusions.filter(e=>e.affectsResult===false);
  // A missing or conflicting delivery date must not silently yield a complete result.
  if(exclusions.length){report.issues.push(...exclusions.map(e=>({reference:e.code,reason:e.reason.replace(/\b\d{4}-\d{2}-\d{2}\b/g,displayDate)})));report.status='incomplete';report.totals.result=null;}
  return reply({...report,advertising,omittedOrders,provisions,holidays,version:config.data?.version||0,canSave:!missingMigration,canReviewExchanges,costUpdatedAt:margin.updatedAt,generatedAt:new Date().toISOString(),migrationNotice:missingMigration?'Falta habilitar la precarga mensual en la base de datos.':null});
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
  const {status,supplier,recognized_amount,restored_cost,note,version:nextVersion}=saved.data;
  return reply({review:{status,supplier,recognized_amount,restored_cost:restored_cost??null,note,version:nextVersion}});
 }catch(e){return reply({error:e instanceof Error?e.message:'No se pudo guardar la revisión.'},400);}
}
export async function PUT(request:Request){
 const denied=await requireFinanceAdmin(request);if(denied)return reply({error:denied.error},denied.status);
 try{const body=await request.json(),p=period(body.month,localToday()),provisions=validateProvisions(body.provisions),holidays=validateHolidays(body.holidays??[],p.month);if(!Number.isSafeInteger(body.version)||body.version<0)throw new Error('Versión inválida.');
  const db=costDatabase(),token=request.headers.get('authorization')!.replace(/^Bearer\s+/i,'');const auth=await db.auth.getUser(token);if(auth.error||!auth.data.user)return reply({error:'La sesión venció.'},401);
  const r=await db.rpc('save_eerr_provisions',{p_actor:auth.data.user.id,p_month:p.start,p_version:body.version,p_provisions:provisions,p_holidays:holidays});if(r.error)return reply({error:r.error.message},r.error.code==='40001'?409:400);
  return reply({saved:true,version:r.data.version});
 }catch(e){return reply({error:e instanceof Error?e.message:'No se pudo guardar la precarga.'},400);}
}
