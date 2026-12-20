const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('Claims 3-stage workflow migration v304 exists and defines workflow_stage, decision, attachments, and telegram fields', () => {
  const sqlPath = path.join(root, 'database/db_migration_v304_claims_workflow.sql');
  assert.equal(fs.existsSync(sqlPath), true);
  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert.match(sql, /workflow_stage text not null default 'en_evaluacion'/);
  assert.match(sql, /'en_evaluacion', 'aceptado', 'rechazado', 'resuelto'/);
  assert.match(sql, /attachments jsonb/);
  assert.match(sql, /decision_type text/);
  assert.match(sql, /telegram_sent_at timestamptz/);
  assert.match(sql, /return_exchange_id uuid/);
  assert.match(sql, /exchange_order_id uuid/);
});

test('Claims API enforces 3 stages, evaluator roles (admin/administracion/logistica), Telegram photo notifications, and Sheets sync on create/decide/resolve', () => {
  const route = fs.readFileSync(path.join(root, 'src/app/api/admin/claims/route.ts'), 'utf8');
  // Role enforcement
  assert.match(route, /canEvaluate\s*=\s*isAdmin\s*\|\|\s*roleSet\.has\('administracion'\)\s*\|\|\s*roleSet\.has\('logistica'\)/);
  assert.match(route, /if \(action === 'decide'\)/);
  assert.match(route, /if \(!auth\.canEvaluate\)/);
  // Stage 3 guard: only accepted claims can be resolved
  assert.match(route, /if \(action === 'execute-resolution'\)/);
  assert.match(route, /if \(existing\.workflow_stage !== 'aceptado'\)/);
  // Sheets append & update + Central pedidos & Entregas Actual -> Vendedores on Stage 3
  assert.match(route, /appendClaimToGoogleSheet/);
  assert.match(route, /updateClaimInGoogleSheet/);
  assert.match(route, /appendValidatedClaimToOperationalSheets/);
  assert.match(route, /Resuelto - Pasado/);
  assert.match(route, /generateNextCambCode/);
  // Telegram photo group support + config
  assert.match(route, /sendMediaGroup/);
  assert.match(route, /sendPhoto/);
  assert.match(route, /claims_telegram_config/);
});

test('googleSheets.ts exports updateClaimInGoogleSheet for live status backup on decide/resolve', () => {
  const gs = fs.readFileSync(path.join(root, 'src/lib/googleSheets.ts'), 'utf8');
  assert.match(gs, /export async function updateClaimInGoogleSheet/);
  assert.match(gs, /values:batchUpdate/);
});

test('Unified Postventa page and modular 3-stage components are wired cleanly with DD/MM/YYYY formatting', () => {
  const page = fs.readFileSync(path.join(root, 'src/app/vendedores/postventa/page.tsx'), 'utf8');
  assert.match(page, /NewClaimModal/);
  assert.match(page, /ClaimDetailModal/);
  assert.match(page, /ResolveClaimModal/);
  assert.match(page, /TelegramConfigModal/);
  assert.match(page, /1\. En evaluación/);
  assert.match(page, /2\. Aceptados · Por cargar/);
  assert.match(page, /3\. Resueltos/);

  const typesFile = fs.readFileSync(path.join(root, 'src/components/postventa/types.ts'), 'utf8');
  assert.match(typesFile, /America\/Argentina\/Buenos_Aires/);
  assert.match(typesFile, /formatDateCalendar/);

  const nav = fs.readFileSync(path.join(root, 'src/lib/erpNavigation.ts'), 'utf8');
  assert.match(nav, /Reclamos y Postventa/);
  assert.match(nav, /Evaluar Reclamos Pendientes/);
  assert.match(nav, /allowedRoles:\s*\['admin',\s*'administracion',\s*'logistica'\]/);
});
