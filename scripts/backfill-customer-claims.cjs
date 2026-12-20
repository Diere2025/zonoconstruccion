const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client } = require('pg');

process.loadEnvFile('.env.local');

const SHEET_ID = '1PzbotWVO-iLqV0rPvH2ZlXKkMGYPTIkmBd1owU45OCo';
const SHEET_TAB = 'Pendientes';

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

function parseDateIso(str) {
  if (!str) return null;
  const clean = String(str).trim();
  const iso = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (!m) return null;
  const d = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const y = parseInt(m[3].length === 2 ? `20${m[3]}` : m[3], 10);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

async function run() {
  const token = await getGoogleToken();
  const range = encodeURIComponent(`'${SHEET_TAB}'!A:Z`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${range}?valueRenderOption=FORMATTED_VALUE`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Sheets error ${res.status}: ${await res.text()}`);
  const payload = await res.json();
  const rows = payload.values || [];

  const byCode = new Map();
  for (let i = 2; i < rows.length; i++) {
    const r = rows[i];
    const claimCode = String(r[0] || '').trim().toUpperCase();
    if (!claimCode || claimCode.includes('RECLAMO') || claimCode.includes('CÓDIGO')) continue;
    byCode.set(claimCode, {
      claimCode,
      groupMessage: String(r[1] || '').trim(),
      claimDate: parseDateIso(r[2]),
      orderCode: String(r[3] || '').trim().toUpperCase(),
      deliveryDate: parseDateIso(r[4]),
      orderDate: parseDateIso(r[5]),
      deadlineDate: parseDateIso(r[6]),
      customerName: String(r[7] || '').trim(),
      phone: String(r[8] || '').trim(),
      phone2: String(r[9] || '').trim(),
      email: String(r[10] || '').trim(),
      detail: String(r[12] || '').trim(),
      saleOrigin: String(r[13] || '').trim(),
      sellerName: String(r[14] || '').trim(),
      status: String(r[18] || '').trim() || 'Pendiente',
      locality: String(r[19] || '').trim(),
      address: String(r[20] || '').trim(),
      mapsLink: String(r[21] || '').trim(),
      productType: String(r[22] || '').trim(),
      paymentMethod: String(r[23] || '').trim(),
      dniCuit: String(r[24] || '').trim(),
      paymentStatus: String(r[25] || '').trim(),
      sheetRowNumber: i + 1,
    });
  }

  const records = Array.from(byCode.values());
  console.log(`Parsed ${records.length} unique customer claims from Pendientes sheet.`);

  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
  await db.connect();
  try {
    await db.query('begin');
    const batchSize = 150;
    for (let i = 0; i < records.length; i += batchSize) {
      const batch = records.slice(i, i + batchSize);
      const values = [];
      const placeholders = batch.map((rec, idx) => {
        const b = idx * 23;
        values.push(
          rec.claimCode, rec.orderCode, rec.claimDate, rec.deliveryDate, rec.orderDate, rec.deadlineDate,
          rec.customerName, rec.phone, rec.phone2, rec.email, rec.detail, rec.groupMessage,
          rec.saleOrigin, rec.sellerName, rec.status, rec.locality, rec.address, rec.mapsLink,
          rec.productType, rec.paymentMethod, rec.dniCuit, rec.paymentStatus, rec.sheetRowNumber
        );
        return `($${b+1},$${b+2},$${b+3},$${b+4},$${b+5},$${b+6},$${b+7},$${b+8},$${b+9},$${b+10},$${b+11},$${b+12},$${b+13},$${b+14},$${b+15},$${b+16},$${b+17},$${b+18},$${b+19},$${b+20},$${b+21},$${b+22},$${b+23},now(),'sheet_backfill')`;
      });

      await db.query(`
        insert into public.customer_claims (
          claim_code, order_code, claim_date, delivery_date, order_date, deadline_date,
          customer_name, phone, phone2, email, detail, group_message,
          sale_origin, seller_name, status, locality, address, maps_link,
          product_type, payment_method, dni_cuit, payment_status, sheet_row_number,
          sheet_synced_at, source
        ) values ${placeholders.join(',')}
        on conflict (claim_code) do update set
          order_code = excluded.order_code,
          claim_date = excluded.claim_date,
          delivery_date = excluded.delivery_date,
          order_date = excluded.order_date,
          deadline_date = excluded.deadline_date,
          customer_name = excluded.customer_name,
          phone = excluded.phone,
          phone2 = excluded.phone2,
          email = excluded.email,
          detail = excluded.detail,
          group_message = excluded.group_message,
          sale_origin = excluded.sale_origin,
          seller_name = excluded.seller_name,
          status = excluded.status,
          locality = excluded.locality,
          address = excluded.address,
          maps_link = excluded.maps_link,
          product_type = excluded.product_type,
          payment_method = excluded.payment_method,
          dni_cuit = excluded.dni_cuit,
          payment_status = excluded.payment_status,
          sheet_row_number = excluded.sheet_row_number,
          sheet_synced_at = now(),
          updated_at = now()
      `, values);
    }
    await db.query('commit');

    const summary = await db.query(`
      select count(*)::int as total_claims,
             min(claim_date)::text as min_date,
             max(claim_date)::text as max_date
      from public.customer_claims
    `);
    console.log('CUSTOMER CLAIMS DB SUMMARY:', summary.rows[0]);
  } catch (e) {
    await db.query('rollback');
    throw e;
  } finally {
    await db.end();
  }
}

run().catch((err) => { console.error(err); process.exit(1); });
