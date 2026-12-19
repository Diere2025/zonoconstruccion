const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, context) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
  }).outputText;
  vm.runInNewContext(source, { ...context, exports });
  return exports;
}
async function test() {
  const date = '02/12/2026';
  const tables = { suppliers: [{ id: 'supplier', name: 'Mundileno' }], products: [],
    purchase_orders: [], purchase_receptions: [], purchase_order_items: [], supplier_account_starts: [] };
  const calls = [];
  const db = {
    from(table) {
      let rows = tables[table];
      return {
        select() { return this; }, order() { return this; }, range() { return this; }, gte() { return this; },
        in(column, ids) { rows = rows.filter(row => ids.includes(row[column])); return this; },
        insert(payload) {
          rows = [].concat(payload).map((row, i) => ({ ...row, id: table + (tables[table].length + i) }));
          tables[table].push(...rows);
          return this;
        },
        single() { return { data: rows[0] }; },
        then(ok, fail) { return Promise.resolve({ data: rows }).then(ok, fail); },
      };
    },
    async rpc(name, args) {
      assert.equal(name, 'register_supplier_receipt');
      calls.push(args);
      tables.purchase_receptions.push({supplier_id: args.p_supplier, delivery_slip_number: args.p_slip});
      return {error: null};
    },
  };
  const order = code => [code, date, 'Mundileno', '', '', '', '', 1400, 'Pendiente'];
  const item = code => [code, date, 'Mundileno', 'Recuperado Azul', 20, 70, 1400, 0];
  const zono = [[[], order('DUP')], [[], item('DUP')], [[]], [[]]];
  const aquafort = [[[], order('OP-A'), order('DUP')], [[], item('OP-A'), item('DUP')],
    [[], ['DR-24', date, 'Mundileno', 'Recuperado Azul', 10, 'OP-A', '00034']]];
  const guard = load('src/lib/erp/purchaseReceptionGuard.ts', {});
  const api = load('src/lib/erp/purchaseSheetSync.ts', {
    process, crypto: require('node:crypto'), console,
    require: name => name.includes('supabase') ? {createClient: () => db}
      : name.includes('googleSheets') ? {getGoogleAccessToken: async () => 'test'} : guard,
    fetch: async url => {
      assert.ok(url.includes('values:batchGet'), 'No spreadsheet writes expected');
      const values = url.includes('1nm_kcua') ? aquafort : zono;
      return {ok: true, json: async () => ({valueRanges: values.map(values => ({values}))})};
    },
  });
  const preview = await api.contrastAndSyncPurchaseSheet({});
  assert.deepEqual(Array.from(preview.sheetToErp.missingOCs, row => row.oc_code), ['OP-A']);
  assert.equal(preview.sheetToErp.missingReceptions[0].source, 'Aquafort');
  assert.ok(preview.review.some(msg => msg.includes('DUP')));
  assert.equal(tables.purchase_orders.length, 0);
  const result = await api.contrastAndSyncPurchaseSheet({execute:true, operatorId:'operator'});
  assert.equal(result.executed.importedOCsCount, 1);
  assert.equal(tables.purchase_order_items[0].quantity_ordered, 20);
  assert.equal(tables.purchase_order_items[0].product_id, null);
  assert.equal(calls[0].p_slip, '00034');
  assert.equal(calls[0].p_stock, false);
  const retry = await api.contrastAndSyncPurchaseSheet({execute:true, operatorId:'operator'});
  assert.equal(retry.executed.importedOCsCount, 0);
  assert.equal(retry.executed.importedReceptionsCount, 0);
  assert.equal(retry.executed.pushedOCsCount, 0);
  aquafort[0].push(order('OP-B'));
  const received = item('OP-B');
  received[7] = 20;
  aquafort[1].push(received);
  aquafort[2].push(['', date, 'Mundileno', 'Recuperado Azul', 20, 'OP-B', '530']);
  tables.supplier_account_starts.push({supplier_id: 'supplier', start_date: '2026-12-02'});
  const historical = await api.contrastAndSyncPurchaseSheet({execute: true, operatorId: 'operator'});
  assert.ok(historical.review.some(message => message.includes('OP-B') && message.includes('apertura')));
  assert.equal(historical.executed.importedReceptionsCount, 0);
  assert.equal(tables.purchase_orders.find(row => row.oc_code === 'OP-B').status, 'Cumplido');
  assert.equal(tables.purchase_order_items.at(-1).legacy_received_quantity, 20);
  aquafort[0].push(order('OP-C'));
  aquafort[1].push(item('OP-C'));
  tables.purchase_orders.push({
    id: 'po-c', oc_code: 'OP-C', supplier_id: 'supplier', order_date: '2026-12-02T15:00:00-03:00',
    currency: 'ARS', status: 'Parcial', notes: '[Planilla OC Aquafort]',
    purchase_order_items: [{ id: 'poi-c', product_id: null, raw_product_name: 'Recuperado Azul', quantity_ordered: 20, quantity_received: 12, unit_cost: 70, status: 'Parcial' }],
  });
  aquafort[2].push(['', '03/12/2026', 'Mundileno', 'Recuperado Azul', 10, 'OP-C', '531']);
  const overPending = await api.contrastAndSyncPurchaseSheet({execute: true, operatorId: 'operator'});
  assert.ok(overPending.review.some(message => message.includes('OP-C') && message.includes('03/12/2026')));
  assert.equal(overPending.executed.importedReceptionsCount, 0);

  // Verify ERP -> Aquafort mirror for suppliers with business_unit === 'Aquafort'
  const aqWrites = [];
  const aqOrder = {
    id: 'po-aq-1', oc_code: 'OP000558', supplier_id: 'supplier', order_date: '2026-12-17T16:43:00Z',
    estimated_delivery_date: null, payment_condition: 'Efectivo', payment_term_days: 0,
    currency: 'ARS', status: 'Pendiente', notes: '',
    supplier: { name: 'Centuma', business_unit: 'Aquafort' },
    purchase_order_items: [{ id: 'poi-aq-1', product_id: null, raw_product_name: 'Recuperado- Negro económico', quantity_ordered: 500, unit_cost: 3045.2, status: 'Pendiente' }],
  };
  const aqDb = {
    from() {
      return {
        select() { return this; }, in() { return this; }, order() { return this; },
        then(ok, fail) { return Promise.resolve({ data: [aqOrder], error: null }).then(ok, fail); },
      };
    },
  };
  const aqApi = load('src/lib/erp/purchaseSheetSync.ts', {
    process, crypto: require('node:crypto'), console,
    require: name => name.includes('supabase') ? { createClient: () => aqDb }
      : name.includes('googleSheets') ? { getGoogleAccessToken: async () => 'test' } : guard,
    fetch: async (url, options) => {
      assert.ok(url.includes('1nm_kcua'), 'Expected Aquafort spreadsheet target: ' + url);
      if (url.includes('values:batchGet')) return { ok: true, json: async () => ({ valueRanges: [{ values: [['Código OC'], ['OP000852', '14/12/2026', 'Gavaplast']] }, { values: [['N° Pedido']] }] }) };
      if (url.includes('?fields=')) return { ok: true, json: async () => ({ sheets: [{ properties: { title: 'OCs', sheetId: 1, gridProperties: { rowCount: 1000 } } }, { properties: { title: 'DetalleOCs', sheetId: 2, gridProperties: { rowCount: 2000 } } }] }) };
      if (url.includes('values:batchUpdate')) { aqWrites.push(...JSON.parse(options.body).data); return { ok: true }; }
      throw new Error('Unexpected fetch: ' + url);
    },
  });
  const pushRes = await aqApi.syncErpPurchaseOrdersToSheet(['po-aq-1']);
  assert.equal(pushRes.pushedOCsCount, 1);
  assert.equal(pushRes.pushedItemsCount, 1);
  assert.equal(aqWrites[0].range, "'OCs'!A3:G3");
  assert.equal(aqWrites[1].range, "'DetalleOCs'!A2:G2");
  assert.equal(aqWrites[2].range, "'DetalleOCs'!K2:M2");
  console.log('Aquafort: vista previa, importación de insumos, remito, colisiones, saldo pendiente, reintento y espejo ERP -> Aquafort verificados.');
}
test().catch(error => {console.error(error);process.exitCode = 1;});
