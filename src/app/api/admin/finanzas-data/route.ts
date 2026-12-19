import { orderHistoryField } from '@/lib/orderHistory';
import {movementClassifications} from '@/lib/financialClassification/server';
import {movementApplications} from '@/lib/financialOperations/referenceServer';
import {movementOrderReferences} from '@/lib/financialOperations/references';
import {treasuryMovementRecipient, type MovementWithRecipient} from '@/lib/financialOperations/treasuryMovementRecipient';
import {isCustomerRefundConcept,isInactiveFinancialMovement} from '@/lib/financialOperations/types';
export const runtime = 'edge';
export const dynamic = 'force-dynamic';
import { treasuryToday } from '@/lib/treasuryTransactionTime';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { fetchSpreadsheetCsv } from '@/lib/googleSheets';
import { financialContext } from '@/lib/financialOperations/server';
import { OperationError } from '@/lib/financialOperations/validation';
import {supplierFrequencyWindow,withSupplierFrequency} from '@/lib/financialOperations/supplierFrequency';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.dummy';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

type CashTransactionRow = MovementWithRecipient & {
  id: string;
  created_at: string;
  registered_at?: string;
  financial_account_id: string | null;
  amount: number | string | null;
  concept: string | null;
  refund_order_id?: string | null;
  reversal_of_transaction_id?: string | null;
  financial_concepts?: {concept:string;category:string;movement_type:string} | null;
  client_payments?: Array<{id:string;order_id?:string|null;reversed_at?:string|null;amount:number|string;orders?:{id:string;legacy_code?:string|null}|null}>;
  supplier_payments?: Array<{id:string;purchase_id?:string|null;amount:number|string;reversed_at?:string|null}>;
  [key: string]: unknown;
};

async function financialOperationsAvailable() {
  const result=await supabaseAdmin.from('cash_transactions').select('operation_id').limit(1);
  if(!result.error)return true;
  if(['42703','PGRST204'].includes(result.error.code) && /operation_id/i.test(result.error.message))return false;
  throw result.error;
}

const PENDING_PURCHASE_SELECT = 'id,supplier_id,invoice_number,total_amount,paid_amount,credit_applied_amount,status,currency,supplier:suppliers(name),created_at,purchase_date,document_type,purchase_order_id,purchase_reception_id,purchase_orders(oc_code),purchase_receptions!supplier_purchases_purchase_reception_id_fkey(delivery_slip_number,reception_date,purchase_orders!purchase_receptions_purchase_order_id_fkey(oc_code),purchase_reception_orders(purchase_orders(oc_code)))';

async function completeList(query:{range:(start:number,end:number)=>PromiseLike<{data:any[]|null;error:unknown}>}, pageSize = 1000){
  const rows:any[]=[];
  for(let offset=0;;offset+=pageSize){
    const result=await query.range(offset,offset+pageSize-1);
    if(result.error)throw result.error;
    rows.push(...(result.data || []));
    if(!result.data || result.data.length<pageSize)return {data:rows,error:null};
  }
}
async function openCustodyMap(){
  const result=await supabaseAdmin.from('financial_custody_funds').select('account_id,custodian').eq('status','open').order('id');
  if(result.error){if(['42P01','PGRST205'].includes(result.error.code)&&/financial_custody_funds/.test(result.error.message))return new Map<string,string>();throw result.error;}
  return new Map<string,string>((result.data||[]).map(f=>[f.account_id,f.custodian]));
}
async function custodyAccounts(accounts:any[], custody?: Map<string,string>){
  const map = custody ?? await openCustodyMap();
  return accounts.map(a=>({...a,is_custody:map.has(a.id),custodian:map.get(a.id)}));
}

export async function GET(request: Request) {
  try {
    await financialContext(request);
    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action') || 'init';

    if (action === 'init') {
      const light = searchParams.get('light') === '1';
      const recent=supplierFrequencyWindow();
      // Load only the lists needed to open Finanzas. When light=1, pending purchases and route sheets load on demand.
      const [
        employeesRes,
        suppliersRes,
        purchasesRes,
        scopeRes,
        routeSheetsRes,
        accountsRes,
        costCentersRes,
        peopleRes,
        supplierPaymentsRes,
        custodyMap
      ] = await Promise.all([
        completeList(supabaseAdmin.from('employees').select('id,full_name,cuit,role,base_salary,is_active').eq('is_active', true).order('full_name').order('id')),
        completeList(supabaseAdmin.from('suppliers').select('id,name').order('name').order('id')),
        light ? Promise.resolve({ data: [] as any[], error: null }) : completeList(supabaseAdmin.from('supplier_purchases').select(PENDING_PURCHASE_SELECT).neq('status', 'Pagado').neq('status', 'Anulado').order('purchase_date', { ascending: false }).order('id')),
        light ? Promise.resolve({ data: [] as any[], error: null }) : completeList(supabaseAdmin.from('supplier_document_account_scope').select('id,account_included').order('id')),
        light ? Promise.resolve({ data: [] as any[], error: null }) : supabaseAdmin.from('route_sheets').select('id,run_number,delivery_date,code,carriers(name)').order('delivery_date', { ascending: false }).limit(200),
        supabaseAdmin.rpc('get_financial_accounts_balances'),
        supabaseAdmin.from('cost_centers').select('id,name,code,is_active').eq('is_active', true).order('name'),
        completeList(supabaseAdmin.from('financial_people').select('id,full_name,kinds,employee_id,financial_people_concepts(concept_id)').eq('is_active',true).order('full_name').order('id')),
        completeList(supabaseAdmin.from('supplier_payments').select('supplier_id,created_at').is('reversed_at',null).gte('created_at',recent.start).lte('created_at',recent.end).order('id')).catch(()=>({data:null,error:true})),
        openCustodyMap()
      ]);

      if (employeesRes.error) throw employeesRes.error;
      if (suppliersRes.error) throw suppliersRes.error;
      if (purchasesRes.error) throw purchasesRes.error;
      if (scopeRes.error) throw scopeRes.error;
      if (routeSheetsRes.error) throw routeSheetsRes.error;
      if (accountsRes.error) throw accountsRes.error;
      if (costCentersRes.error) throw costCentersRes.error;
      if (peopleRes.error) throw peopleRes.error;
      const scope=new Map(scopeRes.data.map(row=>[row.id,row.account_included]));
      const personByEmployee = new Map((peopleRes.data || []).filter(p => p.employee_id).map(p => [p.employee_id, p.id]));

      return NextResponse.json({
        employees: (employeesRes.data || []).map(e=>({...e,person_id:personByEmployee.get(e.id)})),
        people:peopleRes.data,
        suppliers: supplierPaymentsRes.data?withSupplierFrequency(suppliersRes.data||[],supplierPaymentsRes.data):suppliersRes.data||[],
        pendingPurchases: (purchasesRes.data || []).map(p=>({...p,account_included:scope.get(p.id)===true})),
        pendingOrders: [],
        routeSheets: routeSheetsRes.data || [],
        financialAccounts: await custodyAccounts(accountsRes.data || [], custodyMap),
        costCenters: costCentersRes.data || []
      });
    }

    if (action === 'supplier-pending-purchases') {
      const supplierId = (searchParams.get('supplierId') || '').trim();
      if (!ACCOUNT_UUID_RE.test(supplierId)) {
        return NextResponse.json({ pendingPurchases: [] });
      }
      const purchasesRes = await completeList(
        supabaseAdmin.from('supplier_purchases').select(PENDING_PURCHASE_SELECT)
          .eq('supplier_id', supplierId).neq('status', 'Pagado').neq('status', 'Anulado')
          .order('purchase_date', { ascending: false }).order('id')
      );
      const ids = (purchasesRes.data || []).map(p => p.id);
      const scope = new Map<string, boolean>();
      if (ids.length > 0) {
        const chunks: string[][] = [];
        for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
        const scopePages = await Promise.all(
          chunks.map(chunk => supabaseAdmin.from('supplier_document_account_scope').select('id,account_included').in('id', chunk))
        );
        for (const res of scopePages) {
          if (res.error) throw res.error;
          for (const row of res.data || []) scope.set(row.id, row.account_included);
        }
      }
      return NextResponse.json({
        pendingPurchases: (purchasesRes.data || []).map(p => ({ ...p, account_included: scope.get(p.id) === true }))
      });
    }

    if (action === 'route-sheets') {
      const { data, error } = await supabaseAdmin
        .from('route_sheets')
        .select('id,run_number,delivery_date,code,carriers(name)')
        .order('delivery_date', { ascending: false })
        .limit(200);
      if (error) throw error;
      return NextResponse.json({ routeSheets: data || [] });
    }

    if (action === 'search-refund-orders') {
      const q=(searchParams.get('q') || '').replace(/[%_,.()"\\*]/g,' ').trim();
      if(q.length<3 || q.length>120)return NextResponse.json({orders:[]});
      const {data,error}=await supabaseAdmin.from('orders').select('id,legacy_code,customer_name,total_amount')
        .or(`legacy_code.ilike.%${q}%,customer_name.ilike.%${q}%`).order('order_date',{ascending:false}).order('id').limit(30);
      if(error)throw error;
      return NextResponse.json({orders:data || []});
    }

    if (action === 'search-pending-orders' || action === 'search-collection-orders') {
      const q = (searchParams.get('q') || '').trim();
      if (!q || q.length < 3) {
        return NextResponse.json({ pendingOrders: [] });
      }

      const cleanQ = q.replace(/[%_,\.()]/g, ' ').trim();
      if (cleanQ.length < 3) {
        return NextResponse.json({ pendingOrders: [] });
      }

      const operationsAvailable=action==='search-collection-orders'?await financialOperationsAvailable():false;
      let query = supabaseAdmin
        .from('orders')
        .select(`*, clients(business_name),client_payments(id,amount,currency,status,cash_transaction_id${operationsAvailable?',reversed_at':''})`)
        .neq('status', 'Cancelado')
        .or(`legacy_code.ilike.%${cleanQ}%,customer_name.ilike.%${cleanQ}%`)
        .order('order_date', { ascending: false })
        .limit(30);
      if(action==='search-pending-orders')query=query.neq('payment_status','Abonado');
      const [{ data, error }, clients] = await Promise.all([
        query,
        action === 'search-collection-orders'
          ? supabaseAdmin.from('clients').select('id,business_name').ilike('business_name', `%${cleanQ}%`).order('business_name').limit(30)
          : Promise.resolve({ data: [] as any[], error: null }),
      ]);
      if (error) throw error;
      if (clients.error) throw clients.error;
      return NextResponse.json({ pendingOrders: data || [], clients: clients.data || [] });
    }

    if (action === 'accounts') {
      const includeInactive = searchParams.get('includeInactive') === 'true';
      const rpcName = includeInactive ? 'get_all_financial_accounts_balances' : 'get_financial_accounts_balances';
      const [{ data, error }, custodyMap] = await Promise.all([
        supabaseAdmin.rpc(rpcName),
        openCustodyMap(),
      ]);
      if (error) throw error;

      return NextResponse.json(
        { financialAccounts: await custodyAccounts(data || [], custodyMap) },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'transactions') {
      const endDate = searchParams.get('endDate') || new Date().toISOString().split('T')[0];
      const startDate = searchParams.get('startDate') || '';
      const startIso = startDate ? `${startDate}T00:00:00.000-03:00` : '';
      const endIso = `${endDate}T23:59:59.999-03:00`;

      const accountBalances: Record<string, number> = {};

      // 1. Fetch opening balances prior to startDate in parallel with the transactions query.
      const priorBalancesPromise = startIso
        ? supabaseAdmin.rpc('get_account_balances_prior_to', { cutoff_date: startIso })
        : Promise.resolve({ data: [] as any[], error: null });

      // 2. Query transactions directly filtered by date range on the database.
      // Supabase/PostgREST returns at most 1000 rows per request, so paginate the period.
      const pageSize = 1000;
      const allData: CashTransactionRow[] = [];
      let operationsAvailable = true;
      let peopleRelation = 'financial_people(full_name),';

      for (let from = 0; ; from += pageSize) {
        let query = supabaseAdmin
          .from('cash_transactions')
          .select(`
            *,
            ${operationsAvailable?`financial_operations(id,operation_type,version,status,detail,${peopleRelation}operation_vouchers(voucher_id)),`:''}
            financial_concepts!cash_transactions_financial_concept_id_fkey(concept,category,movement_type),
            payment_planning_realizations(id,item_id,reversed_at),
            financial_accounts(name, type),
            cost_centers(name, code),
            employees(full_name),
            route_sheets!cash_transactions_route_sheet_id_fkey(
              id,
              delivery_date,
              run_number,
              carriers(name)
            ),
            client_payments(
              ${operationsAvailable?'reversed_at,':''}
              id,
              order_id,
              amount,
              orders(
                id,
                legacy_code,
                customer_name
              )
            ),
            supplier_payments(
              ${operationsAvailable?'reversed_at,':''}
              id,
              purchase_id,
              amount,
              supplier_purchases!supplier_payments_purchase_id_fkey(
                id,
                invoice_number
              ),
              suppliers(
                id,
                name
              )
            )
          `)
          .lte('created_at', endIso)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);

        if (startIso) {
          query = query.gte('created_at', startIso);
        }

        const { data, error } = await query;
        if (error?.code === 'PGRST200' && from === 0 && operationsAvailable && peopleRelation && /financial_people/.test(error.message)) {
          peopleRelation = '';
          from -= pageSize;
          continue;
        }
        if(error && from===0 && operationsAvailable && ['PGRST200','PGRST204','42703'].includes(error.code) && /(financial_operations|operation_id|reversed_at)/.test(error.message)){
          operationsAvailable=false;from-=pageSize;continue;
        }
        if (error) throw error;

        const page = (data || []) as unknown as CashTransactionRow[];
        allData.push(...page);

        if (page.length < pageSize) break;
      }

      const ids = allData.map(t=>t.id);
      const compOpsQuery = operationsAvailable
        ? (() => {
            let q = supabaseAdmin
              .from('financial_operations')
              .select('id,operation_type,effective_date,status,version,detail,created_by,created_at,operation_vouchers(voucher_id)')
              .eq('operation_type', 'partner_equity')
              .lte('effective_date', endDate);
            if (startDate) q = q.gte('effective_date', startDate);
            return q.order('effective_date', { ascending: true }).order('created_at', { ascending: true }).limit(500);
          })()
        : Promise.resolve({ data: [] as any[], error: null });
      const [priorRes, applications, classifications, compOpsRes] = await Promise.all([
        priorBalancesPromise,
        operationsAvailable ? movementApplications(supabaseAdmin, allData) : Promise.resolve(new Map()),
        movementClassifications(supabaseAdmin, ids),
        compOpsQuery
      ]);
      if (priorRes.error) throw priorRes.error;
      if (compOpsRes.error) throw compOpsRes.error;
      if (startIso && !Array.isArray(priorRes.data)) throw new Error('No se pudo obtener el saldo inicial.');
      (priorRes.data || []).forEach((r: any) => {
        accountBalances[r.account_id] = Number(r.balance) || 0;
      });
      // 3. Precompute accounting day and sort keys before computing running balance
      const dayKey = new Map<string, string>();
      const regKey = new Map<string, number>();
      for (const t of allData) {
        dayKey.set(t.id, treasuryToday(new Date(t.created_at)));
        regKey.set(t.id, Date.parse(t.registered_at || t.created_at));
      }
      const sortedData = allData.sort((a, b) =>
        (dayKey.get(a.id)! < dayKey.get(b.id)! ? -1 : dayKey.get(a.id)! > dayKey.get(b.id)! ? 1 : 0)
        || (regKey.get(a.id)! - regKey.get(b.id)!)
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      );
      const txsWithRunningBalance = sortedData.map(t => {
        const accId = t.financial_account_id || 'cash_register';
        const amt = Number(t.amount) || 0;
        if (!accountBalances[accId]) accountBalances[accId] = 0;

        if (t.type === 'ingreso') {
          accountBalances[accId] += amt;
        } else {
          accountBalances[accId] -= amt;
        }

        const {financial_concepts:catalogConcept,...movement}=t;
        const references=applications.get(t.id)||[];
        const refundConcept=catalogConcept||{concept:t.concept||'',category:t.category,movement_type:'Egreso'};
        const isRefund=t.type==='egreso'&&isCustomerRefundConcept(refundConcept);
        return {
          ...movement,
          recipient_name:treasuryMovementRecipient(t,classifications.get(t.id)?.person),
          applications:references,
          refund_order_pending:isRefund&&!isInactiveFinancialMovement(t)&&!t.refund_order_id
            && !movementOrderReferences({applications:references,client_payments:t.client_payments}).length,
          client_payments: Array.isArray(t.client_payments) ? t.client_payments.filter((p: {reversed_at?:string|null})=>!p.reversed_at) : [],
          supplier_payments: Array.isArray(t.supplier_payments) ? t.supplier_payments.filter((p: {reversed_at?:string|null})=>!p.reversed_at) : [],
          running_balance: accountBalances[accId]
        };
      });

      for(const t of txsWithRunningBalance)Object.assign(t,{classification:classifications.get(t.id)||null});

      // Merge non-cash partner expense compensations so they appear in Movimientos without altering cash/bank running balances.
      const compRows = (compOpsRes.data || [])
        .filter((op: any) => op.detail?.input?.action === 'reimbursement' && op.detail?.input?.reimbursement_mode === 'compensation')
        .map((op: any) => {
          const input = op.detail?.input || {};
          const amt = Number(input.amount) || 0;
          const currency = op.detail?.withdrawal_currency === 'USD' ? 'USD' : 'ARS';
          const partner = String(op.detail?.withdrawal_counterparty || input.counterparty || 'Socio').trim();
          const refText = String(input.reference || op.detail?.expense_concept || 'Compensación por gasto').trim();
          const withdrawalRef = String(op.detail?.withdrawal_reference || '').trim();
          const voucherIds = Array.isArray(op.operation_vouchers) && op.operation_vouchers.length > 0
            ? op.operation_vouchers
            : Array.isArray(input.voucher_ids)
            ? input.voucher_ids.map((voucher_id: string) => ({ voucher_id }))
            : [];
          const voucherPending = op.status === 'posted' && voucherIds.length === 0;
          const effDate = String(op.effective_date || '').slice(0, 10);
          return {
            id: `comp-${op.id}`,
            operation_id: op.id,
            is_non_cash_compensation: true,
            voucher_pending: voucherPending,
            register_id: null,
            type: 'egreso',
            category: String(op.detail?.expense_category || input.category || 'Compensación de socio'),
            sub_category: op.detail?.expense_sub_category || input.sub_category || null,
            efe_category: op.detail?.expense_efe_category || input.efe_category || null,
            financial_concept_id: op.detail?.expense_concept_id || input.financial_concept_id || null,
            business_unit: op.detail?.business_unit || 'ZONO',
            amount: amt,
            currency,
            exchange_rate: 1,
            payment_method_id: input.payment_method_id || '',
            financial_account_id: null,
            reference_id: withdrawalRef || null,
            notes: input.notes || null,
            concept: `${refText} · Compensación socio (${partner})`,
            cost_center_id: null,
            created_by: op.created_by || '',
            created_at: `${effDate}T12:00:00.000-03:00`,
            registered_at: op.created_at,
            movement_code: withdrawalRef ? `COMP · ${withdrawalRef}` : `COMP-${String(op.id).slice(0, 6).toUpperCase()}`,
            financial_accounts: { name: 'Compensación socio (sin caja)', type: 'virtual' },
            cost_centers: null,
            employees: null,
            route_sheets: null,
            recipient_name: partner,
            applications: withdrawalRef
              ? [{ id: op.id, kind: 'Extracción', code: withdrawalRef, href: `/admin/finanzas`, amount: amt }]
              : [],
            refund_order_pending: false,
            client_payments: [],
            supplier_payments: [],
            running_balance: undefined,
            classification: null,
            financial_operations: {
              id: op.id,
              operation_type: op.operation_type,
              version: op.version,
              status: op.status,
              detail: op.detail,
              operation_vouchers: voucherIds,
            },
          };
        });

      const merged = [...txsWithRunningBalance, ...compRows];
      merged.sort((a: any, b: any) => {
        const dayA = treasuryToday(new Date(a.created_at));
        const dayB = treasuryToday(new Date(b.created_at));
        if (dayA !== dayB) return dayB < dayA ? -1 : 1;
        const regA = Date.parse(a.registered_at || a.created_at);
        const regB = Date.parse(b.registered_at || b.created_at);
        if (regA !== regB) return regB - regA;
        return b.id < a.id ? -1 : b.id > a.id ? 1 : 0;
      });

      return NextResponse.json({ transactions: merged,features:{financialOperations:operationsAvailable} });
    }

    if (action === 'balances') {
      const operationsAvailable=await financialOperationsAvailable();
      const clientPaymentQuery=supabaseAdmin.from('client_payments').select('client_id, amount, currency').eq('status','Aprobado');
      // Fetch clients, orders, payments, suppliers, purchases, and supplier payments in parallel
      const [
        clientsRes,
        ordersRes,
        clientPaymentsRes,
        supplierSummary,
      ] = await Promise.all([
        supabaseAdmin.from('clients').select('id, business_name'),
        supabaseAdmin.from('orders').select('client_id, total_amount, status'),
        operationsAvailable?clientPaymentQuery.is('reversed_at',null):clientPaymentQuery,
        completeList(supabaseAdmin.rpc('get_supplier_account_balances')),
      ]);

      if (clientsRes.error) throw clientsRes.error;
      if (ordersRes.error) throw ordersRes.error;
      if (clientPaymentsRes.error) throw clientPaymentsRes.error;

      // Compute client balances
      const clsMap: Record<string, any> = {};
      (clientsRes.data || []).forEach(c => {
        clsMap[c.id] = {
          id: c.id,
          full_name: c.business_name || '',
          business_name: c.business_name,
          total_orders_ars: 0,
          total_payments_ars: 0,
          balance_ars: 0,
          total_orders_usd: 0,
          total_payments_usd: 0,
          balance_usd: 0
        };
      });

      (ordersRes.data || []).forEach(o => {
        if (o.client_id && o.status !== 'Cancelado' && clsMap[o.client_id]) {
          const amt = Number(o.total_amount) || 0;
          clsMap[o.client_id].total_orders_ars += amt;
        }
      });

      (clientPaymentsRes.data || []).forEach(p => {
        if (p.client_id && clsMap[p.client_id]) {
          const amt = Number(p.amount) || 0;
          if (p.currency === 'USD') {
            clsMap[p.client_id].total_payments_usd += amt;
          } else {
            clsMap[p.client_id].total_payments_ars += amt;
          }
        }
      });

      Object.keys(clsMap).forEach(id => {
        clsMap[id].balance_ars = clsMap[id].total_orders_ars - clsMap[id].total_payments_ars;
        clsMap[id].balance_usd = clsMap[id].total_orders_usd - clsMap[id].total_payments_usd;
      });

      const clientsBalances = Object.values(clsMap).filter(c =>
        c.total_orders_ars > 0 || c.total_payments_ars > 0 || c.total_orders_usd > 0 || c.total_payments_usd > 0
      );


      // The same database projection used by the supplier account extract includes
      // opening balances and explicit historical inclusion/exclusion decisions.
      const suppliersBalances = supplierSummary.data.map(s => ({ ...s,
        coverage: s.start_date ? 'configured' : 'missing_opening' }));

      return NextResponse.json({ clientsBalances, suppliersBalances });
    }

    if (action === 'validations') {
      const { data, error } = await supabaseAdmin
        .from('orders')
        .select('*, clients(business_name), payment_methods(name)')
        .eq('payment_approved', false)
        .neq('status', 'Cancelado')
        .is(orderHistoryField, null)
        .order('order_date', { ascending: false });

      if (error) throw error;
      const filtered = (data || []).filter((o: any) => {
        const hasDeposit = o.totals?.has_deposit;
        const pmName = o.payment_methods?.name || '';
        const isCash = /efectivo|^contado$/i.test(pmName || "");
        return hasDeposit || !isCash;
      });

      return NextResponse.json({ validationOrders: filtered });
    }

    if (action === 'fetch-sheet') {
      const sheetUrl = searchParams.get('url');
      if (!sheetUrl) {
        return NextResponse.json({ error: 'URL requerida' }, { status: 400 });
      }

      const csv = await fetchSpreadsheetCsv(sheetUrl);
      return NextResponse.json({ success: true, csv });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });

  } catch (error: any) {
    if(error instanceof OperationError) return NextResponse.json({error:error.message},{status:error.status});
    console.error('[API Finanzas Data] Error:', error);
    const unavailable = /fetch failed|timeout|ECONN/i.test(String(error?.message || error));
    return NextResponse.json(
      { error: unavailable ? 'La base de datos no responde temporalmente.' : error.message || String(error) },
      { status: unavailable ? 503 : 500 }
    );
  }
}

const ACCOUNT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request) {
  try {
    const { db } = await financialContext(request, true);
    const body = await request.json().catch(() => null);
    if (!body || body.action !== 'toggle-account-active') {
      return NextResponse.json({ error: 'Acción inválida.' }, { status: 400 });
    }

    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const isActive = body.isActive;
    if (!ACCOUNT_UUID_RE.test(accountId) || typeof isActive !== 'boolean') {
      return NextResponse.json({ error: 'Parámetros inválidos para actualizar el estado de la cuenta.' }, { status: 400 });
    }

    if (!isActive) {
      const openCustody = await db
        .from('financial_custody_funds')
        .select('id')
        .eq('account_id', accountId)
        .eq('status', 'open')
        .limit(1);
      if (openCustody.error && !(['42P01', 'PGRST205'].includes(openCustody.error.code) && /financial_custody_funds/.test(openCustody.error.message))) {
        throw openCustody.error;
      }
      if ((openCustody.data || []).length > 0) {
        return NextResponse.json(
          { error: 'Los fondos bajo custodia abiertos deben cerrarse desde Operaciones especiales.' },
          { status: 400 }
        );
      }
    }

    const { data: updated, error } = await db
      .from('financial_accounts')
      .update({ is_active: isActive })
      .eq('id', accountId)
      .select('id, name, type, currency, is_active, is_custody')
      .maybeSingle();

    if (error) throw error;
    if (!updated) {
      return NextResponse.json({ error: 'No se encontró la cuenta financiera.' }, { status: 404 });
    }

    return NextResponse.json({ account: updated }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    if (error instanceof OperationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[API Finanzas Data PATCH] Error:', error);
    const unavailable = /fetch failed|timeout|ECONN/i.test(String(error?.message || error));
    return NextResponse.json(
      { error: unavailable ? 'La base de datos no responde temporalmente.' : error.message || String(error) },
      { status: unavailable ? 503 : 500 }
    );
  }
}
