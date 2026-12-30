const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,imports={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:n=>{if(n in imports)return imports[n];throw new Error('Unknown import '+n);},Date,Map,Set,Number,String,Math,Object,Array,Promise,setTimeout,console,process:{env:{}}});return exports;}
const changes=load('src/lib/importChanges.ts'),orderSync=load('src/lib/orderSync.ts'),lookup=load('src/lib/importOrderLookup.ts',{'./orderSync':orderSync}),wholesale=load('src/lib/wholesaleOrders.ts');
function fixture(){
 const row=Array(38).fill('');Object.assign(row,{0:'Pendiente',1:'AQU123',2:'8/10/2026',3:'1/10/2026',4:'8/10/2026',5:'Cliente',11:'WhatsApp',21:'Tarjeta',25:'10',28:'75',29:'85',30:'Tanque',31:'1',32:'100',34:'Descuento Mayorista',35:'1',36:'-25'});
 const order={id:'O',legacy_code:'AQU123',status:'Pendiente',client_id:'C',channel:'mayorista',order_medium_id:'WP',payment_method_id:'PM',total_amount:'85.00',order_discount_type:'fixed',order_discount_value:'25.00',order_discount_amount:'25.00',totals:{subtotal:100,freight:0,payment_surcharges:10,deposit_amount:0,pending_balance:85,order_discount_type:'fixed',order_discount_value:25,order_discount_amount:25,existing_metadata:'preserved'}};
 const tables={orders:[order],products:[{id:'P',name:'Tanque',sku:'T'}],order_items:[{id:'I',order_id:'O',product_name:'Tanque',quantity:1,unit_price:'100.00',product_id:'P'}],order_mediums:[{id:'WP',name:'WhatsApp'}],payment_methods:[{id:'PM',name:'Tarjeta',surcharge_percentage:10}]};
 const writes=[],alerts=[];let fail=false,denied=false;
 const db={from(table){let data=[...(tables[table]||[])],patch,operation='read',columns;const q={select(value){columns=value;return q;},limit(){return q;},order(){return q;},range(from,to){data=data.slice(from,to+1);return q;},in(k,values){data=data.filter(r=>values.includes(r[k]));return q;},or(){return q;},eq(k,v){data=data.filter(r=>r[k]===v);return q;},is(){return q;},neq(){return q;},update(value){patch=value;operation='update';return q;},delete(){throw new Error('Unexpected item deletion');},insert(){throw new Error('Unexpected insert');},then(resolve){if(operation==='update'){if(fail)return Promise.resolve({error:{message:'write failed'}}).then(resolve);for(const item of data){writes.push({table,patch:structuredClone(patch)});Object.assign(item,structuredClone(patch));}return Promise.resolve({error:null}).then(resolve);}const projected=data.map(r=>columns?Object.fromEntries(columns.split(',').map(k=>k.trim()).filter(k=>k in r).map(k=>[k,structuredClone(r[k])])):structuredClone(r));return Promise.resolve({data:projected,error:null}).then(resolve);}};return q;}};
 const route=load('src/app/api/admin/import-sheet/route.ts',{'@/lib/importAlerts':{isImportWarning:m=>/⚠|❌|advertencia/i.test(m),reportImportAlerts:async(db,actor,context,warnings)=>{alerts.push({actor,context,warnings});return {tickets:[{id:"T",number:"1",reused:false}],failed:0}}},'@/lib/systemAdminAccess':{authenticateOrderSyncOperator:async()=>denied?{user:null,status:403,error:'denied'}:{user:{id:'ADMIN'}}},'next/server':{NextResponse:{json:(body,opts)=>({body,status:opts?.status||200})}},'@supabase/supabase-js':{createClient:()=>db},'@/lib/orderCategory':load('src/lib/orderCategory.ts'),'@/lib/googleSheets':{normalizePaymentMethodForSheet:v=>v,createLogisticsCancellationReasonLookup:()=>async()=>null},'@/lib/orderSync':orderSync,'@/lib/importOrderLookup':lookup,'@/lib/importChanges':changes,'@/lib/deliveryAttemptSync':{centralDeliveryOutcome:()=>null},'@/lib/wholesaleOrders':wholesale,'@/lib/importStatus':{isJazminCentralCancellation:()=>false}});
 const run=()=>route.POST({json:async()=>({sheetName:'Central',rows:[row],syncPaymentMethods:true,skipCAMB:true,defaultChannel:'mayorista'})});
 return {order,row,writes,alerts,run,denyAccess(){denied=true;},failWrites(){fail=true;}};
}
test('la fecha de solicitud y la del ERP protegen pedidos anteriores a 2026', async () => {
  for (const [sheetDate, storedDate, expectedUpdates] of [
    ['31/12/2025', '2026-01-01', 0],
    ['01/01/2026', '2025-12-31', 0],
    ['01/01/2026', '2026-01-01', 1]
  ]) {
    const f = fixture();
    f.row[3] = sheetDate;
    f.order.order_date = storedDate;
    f.order.total_amount = '80.00';
    const response = await f.run();
    assert.equal(response.status, 200);
    assert.equal(response.body.totalUpdated, expectedUpdates);
    if (!expectedUpdates) assert.equal(f.writes.length, 0);
  }
});
test('repeated import with surcharge and wholesale discount writes nothing when values match',async()=>{const f=fixture();for(let i=0;i<2;i++){const r=await f.run();assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.totalUpdated,0);assert.equal(r.body.updatedOrders.length,0);}assert.equal(f.writes.length,0);});
test('real payment, discount and contact changes count one order, then next import writes nothing',async()=>{const f=fixture();f.order.total_amount='80.00';f.order.order_discount_amount='20.00';f.order.order_medium_id='OLD';const first=await f.run();assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.totalUpdated,1);assert.equal(first.body.updatedOrders[0].code,'AQU123');assert.match(first.body.updatedOrders[0].changes.join(';'),/importe total: \$80 → \$85/);assert.match(first.body.updatedOrders[0].changes.join(';'),/medio de contacto/);assert.equal(f.order.totals.existing_metadata,'preserved');const writes=f.writes.length;assert.ok(writes>1);const second=await f.run();assert.equal(second.body.totalUpdated,0);assert.equal(f.writes.length,writes);});
test('failed payment write is not counted as an updated order',async()=>{const f=fixture();f.order.total_amount='80.00';f.failWrites();const r=await f.run();assert.equal(r.body.totalUpdated,0);assert.match(r.body.warnings.join(';'),/write failed/);});
test('numeric storage and object key order do not cause false differences',()=>{assert.equal(changes.importValuesEqual({subtotal:'100.00',freight:0},{freight:0,subtotal:100}),true);assert.equal(Object.keys(changes.changedImportFields({total_amount:'85.00'},{total_amount:85})).length,0);assert.equal(changes.importValuesEqual(null,0),false);assert.equal(changes.importValuesEqual(85,85.01),false);});

test('describeImportChanges muestra el antes y después en estado, canal y categoría',()=>{const list=changes.describeImportChanges({status:'Pendiente',channel:'mostrador_minorista',category:'OTRO'},{status:'Entregando',channel:'mayorista',category:'TAN'});assert.deepEqual(list,['estado: Pendiente → Entregando','canal: mostrador_minorista → mayorista','categoría: OTRO → TAN']);});

test('una fila parcial no reemplaza artículos ni importes de un pedido con continuaciones',async()=>{
 const f=fixture();f.order.legacy_code='AQU123 / AQU999';f.order.total_amount='150.00';
 f.order.order_discount_amount='50.00';
 const response=await f.run();assert.equal(response.status,200,JSON.stringify(response.body));
 assert.equal(f.order.total_amount,'150.00');assert.equal(f.order.order_discount_amount,'50.00');
 assert.equal(f.writes.length,0);assert.match(response.body.warnings.join(';'),/fila parcial/);assert.equal(f.alerts.length,1);assert.equal(f.alerts[0].actor,'ADMIN');assert.equal(f.alerts[0].context.order.codes,'AQU123 / AQU999');assert.equal(f.alerts[0].context.order.total,'150.00');assert.equal(response.body.supportAlerts.tickets[0].id,'T');
});

test('una fila parcial de un pedido agrupado ya entregado no abre alerta ni modifica el ERP',async()=>{
 const f=fixture();f.order.legacy_code='JS26294 / JS26442';f.order.status='Entregado';f.order.total_amount='1650000';
 f.row[1]='JS26294';
 const response=await f.run();assert.equal(response.status,200,JSON.stringify(response.body));
 assert.equal(f.writes.length,0);assert.equal(response.body.warnings.length,0);assert.equal(f.alerts.length,0);
 assert.match(response.body.logs.join(';'),/ya Entregado en el ERP/);
});

test('una sesión sin permisos no importa ni crea avisos',async()=>{const f=fixture();f.denyAccess();const response=await f.run();assert.equal(response.status,403);assert.equal(f.writes.length,0);assert.equal(f.alerts.length,0);});
test('retira de la importación pedidos protegidos de empleados, también en filas agrupadas',async()=>{const f=fixture();f.order.employee_withdrawal=true;f.order.total_amount='80.00';f.row[1]='AQU123 / AQU999';const response=await f.run();assert.equal(response.status,200,JSON.stringify(response.body));assert.equal(f.writes.length,0);assert.equal(response.body.totalUpdated,0);assert.equal(response.body.warnings.length,0);assert.match(response.body.logs.join(';'),/retiro de empleado conservado/);});

test('al actualizar artículos conserva payments_breakdown dentro de totals para no disparar el guard de cobros', async () => {
  const row = Array(38).fill('');
  Object.assign(row, { 0: 'Pendiente', 1: 'AQ-FP00064', 2: '02/12/2026', 3: '01/12/2026', 4: '08/12/2026', 5: 'Sergio Bruno', 11: 'WhatsApp', 21: 'Contado', 24: '610000', 25: '0', 27: '0', 28: '2029320', 29: '1419320', 30: 'Tanque 3000L', 31: '4', 32: '539900', 34: 'Descuento Compra Mayorista', 35: '1', 36: '-225480' });
  const breakdown = [{ id: '2s6u22e', amount: 610000, total: 610000 }];
  const order = { id: 'O2', legacy_code: 'AQ-FP00064', status: 'Pendiente', client_id: 'C', channel: 'mayorista', order_medium_id: 'WP', payment_method_id: 'PM', total_amount: 2029320, order_discount_type: 'fixed', order_discount_value: 225480, order_discount_amount: 225480, totals: { subtotal: 2159600, freight: 0, payment_surcharges: 0, deposit_amount: 610000, pending_balance: 1324120, payments_breakdown: breakdown } };
  const tables = { orders: [order], products: [{ id: 'P1', name: 'Tanque 3000L', sku: 'T3000' }], order_items: [{ id: 'I1', order_id: 'O2', product_name: 'Tanque 3000L', quantity: 2, unit_price: 539900, product_id: 'P1' }], order_mediums: [{ id: 'WP', name: 'WhatsApp' }], payment_methods: [{ id: 'PM', name: 'Contado', surcharge_percentage: 0 }] };
  const db = {
    from(table) {
      let data = [...(tables[table] || [])], patch, operation = 'read', columns;
      const q = {
        select(value) { columns = value; return q; }, limit() { return q; }, order() { return q; }, range(from, to) { data = data.slice(from, to + 1); return q; },
        in(k, values) { data = data.filter(r => values.includes(r[k])); return q; },
        or() { return q; }, eq(k, v) { data = data.filter(r => r[k] === v); return q; },
        is() { return q; }, neq() { return q; },
        update(value) { patch = value; operation = 'update'; return q; },
        delete() { operation = 'delete'; return q; },
        insert(value) { patch = value; operation = 'insert'; return q; },
        then(resolve) {
          if (operation === 'update') {
            for (const item of data) Object.assign(item, structuredClone(patch));
            return Promise.resolve({ error: null }).then(resolve);
          }
          if (operation === 'delete' || operation === 'insert') return Promise.resolve({ error: null }).then(resolve);
          const projected = data.map(r => columns ? Object.fromEntries(columns.split(',').map(k => k.trim()).filter(k => k in r).map(k => [k, structuredClone(r[k])])) : structuredClone(r));
          return Promise.resolve({ data: projected, error: null }).then(resolve);
        }
      };
      return q;
    }
  };
  const route = load('src/app/api/admin/import-sheet/route.ts', {
    '@/lib/importAlerts': { isImportWarning: m => /⚠|❌|advertencia/i.test(m), reportImportAlerts: async () => ({ tickets: [], failed: 0 }) },
    '@/lib/systemAdminAccess': { authenticateOrderSyncOperator: async () => ({ user: { id: 'ADMIN' } }) },
    'next/server': { NextResponse: { json: (body, opts) => ({ body, status: opts?.status || 200 }) } },
    '@supabase/supabase-js': { createClient: () => db },
    '@/lib/orderCategory': load('src/lib/orderCategory.ts'),
    '@/lib/googleSheets': { normalizePaymentMethodForSheet: v => v, createLogisticsCancellationReasonLookup: () => async () => null },
    '@/lib/orderSync': orderSync, '@/lib/importOrderLookup': lookup, '@/lib/importChanges': changes,
    '@/lib/deliveryAttemptSync': { centralDeliveryOutcome: () => null },
    '@/lib/wholesaleOrders': wholesale, '@/lib/importStatus': { isJazminCentralCancellation: () => false }
  });
  const response = await route.POST({ json: async () => ({ sheetName: 'Central/Ruteo', rows: [row], skipCAMB: true, defaultChannel: 'mostrador_minorista', isCentralSheet: true }) });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(order.totals.payments_breakdown, breakdown);
  assert.ok(!response.body.updatedOrders[0].changes.some(c => c.includes('$2.029.320 → $2.029.320')), 'no debe informar importe total sin cambios');
});

test('no re-actualiza artículos cuando dos productos comparten nombre normalizado ni pisa una categoría específica con Otros', async () => {
  const f = fixture();
  f.order.category = 'MIAMI GL';
  f.order.total_amount = '100.00';
  f.row[28] = '100'; f.row[29] = '100'; f.row[25] = '0'; f.row[34] = ''; f.row[35] = ''; f.row[36] = '';
  const r = await f.run();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(f.order.category, 'MIAMI GL');
});

test('reintenta una vez el cambio de estado ante statement timeout transitorio sin generar alerta', async () => {
  const f = fixture();
  f.order.status = 'Entregando';
  f.row[0] = 'Entregado';
  let statusAttempts = 0;
  const origRun = f.run;
  const order = f.order;
  const row = f.row;
  const tables = { orders: [order], products: [{ id: 'P', name: 'Tanque', sku: 'T' }], order_items: [{ id: 'I', order_id: 'O', product_name: 'Tanque', quantity: 1, unit_price: '100.00', product_id: 'P' }], order_mediums: [{ id: 'WP', name: 'WhatsApp' }], payment_methods: [{ id: 'PM', name: 'Tarjeta', surcharge_percentage: 10 }] };
  const alerts = [];
  const db = {
    from(table) {
      let data = [...(tables[table] || [])], patch, operation = 'read', columns;
      const q = {
        select(v) { columns = v; return q; }, limit() { return q; }, order() { return q; }, range(from, to) { data = data.slice(from, to + 1); return q; },
        in(k, values) { data = data.filter(r => values.includes(r[k])); return q; },
        or() { return q; }, eq(k, v) { data = data.filter(r => r[k] === v); return q; },
        is() { return q; }, neq() { return q; },
        update(v) { patch = v; operation = 'update'; return q; },
        delete() { return q; }, insert() { return q; },
        then(resolve) {
          if (operation === 'update') {
            if (table === 'orders' && patch && patch.status === 'Entregado' && statusAttempts === 0) {
              statusAttempts++;
              return Promise.resolve({ error: { message: 'canceling statement due to statement timeout' } }).then(resolve);
            }
            if (table === 'orders' && patch && patch.status === 'Entregado') statusAttempts++;
            for (const item of data) Object.assign(item, structuredClone(patch));
            return Promise.resolve({ error: null }).then(resolve);
          }
          const projected = data.map(r => columns ? Object.fromEntries(columns.split(',').map(k => k.trim()).filter(k => k in r).map(k => [k, structuredClone(r[k])])) : structuredClone(r));
          return Promise.resolve({ data: projected, error: null }).then(resolve);
        }
      };
      return q;
    }
  };
  const route = load('src/app/api/admin/import-sheet/route.ts', {
    '@/lib/importAlerts': { isImportWarning: m => /⚠|❌|advertencia/i.test(m), reportImportAlerts: async (d, a, c, w) => { alerts.push(w); return { tickets: [], failed: 0 }; } },
    '@/lib/systemAdminAccess': { authenticateOrderSyncOperator: async () => ({ user: { id: 'ADMIN' } }) },
    'next/server': { NextResponse: { json: (body, opts) => ({ body, status: opts?.status || 200 }) } },
    '@supabase/supabase-js': { createClient: () => db },
    '@/lib/orderCategory': load('src/lib/orderCategory.ts'),
    '@/lib/googleSheets': { normalizePaymentMethodForSheet: v => v, createLogisticsCancellationReasonLookup: () => async () => null },
    '@/lib/orderSync': orderSync, '@/lib/importOrderLookup': lookup, '@/lib/importChanges': changes,
    '@/lib/deliveryAttemptSync': { centralDeliveryOutcome: () => null },
    '@/lib/wholesaleOrders': wholesale, '@/lib/importStatus': { isJazminCentralCancellation: () => false }
  });
  const res = await route.POST({ json: async () => ({ sheetName: 'Central', rows: [row], syncPaymentMethods: true, skipCAMB: true, defaultChannel: 'mayorista' }) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(statusAttempts, 2);
  assert.equal(order.status, 'Entregado');
  assert.equal(res.body.warnings.length, 0);
  assert.equal(alerts.length, 0);
});
