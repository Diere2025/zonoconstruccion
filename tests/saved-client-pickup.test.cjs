const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync('src/app/vendedores/pedidos/page.tsx', 'utf8');
const ast = ts.createSourceFile('orders.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let addressChange;
let resolveNonPickup;
let togglePickup;
let toggleViaCargo;
function visit(node) {
  if (ts.isVariableDeclaration(node)) {
    const name = node.name.getText(ast);
    if (name === 'handleAddressChange') addressChange = node.initializer.getText(ast);
    if (name === 'resolveNonPickupAddressId') resolveNonPickup = node.initializer.getText(ast);
    if (name === 'handleTogglePickup') togglePickup = node.initializer.getText(ast);
    if (name === 'handleToggleViaCargo') toggleViaCargo = node.initializer.getText(ast);
  }
  ts.forEachChild(node, visit);
}
visit(ast);

function harness(overrides = {}) {
  const state = {
    SelectedAddressId: overrides.selectedAddressId ?? 'home',
    IsViaCargo: false,
  };
  const context = {
    PICKUP_ADDRESS_ID: 'retiro_deposito_fabrica',
    PICKUP_LABEL: 'Retiro en depósito/fábrica',
    selectedClientId: overrides.selectedClientId !== undefined ? overrides.selectedClientId : 'saved-client',
    manualAddressClientIdRef: { current: '' },
    manualPickupSelectedRef: { current: false },
    lastNonPickupAddressIdRef: { current: '' },
    localities: [
      { id: 'depot', name: 'Depósito' },
      { id: 'home-city', name: 'Quilmes', zones: { delivery_times: { name: 'Flete Regular' } } }
    ],
    clientAddresses: overrides.clientAddresses !== undefined
      ? overrides.clientAddresses
      : [{ id: 'home', full_address: 'Mitre 540', locality_id: 'home-city', map_link: 'https://maps.example/home', delivery_notes: 'Timbre' }]
  };
  Object.defineProperty(context, 'selectedAddressId', { get: () => state.SelectedAddressId });
  Object.defineProperty(context, 'isPickup', { get: () => state.SelectedAddressId === context.PICKUP_ADDRESS_ID });
  for (const field of ['IsViaCargo', 'PostalCode', 'ShowPostalCode', 'SelectedAddressId', 'IsLocalityDropdownOpen', 'Direccion', 'LocalidadId', 'LocalitySearch', 'LinkMaps', 'Aclaraciones', 'Flete', 'IsFreeShipping', 'ShippingCost']) {
    context[`set${field}`] = value => { state[field] = value; };
  }
  vm.createContext(context);
  vm.runInContext(
    ts.transpileModule(
      `const handleAddressChange = ${addressChange};
const changeAddress = handleAddressChange;
const resolveNonPickupAddressId = ${resolveNonPickup};
const handleTogglePickup = ${togglePickup};
const handleToggleViaCargo = ${toggleViaCargo};`,
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
    ).outputText,
    context
  );
  return {
    state,
    context,
    change(value) { context.value = value; vm.runInContext('changeAddress(value)', context); },
    togglePickup(checked) { context.checked = checked; vm.runInContext('handleTogglePickup(checked)', context); },
    toggleViaCargo(checked) { context.checked = checked; vm.runInContext('handleToggleViaCargo(checked)', context); },
  };
}

test('A saved client can choose pickup without changing the saved address', () => {
  const form = harness();
  form.change('retiro_deposito_fabrica');
  assert.equal(form.state.SelectedAddressId, 'retiro_deposito_fabrica');
  assert.equal(form.state.LocalidadId, 'depot');
  assert.equal(form.state.Direccion, 'Retiro en depósito/fábrica');
  assert.equal(form.state.Flete, 'Retiro en depósito/fábrica');
  assert.equal(form.state.IsFreeShipping, true);
  assert.equal(form.state.ShippingCost, 0);
  assert.equal(form.context.clientAddresses[0].full_address, 'Mitre 540');
  assert.equal(form.context.manualAddressClientIdRef.current, 'saved-client');
});

test('Switching back restores the saved destination and delivery type', () => {
  const form = harness();
  form.change('retiro_deposito_fabrica');
  form.change('home');
  assert.equal(form.state.SelectedAddressId, 'home');
  assert.equal(form.state.Direccion, 'Mitre 540');
  assert.equal(form.state.LocalidadId, 'home-city');
  assert.equal(form.state.LinkMaps, 'https://maps.example/home');
  assert.equal(form.state.Flete, 'Flete Regular');
});

test('A new client can toggle pickup directly from Destino de Reparto and back', () => {
  const form = harness({ selectedClientId: '', selectedAddressId: '', clientAddresses: [] });
  form.togglePickup(true);
  assert.equal(form.state.SelectedAddressId, 'retiro_deposito_fabrica');
  assert.equal(form.state.LocalidadId, 'depot');
  assert.equal(form.state.Direccion, 'Retiro en depósito/fábrica');
  assert.equal(form.state.Flete, 'Retiro en depósito/fábrica');
  assert.equal(form.state.IsViaCargo, false);
  assert.equal(form.context.manualPickupSelectedRef.current, true);

  form.togglePickup(false);
  assert.equal(form.state.SelectedAddressId, 'nueva_direccion');
  assert.equal(form.state.Direccion, '');
  assert.equal(form.state.LocalidadId, '');
  assert.equal(form.state.Flete, '');
  assert.equal(form.context.manualPickupSelectedRef.current, false);
});

test('Toggling pickup off for a saved client restores their previous address and switching to Vía Cargo clears pickup', () => {
  const form = harness();
  form.togglePickup(true);
  assert.equal(form.state.SelectedAddressId, 'retiro_deposito_fabrica');
  form.togglePickup(false);
  assert.equal(form.state.SelectedAddressId, 'home');
  assert.equal(form.state.Direccion, 'Mitre 540');
  assert.equal(form.state.Flete, 'Flete Regular');

  form.togglePickup(true);
  form.toggleViaCargo(true);
  assert.equal(form.state.IsViaCargo, true);
  assert.equal(form.state.SelectedAddressId, 'home');
  assert.equal(form.state.Direccion, 'Mitre 540');
  assert.equal(form.context.manualPickupSelectedRef.current, false);
});

test('Pickup saves without creating an address and is recognized on edit', () => {
  assert.match(source, /else if \(isPickup\) \{[\s\S]*?finalAddressId = null;[\s\S]*?\} else if \(selectedAddressId === "nueva_direccion"/);
  assert.match(source, /const locName = isViaCargo \?[^;]+: isPickup \? 'Depósito'/);
  assert.match(source, /order\.locality === 'Depósito' && order\.freight_type === PICKUP_LABEL/);
  assert.match(source, /<option value=\{PICKUP_ADDRESS_ID\}>\{PICKUP_LABEL\}<\/option>/);
  assert.match(source, /checked=\{isPickup\} onChange=\{e => handleTogglePickup\(e\.target\.checked\)\}/);
  assert.match(source, /Retiro en depósito/);
});
