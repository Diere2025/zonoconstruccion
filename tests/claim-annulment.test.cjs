const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadTsModule(filePath) {
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(transpiled, { exports: mod.exports, module: mod, require });
  return mod.exports;
}

const {
  canAnnulClaim,
  evaluateClaimAnnulmentPermission,
  validateAnnulmentReason,
} = loadTsModule('src/lib/postventa/claimAnnulment.ts');

const creatorId = '381df0d1-183f-4ccb-aaf2-8147c76159a9';
const otherUserId = '11111111-1111-4111-8111-111111111111';

test('creator and admin can annul en_evaluacion and aceptado ERP claims, but other users cannot', () => {
  const baseClaim = {
    source: 'erp',
    workflow_stage: 'en_evaluacion',
    created_by: creatorId,
    exchange_order_id: null,
    return_exchange_id: null,
  };

  assert.equal(canAnnulClaim(baseClaim, { userId: creatorId, isAdmin: false }), true);
  assert.equal(canAnnulClaim({ ...baseClaim, workflow_stage: 'aceptado' }, { userId: creatorId, isAdmin: false }), true);
  assert.equal(canAnnulClaim(baseClaim, { userId: otherUserId, isAdmin: true }), true);

  const otherCheck = evaluateClaimAnnulmentPermission(baseClaim, { userId: otherUserId, isAdmin: false });
  assert.equal(otherCheck.allowed, false);
  assert.equal(otherCheck.status, 403);

  const legacyNullCreator = { ...baseClaim, created_by: null };
  assert.equal(canAnnulClaim(legacyNullCreator, { userId: otherUserId, isAdmin: false }), false);
  assert.equal(canAnnulClaim(legacyNullCreator, { userId: otherUserId, isAdmin: true }), true);
});

test('cannot annul resolved, rejected, already annulled, linked CAMB, or sheet_backfill claims', () => {
  const creator = { userId: creatorId, isAdmin: true };
  const baseClaim = {
    source: 'erp',
    workflow_stage: 'en_evaluacion',
    created_by: creatorId,
    exchange_order_id: null,
    return_exchange_id: null,
  };

  for (const blocked of [
    { ...baseClaim, workflow_stage: 'resuelto' },
    { ...baseClaim, workflow_stage: 'rechazado' },
    { ...baseClaim, workflow_stage: 'anulado' },
    { ...baseClaim, exchange_order_id: '22222222-2222-4222-8222-222222222222' },
    { ...baseClaim, return_exchange_id: '33333333-3333-4333-8333-333333333333' },
    { ...baseClaim, source: 'sheet_backfill' },
  ]) {
    const res = evaluateClaimAnnulmentPermission(blocked, creator);
    assert.equal(res.allowed, false);
    assert.equal(res.status, 400);
  }
});

test('validateAnnulmentReason enforces a logical multi-word reason of at least 10 chars', () => {
  for (const invalid of ['', '   ', 'prueba', 'error', '1234567890', 'aaaaaaaaaa bb', 'duplicado123']) {
    const res = validateAnnulmentReason(invalid);
    assert.equal(res.valid, false, `Expected invalid reason: ${JSON.stringify(invalid)}`);
  }

  for (const [input, expected] of [
    ['  Reclamo   cargado de prueba  ', 'Reclamo cargado de prueba'],
    ['Era un reclamo de prueba del módulo', 'Era un reclamo de prueba del módulo'],
    ['Pedido equivocado', 'Pedido equivocado'],
  ]) {
    const res = validateAnnulmentReason(input);
    assert.equal(res.valid, true, `Expected valid reason: ${JSON.stringify(input)}`);
    assert.equal(res.reason, expected);
  }
});
