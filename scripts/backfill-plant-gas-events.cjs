const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client } = require('pg');

process.loadEnvFile('.env.local');

const SPREADSHEET_GAS_ID = '1k112jRkUR6SqMtjHg0rWzFF3iyHNa-VBiVSs3GoEnko';

function b64u(buf) {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getGoogleToken() {
  const creds = JSON.parse(fs.readFileSync(path.resolve('google-credentials.json'), 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const header = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64u(JSON.stringify({
    iss: creds.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  }));
  const sigInput = `${header}.${claim}`;
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(sigInput);
  const sig = b64u(sign.sign(creds.private_key));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${sigInput}.${sig}`,
    }).toString(),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`OAuth error: ${JSON.stringify(data)}`);
  return data.access_token;
}

function parseNum(v) {
  if (!v) return 0;
  let clean = String(v).trim().replace(/[^0-9.,-]/g, '');
  if (!clean) return 0;
  const hasComma = clean.includes(',');
  const hasDot = clean.includes('.');
  if (hasComma && hasDot) {
    clean = clean.replace(/\./g, '').replace(/,/g, '.');
  } else if (hasComma) {
    clean = clean.replace(/,/g, '.');
  }
  const n = parseFloat(clean);
  return Number.isFinite(n) ? n : 0;
}

function parseDateIso(str) {
  if (!str) return null;
  const clean = String(str).trim();
  const m = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (m) {
    const d = m[1].padStart(2, '0');
    const mo = m[2].padStart(2, '0');
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${mo}-${d}`;
  }
  const iso = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

async function run() {
  const token = await getGoogleToken();
  const range = encodeURIComponent("'Carga'!A:I");
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_GAS_ID}/values/${range}?valueRenderOption=FORMATTED_VALUE`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Sheets error ${res.status}: ${await res.text()}`);
  const payload = await res.json();
  const rows = payload.values || [];

  const events = [];
  let latestPrice = 1051.097625;

  for (let idx = 1; idx < rows.length; idx++) {
    const c = rows[idx];
    const eventDate = parseDateIso(c[0]);
    if (!eventDate) continue;

    const eventTime = String(c[1] || '').trim();
    const chargeLiters = parseNum(c[4]);
    const rawType = String(c[2] || '').trim();
    const eventType = rawType === 'Lectura' || (rawType !== 'Recarga' && chargeLiters <= 0) ? 'Lectura' : 'Recarga';
    const pctBefore = parseNum(c[3]);
    const pctAfter = parseNum(c[5]);
    let pricePerLiter = parseNum(c[6]);
    if (pricePerLiter > 0) latestPrice = pricePerLiter;
    else pricePerLiter = latestPrice;

    const totalCost = Math.round(chargeLiters * pricePerLiter * 100) / 100;
    const receiptNumber = String(c[7] || '').trim();
    const observations = String(c[8] || '').trim();
    const sheetRowNumber = idx + 1;
    const eventKey = `sheet-row-${sheetRowNumber}`;

    events.push({
      eventKey,
      eventDate,
      eventTime,
      eventType,
      pctBefore,
      chargeLiters,
      pctAfter,
      pricePerLiter,
      totalCost,
      receiptNumber,
      observations,
      sheetRowNumber,
    });
  }

  console.log(`Parsed ${events.length} gas events from Carga sheet.`);

  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
  await db.connect();
  try {
    await db.query('begin');
    for (const ev of events) {
      await db.query(`
        insert into public.plant_gas_events (
          event_key, event_date, event_time, event_type,
          percentage_before, charge_liters, percentage_after,
          price_per_liter, total_cost, receipt_number, observations,
          sheet_row_number, sheet_synced_at, source
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now(),'sheet_backfill')
        on conflict (event_key) do update set
          event_date = excluded.event_date,
          event_time = excluded.event_time,
          event_type = excluded.event_type,
          percentage_before = excluded.percentage_before,
          charge_liters = excluded.charge_liters,
          percentage_after = excluded.percentage_after,
          price_per_liter = excluded.price_per_liter,
          total_cost = excluded.total_cost,
          receipt_number = excluded.receipt_number,
          observations = excluded.observations,
          sheet_row_number = excluded.sheet_row_number,
          sheet_synced_at = now(),
          updated_at = now()
      `, [
        ev.eventKey, ev.eventDate, ev.eventTime, ev.eventType,
        ev.pctBefore, ev.chargeLiters, ev.pctAfter,
        ev.pricePerLiter, ev.totalCost, ev.receiptNumber, ev.observations,
        ev.sheetRowNumber,
      ]);
    }
    await db.query('commit');

    const summary = await db.query(`
      select count(*)::int as total_events,
             count(*) filter (where event_type = 'Recarga')::int as recargas,
             count(*) filter (where event_type = 'Lectura')::int as lecturas,
             min(event_date)::text as min_date,
             max(event_date)::text as max_date,
             round(sum(charge_liters), 2)::text as total_liters
      from public.plant_gas_events
    `);
    console.log('PLANT GAS DB SUMMARY:', summary.rows[0]);
  } catch (e) {
    await db.query('rollback');
    throw e;
  } finally {
    await db.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
