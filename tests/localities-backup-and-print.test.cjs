const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('#5: obsolete logistics print sheet API routes are removed', () => {
  assert.equal(
    fs.existsSync(path.join(root, 'src/app/api/logistica/comprobantes-planilla/route.ts')),
    false,
    'comprobantes-planilla route should be removed'
  );
  assert.equal(
    fs.existsSync(path.join(root, 'src/app/api/logistica/remitos-planilla/route.ts')),
    false,
    'remitos-planilla route should be removed'
  );

  const receiptsPanel = fs.readFileSync(
    path.join(root, 'src/components/logistica/LogisticsReceiptsPanel.tsx'),
    'utf8'
  );
  assert.doesNotMatch(receiptsPanel, /comprobantes-planilla/);
  assert.match(receiptsPanel, /export function PrintableReceipts/);
  assert.match(receiptsPanel, /export function buildReceiptSheets/);

  const remittancesPanel = fs.readFileSync(
    path.join(root, 'src/components/logistica/LogisticsRemittancesPanel.tsx'),
    'utf8'
  );
  assert.doesNotMatch(remittancesPanel, /remitos-planilla/);
  assert.match(remittancesPanel, /export function PrintableRemittances/);

  const ruteoPage = fs.readFileSync(
    path.join(root, 'src/app/vendedores/ruteo/page.tsx'),
    'utf8'
  );
  assert.match(ruteoPage, /activeTab === 'receipts' && <LogisticsPrintingPanel \/>/);
});

test('#1: localities sync is ERP -> Sheets backup only and supports read-only protection', () => {
  const apiSource = fs.readFileSync(
    path.join(root, 'src/app/api/admin/sync-localities/route.ts'),
    'utf8'
  );
  assert.match(apiSource, /authorizeLocalitiesAdmin/);
  assert.match(apiSource, /syncLocalitiesSnapshotToGoogleSheet/);
  assert.match(apiSource, /protectLocalitiesSheetReadOnly/);
  // Must never insert or overwrite localities in Supabase from Google Sheets
  assert.doesNotMatch(apiSource, /\.from\(['"]localities['"]\)\s*\.\s*(insert|update|upsert)\(/);
  assert.doesNotMatch(apiSource, /\.from\(['"]zones['"]\)\s*\.\s*(insert|update|upsert)\(/);

  const pageSource = fs.readFileSync(
    path.join(root, 'src/app/admin/localidades-zonas/page.tsx'),
    'utf8'
  );
  assert.match(pageSource, /pushBackupToSheet/);
  assert.match(pageSource, /Actualizar y Proteger \(Solo lectura\)/);
  assert.doesNotMatch(pageSource, /Aplicar Sincronización/);

  const gsSource = fs.readFileSync(
    path.join(root, 'src/lib/googleSheets.ts'),
    'utf8'
  );
  assert.match(gsSource, /export async function syncLocalitiesSnapshotToGoogleSheet/);
  assert.match(gsSource, /export async function protectLocalitiesSheetReadOnly/);
  assert.match(gsSource, /export async function getLocalitiesSheetMetadata/);
});
