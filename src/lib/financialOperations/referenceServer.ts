import { readBatches } from './readBatches';
import type { SupabaseClient } from '@supabase/supabase-js';
import { movementCode, movementHref, purchaseHref, supplierApplications, supplierCreditReferences, type ApplicationReference, type CodedMovement, type SupplierPaymentApplicationSummary } from './references';
async function all<T>(query: {range:(start:number,end:number)=>PromiseLike<{data:T[]|null;error:unknown}>}): Promise<T[]> {
  const rows:T[]=[];
  for(let offset=0;;offset+=500){const {data,error}=await query.range(offset,offset+499);if(error)throw error;rows.push(...(data||[]));if(!data||data.length<500)return rows;}
}
function one<T>(value:T|T[]|null):T|undefined{return Array.isArray(value)?value[0]:value??undefined;}

export async function supplierPaymentApplicationSummary(db: SupabaseClient, transactionId: string, references: ApplicationReference[]): Promise<SupplierPaymentApplicationSummary | null> {
  const payments = await all<{id:string;amount:number|string;currency:string;reversed_at:string|null}>(db.from('supplier_payments')
    .select('id,amount,currency,reversed_at').eq('cash_transaction_id',transactionId).order('id'));
  const active = payments.filter(payment => !payment.reversed_at);
  if (!active.length) return null;

  const documents = references.filter(ref => ref.href === purchaseHref(ref.id));
  const applications = await all<{id:string;target_key:string;amount:number|string}>(db.from('supplier_opening_applications')
    .select('id,target_key,amount').in('source_key',active.map(payment => 'payment:'+payment.id)).order('target_key').order('id'));
  const keys = [...new Set(applications.map(application => application.target_key))];
  const names = new Map<string,string>();
  for (let i = 0; i < keys.length; i += 100) {
    const parts = await all<{item_key:string;reference:string}>(db.from('supplier_opening_parts')
      .select('item_key,reference').in('item_key',keys.slice(i,i+100)).order('item_key'));
    for (const part of parts) names.set(part.item_key,part.reference);
  }
  const opening = applications.map(application => ({
    id: application.id,
    reference: names.get(application.target_key) || 'Partida de apertura',
    amount: Number(application.amount),
  }));
  const cents = (amount:number|string) => Math.round(Number(amount) * 100);
  const total = active.reduce((sum,payment) => sum+cents(payment.amount),0);
  const applied = [...documents,...opening].reduce((sum,application) => sum+cents(application.amount ?? 0),0);
  return {currency:active[0].currency,documents,opening,available:Math.max(0,total-applied)/100};
}
export async function supplierReferenceData(db: SupabaseClient, supplierId: string) {
  const [payments,purchases]=await Promise.all([
    all(db.from('supplier_payments').select('*').eq('supplier_id',supplierId).order('id')),
    all(db.from('supplier_purchases').select('id,invoice_number,document_type,status').eq('supplier_id',supplierId).order('id'))
  ]);
  const allocations:Array<{payment_id:string;purchase_id:string;amount:number|string}>=[],movements:CodedMovement[]=[];
  for(let i=0;i<payments.length;i+=100){
    const chunk=payments.slice(i,i+100);
    try{allocations.push(...await all(db.from('supplier_payment_allocations').select('payment_id,purchase_id,amount').in('payment_id',chunk.map(p=>p.id)).order('id')));}catch(error){const e=error as {code?:string;message?:string};if(!['42P01','PGRST205'].includes(e.code||'')||!e.message?.includes('supplier_payment_allocations'))throw error;}
    const ids=chunk.map(p=>p.cash_transaction_id).filter(Boolean);
    if(ids.length)movements.push(...await all(db.from('cash_transactions').select('*').in('id',ids).order('id')));
  }
  // Direct legacy links remain visible when the payment predates allocation rows.
  const allocated=new Set(allocations.map(a=>a.payment_id));
  for(const p of payments)if(!allocated.has(p.id)&&p.purchase_id)allocations.push({payment_id:p.id,purchase_id:p.purchase_id,amount:p.amount});
  const applications=supplierApplications(allocations,payments,purchases,movements);
  const creditIds=purchases.filter(p=>p.document_type==='Nota de Crédito'&&p.status!=='Anulado').map(p=>p.id);
  const credits:Array<{credit_id:string;purchase_id:string;amount:string|number}>=[];
  for(let i=0;i<creditIds.length;i+=100)credits.push(...await all(db.from('supplier_credit_allocations').select('credit_id,purchase_id,amount').in('credit_id',creditIds.slice(i,i+100)).order('id')));
  for(const [id,refs] of supplierCreditReferences(credits,purchases))applications.byPurchase.set(id,[...applications.byPurchase.get(id)||[],...refs]);
  return {payments,movements,...applications};
}
type EmbeddedSupplierPayment = {id:string;purchase_id?:string|null;amount:number|string;reversed_at?:string|null};
type EmbeddedClientPayment = {id:string;reversed_at?:string|null;amount:number|string;orders?:{id:string;legacy_code?:string|null}|Array<{id:string;legacy_code?:string|null}>|null};
export async function movementApplications(db: SupabaseClient, rows: Array<CodedMovement & {operation_id?: string | null;refund_order_id?:string|null;supplier_payments?:EmbeddedSupplierPayment[];client_payments?:EmbeddedClientPayment[]}>) {
  const result=new Map<string,ApplicationReference[]>();
  await readBatches(rows, async chunk => {
    const ids=chunk.map(t=>t.id);
    const hasEmbeddedSupplier=chunk.every(t=>Array.isArray(t.supplier_payments));
    const hasEmbeddedClient=chunk.every(t=>Array.isArray(t.client_payments));
    const refundOrderIds=[...new Set(chunk.flatMap(t=>t.refund_order_id?[t.refund_order_id]:[]))];
    const ops=[...new Set(chunk.map(t=>t.operation_id).filter((v): v is string => Boolean(v)))];

    const addRef=(txId:string,ref:ApplicationReference)=>{
      const list=result.get(txId);
      if(list)list.push(ref);
      else result.set(txId,[ref]);
    };

    const supplierTask=(async()=>{
      const payments=hasEmbeddedSupplier
        ? chunk.flatMap(t=>(t.supplier_payments||[]).map(p=>({...p,cash_transaction_id:t.id})))
        : await all<EmbeddedSupplierPayment & {cash_transaction_id:string}>(db.from('supplier_payments').select('id,cash_transaction_id,purchase_id,amount,reversed_at').in('cash_transaction_id',ids).order('id'));
      if(!payments.length)return;
      const rawAllocations=await all<any>(db.from('supplier_payment_allocations').select('payment_id,purchase_id,amount,supplier_purchases(id,invoice_number,document_type)').in('payment_id',payments.map(p=>p.id)).order('id'));
      const allocations=rawAllocations.map(a=>({...a,supplier_purchases:one(a.supplier_purchases)}));
      const allocated=new Set(allocations.map(a=>a.payment_id));
      const legacy=payments.filter(p=>p.purchase_id&&!allocated.has(p.id));
      if(legacy.length){
        const purchases=await all<any>(db.from('supplier_purchases').select('id,invoice_number,document_type').in('id',legacy.map(p=>p.purchase_id)).order('id'));
        for(const p of legacy)allocations.push({payment_id:p.id,purchase_id:p.purchase_id,amount:p.amount,supplier_purchases:purchases.find(d=>d.id===p.purchase_id)});
      }
      const refs=supplierApplications(allocations,payments,allocations.flatMap(a=>a.supplier_purchases?[a.supplier_purchases]:[]),chunk);
      for(const p of payments)if(p.cash_transaction_id)for(const r of refs.byPayment.get(p.id)||[])addRef(p.cash_transaction_id,r);
    })();

    const clientTask=(async()=>{
      return hasEmbeddedClient
        ? chunk.flatMap(t=>(t.client_payments||[]).map(p=>({...p,cash_transaction_id:t.id})))
        : await all<EmbeddedClientPayment & {cash_transaction_id:string}>(db.from('client_payments').select('id,cash_transaction_id,reversed_at,amount,orders(id,legacy_code)').in('cash_transaction_id',ids).order('id'));
    })();

    const refundTask=refundOrderIds.length
      ? all<{id:string;legacy_code:string|null}>(db.from('orders').select('id,legacy_code').in('id',refundOrderIds).order('id'))
      : Promise.resolve([]);

    // Bank statement order references reuse the existing movement; they never create client payments.
    const bankTask=(async()=>{
      try {
        return await all<any>(db.from('bank_entry_ledger_links').select('entry_id,cash_transaction_id,bank_statement_entries(bank_statement_order_links(order_id,orders(id,legacy_code)))').in('cash_transaction_id',ids).order('entry_id'));
      } catch(error) {
        const failure=error as {code?:string;message?:string};
        if(!['42P01','PGRST205','PGRST200'].includes(failure.code||'')||!/(bank_statement_order_links|bank_entry_ledger_links)/.test(failure.message||''))throw error;
        return [];
      }
    })();

    const logisticsTask=(async()=>{
      try {
        return await all<any>(db.from('logistics_dispatch_movements').select('transaction_id,logistics_dispatches(id,code),treasury_settlements(id,code)').in('transaction_id',ids).order('transaction_id'));
      } catch(error) {
        const failure=error as {code?:string;message?:string};
        if(!['42P01','PGRST205','PGRST200'].includes(failure.code||'')||!failure.message?.includes('logistics_dispatch_movements'))throw error;
        return [];
      }
    })();

    const voucherTask=ops.length
      ? all<any>(db.from('operation_vouchers').select('operation_id,voucher_id,treasury_vouchers(id,reference)').in('operation_id',ops).order('operation_id').order('voucher_id'))
      : Promise.resolve([]);

    const [,clients,refundOrders,bankLinks,logisticsLinks,vouchers]=await Promise.all([supplierTask,clientTask,refundTask,bankTask,logisticsTask,voucherTask]);

    for(const p of clients){
      const order=one(p.orders||null);
      if(!p.reversed_at&&order)addRef(p.cash_transaction_id,{id:order.id,code:order.legacy_code||order.id,kind:'Pedido',href:`/admin/finanzas?tab=flow&order=${order.id}`,amount:Number(p.amount)});
    }
    if(refundOrders.length){
      for(const t of chunk){
        const order=refundOrders.find(o=>o.id===t.refund_order_id);
        if(!order)continue;
        if(!(result.get(t.id)||[]).some(ref=>ref.kind==='Pedido'&&ref.id===order.id))addRef(t.id,{id:order.id,code:order.legacy_code||order.id,kind:'Pedido',href:`/admin/finanzas?tab=flow&order=${order.id}`});
      }
    }
    for(const bankLink of bankLinks){
      const source=one(bankLink.bank_statement_entries) as any;
      const orderLink=one(source?.bank_statement_order_links||null) as any;
      const order=one(orderLink?.orders||null) as any;
      if(!order)continue;
      if(!(result.get(bankLink.cash_transaction_id)||[]).some(ref=>ref.kind==='Pedido'&&ref.id===order.id))addRef(bankLink.cash_transaction_id,{id:order.id,code:order.legacy_code||order.id,kind:'Pedido',href:`/admin/finanzas?tab=flow&order=${order.id}`});
    }
    // A verified captured payment remains associated even when its statement link is not materialized.
    const missing=bankLinks.filter(link=>!(result.get(link.cash_transaction_id)||[]).some(ref=>ref.kind==='Pedido'));
    if(missing.length){
      const entries=missing.map(link=>link.entry_id),filter=entries.join(',');
      const captures=await all<any>(db.from('mp_bank_web_rows').select('id,prepared_entry_id,statement_entry_id,mp_payments(is_verified,is_hidden,is_internal,order_id,order_code,orders(id,legacy_code))').or('prepared_entry_id.in.('+filter+'),statement_entry_id.in.('+filter+')').order('id'));
      for(const link of missing)for(const capture of captures){if((capture.statement_entry_id||capture.prepared_entry_id)!==link.entry_id)continue;const payment=one(capture.mp_payments) as any,order=one(payment?.orders||null) as any;if(!payment?.is_verified||payment.is_hidden||payment.is_internal||!order||payment.order_code&&payment.order_code.trim().toUpperCase()!==order.legacy_code?.trim().toUpperCase())continue;if(!(result.get(link.cash_transaction_id)||[]).some(ref=>ref.kind==='Pedido'&&ref.id===order.id))addRef(link.cash_transaction_id,{id:order.id,code:order.legacy_code||order.id,kind:'Pedido',href:`/admin/finanzas?tab=flow&order=${order.id}`});}
    }
    for(const link of logisticsLinks){
      const dispatch=one(link.logistics_dispatches) as any,settlement=one(link.treasury_settlements) as any;
      if(dispatch)addRef(link.transaction_id,{id:dispatch.id,code:dispatch.code,kind:'Delivery',href:'/admin/logistica-vinculos?delivery='+encodeURIComponent(dispatch.code)});
      if(settlement)addRef(link.transaction_id,{id:settlement.id,code:settlement.code,kind:'Rendición',href:'/admin/rendiciones?rendicion='+settlement.id});
    }
    if(vouchers.length){
      for(const t of chunk)for(const v of vouchers){const voucher=one(v.treasury_vouchers) as any;if(v.operation_id===t.operation_id&&voucher)addRef(t.id,{id:v.voucher_id,code:voucher.reference||v.voucher_id,kind:'Comprobante',href:`/admin/comprobantes-tesoreria?voucher=${v.voucher_id}`});}
    }
  }, 4);
  return result;
}
export async function voucherMovementReferences(db: SupabaseClient, voucherIds: string[]) {
  const result=new Map<string,ApplicationReference[]>();
  for(let i=0;i<voucherIds.length;i+=100){
    let links;
    try{links=await all(db.from('operation_vouchers').select('operation_id,voucher_id').in('voucher_id',voucherIds.slice(i,i+100)).order('operation_id').order('voucher_id'));}catch(error){const e=error as {code?:string;message?:string};if(['42P01','PGRST205'].includes(e.code||'')&&e.message?.includes('operation_vouchers'))return result;throw error;}
    const ops=[...new Set(links.map(l=>l.operation_id))];
    if(!ops.length)continue;
    const rows=await all(db.from('cash_transactions').select('*').in('operation_id',ops).order('id'));
    for(const link of links)result.set(link.voucher_id,[...(result.get(link.voucher_id)||[]),...rows.filter(t=>t.operation_id===link.operation_id).map(t=>({id:t.id,code:movementCode(t),kind:t.type==='ingreso'?'Cobro':'Pago',href:movementHref(t.id)}))]);
  }
  return result;
}
