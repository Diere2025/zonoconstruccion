const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('#7: legacy bank sheet import API, modal, and toolbar button are removed', () => {
  assert.equal(fs.existsSync(path.join(root, 'src/app/api/admin/bank-sheet-import/route.ts')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/components/finanzas/BankSheetImportModal.tsx')), false);

  const finanzasPage = fs.readFileSync(path.join(root, 'src/app/admin/finanzas/page.tsx'), 'utf8');
  assert.doesNotMatch(finanzasPage, /BankSheetImportModal/);
  assert.doesNotMatch(finanzasPage, /handleSyncFromSheets/);

  const toolbar = fs.readFileSync(path.join(root, 'src/components/finanzas/FinanceToolbar.tsx'), 'utf8');
  assert.doesNotMatch(toolbar, /Importar desde Sheets/);
});

test('#8: meta-ads-sheet reads historical campaigns from Postgres with zero Google Sheets calls', () => {
  const route = fs.readFileSync(path.join(root, 'src/app/api/admin/meta-ads-sheet/route.ts'), 'utf8');
  assert.doesNotMatch(route, /fetchSpreadsheetCsv/);
  assert.doesNotMatch(route, /docs\.google\.com\/spreadsheets/);
  assert.match(route, /from\(['"]meta_ads_daily_campaigns['"]\)/);
  assert.match(route, /\.upsert\(toPersist/);
  assert.equal(fs.existsSync(path.join(root, 'database/db_migration_v301_meta_ads_daily_history.sql')), true);
});

test('#9: gas-consumo-data reads plant_gas_events from Postgres and writes back to Sheets Carga on POST/PATCH', () => {
  const route = fs.readFileSync(path.join(root, 'src/app/api/admin/gas-consumo-data/route.ts'), 'utf8');
  assert.match(route, /from\(['"]plant_gas_events['"]\)/);
  assert.match(route, /appendGasEventToGoogleSheet/);
  assert.match(route, /export async function POST/);
  assert.match(route, /export async function PATCH/);
  assert.doesNotMatch(route, /fetchSpreadsheetValues\(SPREADSHEET_GAS_ID,\s*["']'Carga'!A:I["']\)/);

  const page = fs.readFileSync(path.join(root, 'src/app/admin/gas-consumo/page.tsx'), 'utf8');
  assert.match(page, /Registrar Gas \(ERP\)/);
  assert.match(page, /Fecha \(DD\/MM\/YYYY\)/);
  assert.match(page, /handleSaveGasEvent/);
  assert.equal(fs.existsSync(path.join(root, 'database/db_migration_v302_plant_gas_events.sql')), true);
});

test('#3: catalog products & future scheduled prices write back to Sheets and sync-products no longer pulls scheduled prices from Sheets', () => {
  const backupApi = fs.readFileSync(path.join(root, 'src/app/api/admin/catalog-sheet-backup/route.ts'), 'utf8');
  assert.match(backupApi, /upsertProductInBdProductosSheet/);

  const modal = fs.readFileSync(path.join(root, 'src/components/ui/ProductFormModal.tsx'), 'utf8');
  assert.match(modal, /\/api\/admin\/catalog-sheet-backup/);

  const scheduledRoute = fs.readFileSync(path.join(root, 'src/app/api/admin/scheduled-prices/route.ts'), 'utf8');
  assert.match(scheduledRoute, /appendScheduledPriceToGoogleSheet/);

  const syncProducts = fs.readFileSync(path.join(root, 'src/app/api/admin/sync-products/route.ts'), 'utf8');
  assert.match(syncProducts, /applyScheduledPriceUpdates/);
  assert.doesNotMatch(syncProducts, /syncScheduledPricesFromSheet/);
});

test('#4: lista-mayorista-data reads costs and lists 100% from Postgres and save-lista-mayorista writes backup to Sheets', () => {
  const dataRoute = fs.readFileSync(path.join(root, 'src/app/api/admin/lista-mayorista-data/route.ts'), 'utf8');
  assert.doesNotMatch(dataRoute, /fetchSpreadsheetCsv/);
  assert.doesNotMatch(dataRoute, /SPREADSHEET_COSTS_ID/);
  assert.match(dataRoute, /from\(['"]products['"]\)/);

  const saveRoute = fs.readFileSync(path.join(root, 'src/app/api/admin/save-lista-mayorista/route.ts'), 'utf8');
  assert.match(saveRoute, /backupWholesaleListToGoogleSheet/);
});

test('#6: saveTariff in planningServer writes back to TarifaVehicular and allows Logística (canWrite)', () => {
  const planning = fs.readFileSync(path.join(root, 'src/lib/logisticsDispatch/planningServer.ts'), 'utf8');
  assert.match(planning, /appendCarrierTariffToGoogleSheet/);

  const route = fs.readFileSync(path.join(root, 'src/app/api/admin/logistica-planificacion/route.ts'), 'utf8');
  assert.match(route, /if\(body\.action==='save-tariff'\)return NextResponse\.json\(await saveTariff\(db,actor,body\)\);/);
  assert.match(route, /if\(body\.action==='import-tariffs'\)\{if\(!admin\)/);

  const page = fs.readFileSync(path.join(root, 'src/app/admin/logistica-planificacion/page.tsx'), 'utf8');
  assert.match(page, /\{data\.canWrite&&<section[^>]*>.*Cuadro tarifario en el ERP.*Nueva tarifa<\/button>/);
  assert.match(page, /\{data\.canWrite&&<button disabled=\{t\.isSuperseded\}[^>]*>.*Editar tarifa/);

  const local = fs.readFileSync(path.join(root, 'src/lib/logisticsDispatch/planningLocal.ts'), 'utf8');
  assert.match(local, /if \(body\.action === 'save-tariff'\) \{\r?\n\s*if \(!seed\.canWrite\)/);
});

test('#10: customer claims migrated to Postgres with ERP API write-back and import-sheet reads DB instead of Sheets', () => {
  assert.equal(fs.existsSync(path.join(root, 'database/db_migration_v303_customer_claims.sql')), true);
  const importSheet = fs.readFileSync(path.join(root, 'src/app/api/admin/import-sheet/route.ts'), 'utf8');
  assert.doesNotMatch(importSheet, /1PzbotWVO-iLqV0rPvH2ZlXKkMGYPTIkmBd1owU45OCo/);
  assert.match(importSheet, /from\(['"]customer_claims['"]\)/);

  const claimsRoute = fs.readFileSync(path.join(root, 'src/app/api/admin/claims/route.ts'), 'utf8');
  assert.match(claimsRoute, /appendClaimToGoogleSheet/);
  assert.match(claimsRoute, /export async function GET/);
  assert.match(claimsRoute, /export async function POST/);
  assert.match(claimsRoute, /export async function PATCH/);
});
