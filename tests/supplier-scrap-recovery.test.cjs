const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { randomUUID } = require('node:crypto');

function loadTs(file, requireImpl) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require: requireImpl || (() => { throw new Error('unexpected require'); }),
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key' } },
    Intl, Date, Set, Map, Number, Object, Array, Error, URL, URLSearchParams, Request, Response, Promise, console,
  });
  return exports;
}

const supplierAccount = loadTs('src/lib/supplierAccount.ts');
const serviceLib = loadTs('src/lib/supplierAccounts/service.ts', (id) => {
  if (id === '../supplierAccount') return supplierAccount;
  throw new Error(id);
});

const baseServicePayload = (overrides = {}) => ({
  id: randomUUID(),
  requestId: randomUUID(),
  supplierId: randomUUID(),
  type: 'Nota de Crédito',
  number: 'SCRAP-RT-100',
  date: '2026-10-15',
  dueDate: '',
  currency: 'ARS',
  description: 'Canje de mercadería por entrega de scrap',
  evidence: 'Remito de scrap RT-100',
  reason: 'Compensación por scrap entregado',
  linkedPurchaseId: randomUUID(),
  total: '121000.00',
  lines: [{ description: 'Scrap polietileno', quantity: '1', unitPrice: '100000.00', vat: '21' }],
  eerrImpact: 'scrap_recovery',
  ...overrides,
});

test('validateSupplierService allows scrap_recovery EERR impact only on Nota de Crédito', () => {
  const valid = serviceLib.validateSupplierService(baseServicePayload());
  assert.equal(valid.eerrImpact, 'scrap_recovery');
  assert.equal(valid.total, '121000.00');

  const withoutImpact = serviceLib.validateSupplierService(baseServicePayload({ eerrImpact: '' }));
  assert.equal('eerrImpact' in withoutImpact, false);

  assert.throws(
    () => serviceLib.validateSupplierService(baseServicePayload({ type: 'Factura' })),
    /solo aplica a Notas de Crédito/,
  );
  assert.throws(
    () => serviceLib.validateSupplierService(baseServicePayload({ type: 'Nota de Débito' })),
    /solo aplica a Notas de Crédito/,
  );
  assert.throws(
    () => serviceLib.validateSupplierService(baseServicePayload({ eerrImpact: 'other_invalid' })),
    /solo aplica a Notas de Crédito/,
  );
});

test('supplier-accounts scrapPending view returns only scrap receptions without active linked NC and receipt action persists flag', async () => {
  const supId = randomUUID();
  const recPending = randomUUID();
  const recCovered = randomUUID();
  const recAnnulledNc = randomUUID();
  const purPending = randomUUID();
  const purCovered = randomUUID();
  const purAnnulledNc = randomUUID();

  const updates = [];
  const fixtures = {
    purchase_receptions: [
      { id: recPending, supplier_id: supId, delivery_slip_number: 'RT-001', reception_date: '2026-10-10T12:00:00Z', currency: 'ARS', notes: 'Canje 300kg', is_scrap_exchange: true, supplier: { name: 'Proveedor A' }, purchase_orders: { oc_code: 'OC-10' }, purchase_reception_orders: [] },
      { id: recCovered, supplier_id: supId, delivery_slip_number: 'RT-002', reception_date: '2026-10-11T12:00:00Z', currency: 'ARS', notes: 'Ya con NC', is_scrap_exchange: true, supplier: { name: 'Proveedor A' }, purchase_orders: null, purchase_reception_orders: [] },
      { id: recAnnulledNc, supplier_id: supId, delivery_slip_number: 'RT-003', reception_date: '2026-10-12T12:00:00Z', currency: 'ARS', notes: 'NC anulada', is_scrap_exchange: true, supplier: { name: 'Proveedor A' }, purchase_orders: null, purchase_reception_orders: [] },
    ],
    supplier_purchases: [
      { id: purPending, supplier_id: supId, purchase_reception_id: recPending, invoice_number: 'RT-001', total_amount: 150000, paid_amount: 0, credit_applied_amount: 0, currency: 'ARS', status: 'Pendiente', document_type: 'Remito' },
      { id: purCovered, supplier_id: supId, purchase_reception_id: recCovered, invoice_number: 'RT-002', total_amount: 80000, paid_amount: 0, credit_applied_amount: 80000, currency: 'ARS', status: 'Pagado', document_type: 'Remito' },
      { id: purAnnulledNc, supplier_id: supId, purchase_reception_id: recAnnulledNc, invoice_number: 'RT-003', total_amount: 90000, paid_amount: 0, credit_applied_amount: 0, currency: 'ARS', status: 'Pendiente', document_type: 'Remito' },
    ],
    supplier_service_documents: [
      { linked_purchase_id: purCovered, document_type: 'Nota de Crédito', bill: { status: 'Conciliado' } },
      { linked_purchase_id: purAnnulledNc, document_type: 'Nota de Crédito', bill: { status: 'Anulado' } },
    ],
  };

  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'actor-1' } }, error: null }) },
    rpc: async (fn, args) => ({ data: args.p_id || recPending, error: null }),
    from: (table) => {
      const q = {
        then: (resolve, reject) => Promise.resolve({ data: fixtures[table] || [], error: null }).then(resolve, reject),
        update: (patch) => ({
          eq: (col, val) => {
            updates.push({ table, patch, col, val });
            return Promise.resolve({ data: null, error: null });
          },
        }),
      };
      for (const m of ['select', 'eq', 'neq', 'in', 'order', 'range', 'maybeSingle', 'single']) {
        q[m] = () => q;
      }
      return q;
    },
  };

  const route = loadTs('src/app/api/admin/supplier-accounts/route.ts', (id) => {
    if (id === 'next/server') return { NextResponse: { json: (body, init) => Response.json(body, init) } };
    if (id === '@supabase/supabase-js') return { createClient: () => db };
    if (id.includes('purchaseAccess')) return { requirePurchaseOperator: async () => null };
    if (id.includes('financeAdminAccess')) return { requireFinanceAdmin: async () => null };
    if (id.includes('sheetSync')) return { processSupplierSheetJob: async () => ({ synced: true }) };
    if (id.includes('supplierAccount')) return supplierAccount;
    if (id.includes('references')) return { movementCode: () => 'PAG-1' };
    if (id.includes('referenceServer')) return { supplierReferenceData: async () => ({ movements: [], byPurchase: new Map(), byPayment: new Map() }) };
    throw new Error('Unhandled import: ' + id);
  });

  const res = await route.GET(new Request('https://erp.test/api/admin/supplier-accounts?view=scrapPending', {
    headers: { authorization: 'Bearer test' },
  }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.items.length, 2);
  assert.deepEqual(body.items.map(i => i.deliverySlipNumber), ['RT-001', 'RT-003']);
  assert.equal(body.items[0].ocCodes, 'OC-10');
  assert.equal(body.items[0].amount, 150000);

  const newRecId = randomUUID();
  const postRes = await route.POST(new Request('https://erp.test/api/admin/supplier-accounts', {
    method: 'POST',
    headers: { authorization: 'Bearer test' },
    body: JSON.stringify({
      action: 'receipt',
      id: newRecId,
      supplierId: supId,
      poIds: [],
      slip: 'RT-NEW',
      date: '2026-10-15',
      currency: 'ARS',
      stock: true,
      close: false,
      scrapExchange: true,
      notes: 'Scrap entrega',
      items: [{ productId: randomUUID(), productName: 'Insumo', quantity: 10, unitCost: 5000 }],
    }),
  }));
  assert.equal(postRes.status, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(updates)), [{ table: 'purchase_receptions', patch: { is_scrap_exchange: true }, col: 'id', val: newRecId }]);
});
