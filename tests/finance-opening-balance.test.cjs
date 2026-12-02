const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function readModule(path, imports = require) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }).outputText, {exports, require: imports});
  return exports;
}
const operationTypes = readModule('src/lib/financialOperations/types.ts');
const operationReferences = readModule('src/lib/financialOperations/references.ts');
const movementRecipient = readModule('src/lib/financialOperations/treasuryMovementRecipient.ts');
const requestErrors = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/authenticatedRequest.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS }
}).outputText, {exports: requestErrors});

function route(prior,options={}) {
  const exports = {};
  let reads = 0;
  const selections=[];
  const db = {
    rpc: async () => prior,
    from: () => {
      reads++;
      let selection='';
      const query = { then: resolve => {
        if(selection==='operation_id' && options.probeError)return Promise.resolve({data:null,error:options.probeError}).then(resolve);
        if(selection.includes('financial_operations(') && options.relationshipError)return Promise.resolve({data:null,error:options.relationshipError}).then(resolve);
        if(selection.includes('financial_people(full_name)') && options.peopleRelationshipError)return Promise.resolve({data:null,error:options.peopleRelationshipError}).then(resolve);
        if(options.allocationsAvailable && selection.includes('supplier_purchases('))return Promise.resolve({data:null,error:{code:'PGRST201',message:'Multiple supplier purchase relationships'}}).then(resolve);
        return Promise.resolve({ data: selection==='operation_id'?[]:options.transactions || [], error: null }).then(resolve);
      }};
      query.select=text=>{selection=text;selections.push(text);return query;};
      for (const method of ['limit','lte', 'gte', 'order', 'range']) query[method] = () => query;
      return query;
    }
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/api/admin/finanzas-data/route.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }).outputText, {
    exports, process: { env: {} }, URL, Date,
    console: { error() {} },
    require: name => name === '@supabase/supabase-js' ? { createClient: () => db }
      : name === 'next/server' ? { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } }
      : name === '@/lib/financialOperations/server' ? {financialContext:async()=>({db})}
      : name === '@/lib/financialOperations/validation' ? {OperationError:class extends Error {}}
      : name === '@/lib/financialClassification/server' ? {movementClassifications:async()=>new Map(options.classifications)}
      : name === '@/lib/financialOperations/referenceServer' ? {movementApplications:async()=>new Map(options.applications)}
      : name === '@/lib/financialOperations/types' ? operationTypes
      : name === '@/lib/financialOperations/references' ? operationReferences
      : name === '@/lib/financialOperations/treasuryMovementRecipient' ? movementRecipient
      : name === '@/lib/financialOperations/partnerReporting' ? {partnerAssignments:async()=>new Map(),businessPortion:()=>({})}
      : { compareTreasuryTransactions: () => 0 }
  });
  return { GET: exports.GET, reads: () => reads,selections };
}

test('opening balance timeout fails the response before loading movements', async () => {
  const api = route({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
  const response = await api.GET({ url: 'https://example.test/api?action=transactions&startDate=2026-09-01' });
  assert.equal(response.status, 503);
  assert.equal(api.reads(), 0);
  assert.equal(response.body.transactions, undefined);
});

test('missing opening balance payload cannot become a zero balance', async () => {
  const api = route({ data: null, error: null });
  const response = await api.GET({ url: 'https://example.test/api?action=transactions&startDate=2026-09-01' });
  assert.equal(response.status, 500);
  assert.equal(api.reads(), 0);
});

test('pending migration preserves legacy movement reads and their running balances',async()=>{
 const api=route({data:[{account_id:'account',balance:100}],error:null},{probeError:{code:'42703',message:'column cash_transactions.operation_id does not exist'},transactions:[{id:'tx',created_at:'2026-10-01',financial_account_id:'account',amount:25,type:'egreso'}]});
 const response=await api.GET({url:'https://example.test/api?action=transactions&startDate=2026-10-01'});
 assert.equal(response.status,200);assert.equal(response.body.features.financialOperations,false);
 assert.equal(response.body.transactions[0].running_balance,75);
 assert.ok(!api.selections[1].includes('financial_operations('));assert.ok(!api.selections[1].replace('payment_planning_realizations(id,item_id,reversed_at)','').includes('reversed_at'));
});
test('missing operation relationship retries only the legacy query',async()=>{
 const api=route({data:[],error:null},{relationshipError:{code:'PGRST200',message:"relationship between cash_transactions and financial_operations was not found"}});
 const response=await api.GET({url:'https://example.test/api?action=transactions&startDate=2026-10-01'});
 assert.equal(response.status,200);assert.equal(response.body.features.financialOperations,false);
 assert.equal(api.reads(),3);assert.ok(!api.selections[2].includes('financial_operations('));
});
test('permission errors do not fall back to another ledger read',async()=>{
 const api=route({data:[],error:null},{probeError:{code:'42501',message:'permission denied'}});
 const response=await api.GET({url:'https://example.test/api?action=transactions&startDate=2026-10-01'});
 assert.equal(response.status,500);assert.equal(api.reads(),1);
});

test('missing people relationship keeps operation details and legacy employee names', async () => {
  const api = route({ data: [], error: null }, {
    peopleRelationshipError: { code: 'PGRST200', message: 'No relationship between financial_operations and financial_people' },
    transactions: [{ id: 'legacy-payroll', type: 'egreso', category: 'Sueldos', amount: 100, employees: { full_name: 'Personal histórico' } }],
  });
  const response = await api.GET({ url: 'https://example.test/api?action=transactions' });
  assert.equal(response.status, 200);
  assert.equal(response.body.features.financialOperations, true);
  assert.equal(response.body.transactions[0].recipient_name, 'Personal histórico');
  assert.ok(api.selections[2].includes('financial_operations('));
  assert.ok(!api.selections[2].includes('financial_people('));
});

test('Treasury XLSX exports employee and supplier recipients from the ledger', async () => {
  const XLSX = require('xlsx');
  let workbook;
  const { downloadTreasuryMovements } = readModule('src/lib/financialOperations/downloadTreasuryMovements.ts', name => {
    if (name === 'xlsx') return { ...XLSX, writeFile: book => { workbook = book; } };
    if (name === './types') return operationTypes;
    if (name === './references') return operationReferences;
    if (name === '../financialAccountLabels') return readModule('src/lib/financialAccountLabels.ts');
    if (name === '../treasuryTransactionTime') return readModule('src/lib/treasuryTransactionTime.ts');
    throw new Error(`Unexpected import ${name}`);
  });

  const base = { created_at: '2026-11-27T10:00:00-03:00', type: 'egreso', concept: 'Pago al personal', amount: 50000, currency: 'ARS' };
  const payroll = { ...base, category: 'Sueldos' };
  const supplier = { ...base, category: 'Proveedores', concept: 'Pago a proveedor' };
  const replacedPayment = { suppliers: { name: 'Proveedor reemplazado' }, reversed_at: '2026-11-26T15:00:00Z' };
  const currentPayment = { suppliers: { name: 'Proveedor registrado' }, reversed_at: null };
  const api = route({ data: [], error: null }, {
    classifications: [['classified', { concept: 'Pago al personal', person: 'Persona clasificada' }]],
    transactions: [
      { ...payroll, id: 'employee', employees: { full_name: 'Personal de nómina' } },
      { ...payroll, id: 'temporary', financial_operations: { operation_type: 'payroll_payment', status: 'posted', financial_people: { full_name: 'Personal eventual' } } },
      { ...payroll, id: 'beneficiary', financial_operations: { operation_type: 'payroll_payment', status: 'posted', detail: { beneficiary: 'Beneficiario histórico' } } },
      { ...payroll, id: 'classified' },
      { ...supplier, id: 'supplier', supplier_payments: [replacedPayment, currentPayment, currentPayment] },
      { ...supplier, id: 'cancelled-supplier', financial_operations: { operation_type: 'supplier_payment', status: 'cancelled' }, supplier_payments: [replacedPayment, { ...currentPayment, reversed_at: '2026-11-28T15:00:00Z' }] },
      { ...supplier, id: 'eventual-supplier', financial_operations: { operation_type: 'supplier_payment', status: 'posted', detail: { supplier_name: 'Proveedor eventual' } } },
      { ...payroll, id: 'unlinked' },
    ],
  });
  const response = await api.GET({ url: 'https://example.test/api?action=transactions' });
  assert.equal(response.status, 200);
  assert.ok(api.selections[1].includes('financial_people(full_name)'));
  await downloadTreasuryMovements(response.body.transactions);

  const saved = XLSX.read(XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' }), { cellNF: true });
  const sheet = saved.Sheets.Movimientos;
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  const recipients = Object.fromEntries(rows.map(row => [row['Código'], row.Destinatario]));
  assert.deepEqual(recipients, {
    'PAG-EMPLOYEE': 'Personal de nómina',
    'PAG-TEMPORARY': 'Personal eventual',
    'PAG-BENEFICIARY': 'Beneficiario histórico',
    'PAG-CLASSIFIED': 'Persona clasificada',
    'PAG-SUPPLIER': 'Proveedor registrado',
    'PAG-CANCELLED-SUPPLIER': 'Proveedor registrado',
    'PAG-EVENTUAL-SUPPLIER': 'Proveedor eventual',
    'PAG-UNLINKED': '',
  });
  assert.equal(rows.find(row => row['Código'] === 'PAG-EMPLOYEE').Concepto, 'Pago al personal');
  assert.equal(rows[0].Monto, -50000);
  assert.equal(sheet.A2.z, 'dd/mm/yyyy');
});

test('active migration reads supplier invoices despite allocation relationship',async()=>{
 const api=route({data:[],error:null},{allocationsAvailable:true,transactions:[{id:'tx',created_at:'2026-10-01',financial_account_id:'account',amount:25,type:'egreso'}]});
 const response=await api.GET({url:'https://example.test/api?action=transactions&startDate=2026-10-01'});
 assert.equal(response.status,200);
 assert.equal(response.body.features.financialOperations,true);
 assert.equal(response.body.transactions.length,1);
});

test('only active customer refunds without an order appear as pending',async()=>{
 const refund={created_at:'2026-10-01',financial_account_id:'account',amount:25,type:'egreso',category:'Recaudación',concept:'Devolución parcial de cobro'};
 const api=route({data:[],error:null},{transactions:[
   {...refund,id:'legacy'},
   {...refund,id:'catalog',concept:'Detalle manual',financial_concepts:{category:'Recaudación',movement_type:'Egreso',concept:'Devolución de cobro'}},
   {...refund,id:'linked',refund_order_id:'order'},
   {...refund,id:'bank'},
   {...refund,id:'cancelled',financial_operations:{status:'cancelled'}},
   {...refund,id:'incoming',type:'ingreso'},
 ],applications:[['bank',[{id:'order',kind:'Pedido',code:'PED-01'}]]]});
 const response=await api.GET({url:'https://example.test/api?action=transactions&startDate=2026-10-01'});
 assert.equal(response.status,200);
 const pending=response.body.transactions.filter(t=>t.refund_order_pending).map(t=>t.id).sort();
 assert.deepEqual(Array.from(pending),['catalog','legacy']);
});
