const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadTsModule(filePath) {
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(transpiled, { exports: mod.exports, module: mod });
  return mod.exports;
}

const directLink = loadTsModule('src/lib/orderDirectLink.ts');
const nextConfig = fs.readFileSync('next.config.ts', 'utf8');
const modal = fs.readFileSync('src/components/vendedores/ViewOrderModal.tsx', 'utf8');
const page = fs.readFileSync('src/app/vendedores/pedidos/page.tsx', 'utf8');

test('builds direct order slug and URL preferring legacy_code over UUID', () => {
  const withCode = { id: '550e8400-e29b-41d4-a716-446655440000', legacy_code: 'JS28386' };
  const withoutCode = { id: '550e8400-e29b-41d4-a716-446655440000', legacy_code: '' };

  assert.equal(directLink.getOrderDirectSlug(withCode), 'JS28386');
  assert.equal(directLink.buildOrderDirectPath(withCode), '/vendedores/pedidos/JS28386');
  assert.equal(
    directLink.buildOrderDirectUrl(withCode, 'https://erp.zono.com.ar/'),
    'https://erp.zono.com.ar/vendedores/pedidos/JS28386'
  );

  assert.equal(directLink.getOrderDirectSlug(withoutCode), '550e8400-e29b-41d4-a716-446655440000');
  assert.equal(
    directLink.buildOrderDirectPath(withoutCode),
    '/vendedores/pedidos/550e8400-e29b-41d4-a716-446655440000'
  );
  assert.equal(directLink.isUuidOrderParam('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(directLink.isUuidOrderParam('JS28386'), false);
});

test('resolves order action availability according to user role, ownership, status and channel', () => {
  const adminPendingRetail = directLink.resolveOrderActionAvailability({
    status: 'Pendiente',
    channel: 'minorista',
    role: 'admin',
    canModifyOrder: true,
  });
  assert.equal(adminPendingRetail.canEdit, true);
  assert.equal(adminPendingRetail.canClone, true);
  assert.equal(adminPendingRetail.showSyncSheet, true);
  assert.equal(adminPendingRetail.canSyncSheet, true);
  assert.equal(adminPendingRetail.canCancel, true);
  assert.equal(adminPendingRetail.showReactivate, false);
  assert.equal(adminPendingRetail.canDeleteTestOrder, true);

  const sellerCanceledWholesale = directLink.resolveOrderActionAvailability({
    status: 'Cancelado',
    channel: 'mayorista',
    role: 'seller',
    canModifyOrder: true,
  });
  assert.equal(sellerCanceledWholesale.canEdit, false);
  assert.equal(sellerCanceledWholesale.showSyncSheet, false);
  assert.equal(sellerCanceledWholesale.canCancel, false);
  assert.equal(sellerCanceledWholesale.showReactivate, true);
  assert.equal(sellerCanceledWholesale.canReactivate, true);
  assert.equal(sellerCanceledWholesale.canDeleteTestOrder, false);

  const otherSellerReadOnly = directLink.resolveOrderActionAvailability({
    status: 'Pendiente',
    channel: 'minorista',
    role: 'seller',
    canModifyOrder: false,
  });
  assert.equal(otherSellerReadOnly.canCopyLink, true);
  assert.equal(otherSellerReadOnly.canPrint, true);
  assert.equal(otherSellerReadOnly.canViewHistory, true);
  assert.equal(otherSellerReadOnly.canEdit, false);
  assert.equal(otherSellerReadOnly.canClone, false);
  assert.equal(otherSellerReadOnly.canCancel, false);
  assert.equal(otherSellerReadOnly.canDeleteTestOrder, false);
});

test('configures /vendedores/pedidos/:pedido redirect and wires direct-link view + actions', () => {
  assert.match(nextConfig, /source:\s*'\/vendedores\/pedidos\/:pedido'/);
  assert.match(nextConfig, /destination:\s*'\/vendedores\/pedidos\?pedido=:pedido'/);

  assert.match(modal, /Copiar link/);
  assert.match(modal, /buildOrderDirectUrl/);
  assert.match(modal, /resolveOrderActionAvailability/);
  assert.match(modal, /onViewHistory/);
  assert.match(modal, /onClone/);
  assert.match(modal, /onSyncSheet/);
  assert.match(modal, /onCancel/);
  assert.match(modal, /onReactivate/);
  assert.match(modal, /onDeleteTestOrder/);

  assert.match(page, /params\.get\("pedido"\)/);
  assert.match(page, /syncPedidoUrlParam/);
  assert.match(page, /handleCopyOrderDirectLink/);
  assert.match(page, /handleDeleteTestOrder/);
  assert.match(page, /z-\[60\]/);
});
