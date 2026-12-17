const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exportsValue = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/erpNavigation.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS }
}).outputText, { exports: exportsValue, require, URLSearchParams });
const { erpModules, visibleErpModules, activeErpLink } = exportsValue;
const withdrawalsPath = fs.readFileSync('src/lib/employeeWithdrawals.ts', 'utf8')
  .match(/export const EMPLOYEE_WITHDRAWALS_PATH = '([^']+)';/)[1];
const identity = (roles, restrictedSeller = false, canUseWholesale = false) => ({ roles, restrictedSeller, canUseWholesale });
const urls = modules => modules.flatMap(module => module.links.map(link => link.href));

test('each destination has one primary module; global analysis and Meta belong to direction', () => {
  const all = urls(erpModules);
  assert.equal(new Set(all).size, all.length);
  for (const href of ['/admin/dashboard', '/admin/meta-ads', '/admin/rentabilidad', '/admin/capital-estancado']) {
    assert.equal(erpModules.find(module => module.links.some(link => link.href === href)).id, 'direccion');
  }
  for (const href of all) assert.ok(fs.existsSync(`src/app${href.split('?')[0]}/page.tsx`), href);
});

test('specialized roles keep their authorized links and multi-role users receive their union', () => {
  for (const role of ['administracion', 'logistica', 'fletero', 'compras']) {
    const visible = visibleErpModules(identity([role]));
    assert.ok(!visible.some(module => module.id === 'direccion'));
    assert.ok(urls(visible).includes('/incidencias'));
    assert.ok(urls(visible).includes('/solicitudes-logistica'));
    assert.ok(!urls(visible).includes('/vendedores/pedidos?tab=form&client_type=minoristas'));
  }
  const combined = new Set(urls(visibleErpModules(identity(['administracion', 'compras']))));
  for (const href of [...urls(visibleErpModules(identity(['administracion']))), ...urls(visibleErpModules(identity(['compras'])))]) assert.ok(combined.has(href), href);
  assert.deepEqual(Array.from(urls(visibleErpModules(identity(['fletero'])))).sort(), ['/admin/cobros-mp', '/incidencias', '/solicitudes-logistica', '/vendedores/retiros-empleados'].sort());
});

test('Ruteo de Entregas is visible only to admin and logistica', () => {
  for (const roles of [['admin'], ['logistica'], ['seller', 'logistica']]) {
    assert.ok(urls(visibleErpModules(identity(roles))).includes('/vendedores/ruteo'), roles.join(','));
  }
  for (const roles of [['seller'], ['administracion'], ['compras'], ['fletero']]) {
    assert.ok(!urls(visibleErpModules(identity(roles))).includes('/vendedores/ruteo'), roles.join(','));
  }
});

test('restricted sellers with compras role receive compras links alongside commercial routes', () => {
  const mixed = urls(visibleErpModules(identity(['seller', 'compras'], true, true)));
  for (const href of [
    '/admin/compras?tab=purchase_orders',
    '/admin/compras?tab=receptions',
    '/admin/compras?tab=suppliers',
    '/admin/compras?tab=pricelists',
    '/admin/compras?tab=insumos',
    '/admin/compras?tab=purchase_calculator',
    '/admin/compras?tab=alerts',
    '/admin/stock',
    '/vendedores',
  ]) {
    assert.ok(mixed.includes(href), href);
  }
  assert.ok(!mixed.includes('/admin/dashboard'));
  assert.ok(!mixed.includes('/admin/compras?tab=relations'));
});

test('restricted sellers receive wholesale links only when individually enabled', () => {
  const restricted = urls(visibleErpModules(identity(['seller'], true)));
  assert.ok(restricted.includes('/vendedores'));
  assert.ok(!restricted.some(url => url.includes('mayorista')));
  const enabled = urls(visibleErpModules(identity(['seller'], true, true)));
  assert.ok(enabled.includes('/vendedores/presupuestos-mayorista'));
  assert.ok(!enabled.includes('/admin/dashboard-mayorista'));
  assert.ok(enabled.includes('/vendedores/cotizaciones?channel=mayorista'));
  assert.ok(!enabled.includes('/vendedores/cotizaciones?channel=minorista'));
});

test('Compras can open sheet synchronization from the menu and route guard', () => {
  const route = '/admin/importar-pedidos';
  for (const roles of [['compras'], ['admin'], ['administracion', 'compras']]) {
    assert.ok(urls(visibleErpModules(identity(roles))).includes(route));
  }
  for (const role of ['seller', 'administracion', 'logistica', 'fletero']) {
    assert.ok(!urls(visibleErpModules(identity([role]))).includes(route), role);
  }

  const layout = fs.readFileSync('src/components/ui/AdminLayout.tsx', 'utf8');
  const guard = layout.match(/const canAccessSpecializedRoute = useCallback\(\(path: string, search: string\) => \{([\s\S]*?)\}, \[hasRole, isAdminRole\]\);/)[1];
  const compiled = ts.transpileModule(`function canAccess(path: string, search: string) {${guard}}`, {}).outputText;
  const canOpen = roles => vm.runInNewContext(`${compiled}\ncanAccess('${route}', '')`, {
    isAdminRole: roles.includes('admin'), hasRole: role => roles.includes(role), Set, Array, URLSearchParams,
    EMPLOYEE_WITHDRAWALS_PATH: withdrawalsPath
  });
  for (const roles of [['compras'], ['admin'], ['administracion', 'compras']]) assert.equal(canOpen(roles), true);
  for (const role of ['administracion', 'logistica', 'fletero']) assert.equal(canOpen([role]), false, role);
});

test('restricted wholesale sellers can open saved wholesale quotes directly', () => {
  const layout = fs.readFileSync('src/components/ui/AdminLayout.tsx', 'utf8');
  const expression = layout.match(/const isWholesaleRoute =([\s\S]*?);/)[1];
  const canOpen = (pathname, query, canUseWholesale) => canUseWholesale &&
    vm.runInNewContext(expression, { pathname, query, URLSearchParams });
  assert.equal(canOpen('/vendedores/cotizaciones', '?channel=mayorista', true), true);
  assert.equal(canOpen('/vendedores/cotizaciones', '?channel=mayorista', false), false);
  for (const query of ['', '?channel=minorista', '?channel=todos', '?other=channel=mayorista']) {
    assert.equal(canOpen('/vendedores/cotizaciones', query, true), false, query);
  }
});

test('query parameters select the correct module and screen; detail and printing aliases retain context', () => {
  const cases = [
    ['/admin/compras', '', 'compras', 'Órdenes de Compra'],
    ['/admin/compras', 'tab=production', 'produccion', 'Órdenes de Producción'],
    ['/admin/compras', 'tab=claims_exchanges', 'postventa', 'Gestión de Reclamos y Cambios'],
    ['/admin/compras', 'tab=hold_orders', 'logistica', 'Pedidos en Espera'],
    ['/admin/dashboard-mayorista', 'tab=mapping', 'inventario', 'Vinculación de Productos Mayoristas'],
    ['/admin/dashboard-mayorista', 'tab=products', 'mayorista', 'Dashboard Mayorista'],
    ['/vendedores/cotizaciones', 'channel=mayorista', 'mayorista', 'Presupuestos Mayoristas'],
    ['/vendedores/clientes', 'client_type=mayoristas', 'mayorista', 'Clientes Mayoristas'],
    ['/vendedores/clientes', '', 'minorista', 'Clientes Minoristas'],
    ['/vendedores/pedidos', 'tab=list&client_type=mayoristas&status=Entregado', 'mayorista', 'Pedidos Mayoristas'],
    ['/vendedores/pedidos', '', 'minorista', 'Pedidos Minoristas'],
    ['/admin/finanzas/eerr/sistema', '', 'direccion', 'EERR Sistema'],
    ['/admin/finanzas', 'tab=accounts', 'tesoreria', 'Cuentas y saldos'],
    ['/admin/finanzas', 'tab=cc', 'tesoreria', 'CC Proveedores'],
    ['/admin/finanzas', 'tab=cc-clientes', 'tesoreria', 'CC Clientes'],
    ['/admin/rendiciones/123', '', 'tesoreria', 'Rendiciones de Recorridos'],
    ['/incidencias/123', '', 'soporte', 'Incidencias y Tickets'],
    ['/solicitudes-logistica/123', '', 'logistica', 'Solicitudes a Logística'],
    ['/vendedores/ruteo/remitos', '', 'logistica', 'Impresión Logística']
  ];
  for (const [path, query, module, screen] of cases) {
    const active = activeErpLink(erpModules, path, query);
    assert.equal(active?.module.id, module, `${path}?${query}`);
    assert.equal(active?.link.name, screen, `${path}?${query}`);
  }
});

test('unauthorized screens do not acquire a breadcrumb through another module', () => {
  assert.equal(activeErpLink(visibleErpModules(identity(['administracion'])), '/admin/finanzas/eerr/sistema', ''), undefined);
});

 test('sellers including restricted sellers can open payment checks', () => {
 for (const restricted of [true, false]) assert.ok(urls(visibleErpModules(identity(['seller'], restricted))).includes('/admin/cobros-mp'));
 });

test('Administración can open and configure unclassified movements without access to management reports', () => {
  const routes = ['/admin/finanzas/clasificar', '/admin/finanzas/clasificacion/configuracion'];
  const layout = fs.readFileSync('src/components/ui/AdminLayout.tsx', 'utf8');
  const guard = layout.match(/const canAccessSpecializedRoute = useCallback\(\(path: string, search: string\) => \{([\s\S]*?)\}, \[hasRole, isAdminRole\]\);/)[1];
  const compiled = ts.transpileModule(`function canAccess(path: string, search: string) {${guard}}`, {}).outputText;
  const canOpen = (roles, destination) => vm.runInNewContext(`${compiled}\ncanAccess('${destination}', '')`, {
    isAdminRole: roles.includes('admin'), hasRole: role => roles.includes(role), Set, Array, URLSearchParams,
    EMPLOYEE_WITHDRAWALS_PATH: withdrawalsPath
  });
  for (const route of routes) {
    assert.ok(urls(visibleErpModules(identity(['administracion']))).includes(route));
    assert.equal(canOpen(['administracion'], route), true);
    assert.equal(canOpen(['admin'], route), true);
    for (const role of ['compras', 'logistica', 'fletero']) assert.equal(canOpen([role], route), false, role);
  }
  for (const route of ['/admin/finanzas/eerr/sistema', '/admin/finanzas/planificacion', '/admin/finanzas/desconocida']) {
    assert.equal(canOpen(['administracion'], route), false, route);
  }
});

test('Administración can view purchase orders without accessing other Compras tabs', () => {
  const adminLinks = urls(visibleErpModules(identity(['administracion'])));
  assert.ok(adminLinks.includes('/admin/compras?tab=purchase_orders'));
  assert.ok(!adminLinks.includes('/admin/compras?tab=purchase_calculator'));
  assert.ok(!adminLinks.includes('/admin/compras?tab=alerts'));
  assert.ok(!adminLinks.includes('/admin/compras?tab=suppliers'));

  const layout = fs.readFileSync('src/components/ui/AdminLayout.tsx', 'utf8');
  const guard = layout.match(/const canAccessSpecializedRoute = useCallback\(\(path: string, search: string\) => \{([\s\S]*?)\}, \[hasRole, isAdminRole\]\);/)[1];
  const compiled = ts.transpileModule(`function canAccess(path: string, search: string) {${guard}}`, {}).outputText;
  const canOpen = (roles, search) => vm.runInNewContext(`${compiled}\ncanAccess('/admin/compras', ${JSON.stringify(search)})`, {
    isAdminRole: roles.includes('admin'), hasRole: role => roles.includes(role), Set, Array, URLSearchParams,
    EMPLOYEE_WITHDRAWALS_PATH: withdrawalsPath
  });

  assert.equal(canOpen(['administracion'], ''), true);
  assert.equal(canOpen(['administracion'], '?tab=purchase_orders'), true);
  for (const tab of ['purchase_calculator', 'alerts', 'suppliers', 'receptions', 'purchases_history']) {
    assert.equal(canOpen(['administracion'], `?tab=${tab}`), false, tab);
  }
  assert.equal(canOpen(['compras'], '?tab=purchase_calculator'), true);
  assert.equal(canOpen(['administracion', 'compras'], '?tab=alerts'), true);
  for (const role of ['logistica', 'fletero']) {
    assert.equal(canOpen([role], '?tab=purchase_orders'), false, role);
  }
});
