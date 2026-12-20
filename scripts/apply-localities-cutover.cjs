const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client } = require('pg');

process.loadEnvFile('.env.local');

const SID = '1iNciz2d6Do7m7weYP5o9gYLIu_F-15vYL933FrAX2cs';
const SHEET_TITLE = 'Localidades';
const LOCK_DESC = 'Solo lectura: administrado desde el ERP (Zonas y Localidades)';
const INTERIOR_ID = '7de095fa-95c9-43a2-9f34-85a2fa0bb3ea';

function b64u(buf) {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function norm(s) {
  return (s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

async function getToken() {
  const creds = JSON.parse(fs.readFileSync(path.resolve('google-credentials.json'), 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const c = b64u(JSON.stringify({
    iss: creds.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  }));
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(`${h}.${c}`);
  const sig = b64u(sign.sign(creds.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${h}.${c}.${sig}`,
    }).toString(),
  });
  const d = await r.json();
  if (!d.access_token) throw new Error(`OAuth failed: ${JSON.stringify(d)}`);
  return { token: d.access_token, email: creds.client_email };
}

async function run() {
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
  await db.connect();
  try {
    await db.query('begin');
    // 1. Desactivar Malvinas Argentinas (ambigua) y La Capilla duplicada en La Plata
    const deact = await db.query(
      `update public.localities set is_active = false where id in ($1, $2) returning id, name`,
      ['516712c8-03f3-4281-92f0-583fa4a4bef1', 'b6029d51-d801-4d4d-8c48-d4d1b53ba1d4']
    );
    // 2. Asignar Interior a Pavon y Capilla del Señor
    const assigned = await db.query(
      `update public.localities set zone_id = $1 where id in ($2, $3) returning id, name`,
      [INTERIOR_ID, 'f1feac30-6a10-4fdf-945f-ddc5e7e3e7cf', '4b65e46f-f042-434b-95fa-358b9fb01cec']
    );
    await db.query('commit');
    console.log('DEACTIVATED:', deact.rows);
    console.log('ASSIGNED TO INTERIOR:', assigned.rows);

    const { rows } = await db.query(`
      select l.name, z.name as zone_name, coalesce(z.delivery_schedule, '') as schedule
      from public.localities l
      join public.zones z on z.id = l.zone_id
      where l.is_active = true
      order by z.name asc, l.name asc
    `);
    console.log('ACTIVE ERP LOCALITIES:', rows.length);

    const { token, email } = await getToken();
    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SID}?fields=sheets(properties(sheetId,title,gridProperties(rowCount)),protectedRanges)`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const meta = await metaRes.json();
    const sheet = meta.sheets.find((s) => s.properties.title === SHEET_TITLE);
    const sheetId = sheet.properties.sheetId;
    const rowCount = sheet.properties.gridProperties.rowCount;

    const valRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SID}/values/${encodeURIComponent("'Localidades'!A1:D")}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const existing = (await valRes.json()).values || [];
    const hqMap = new Map();
    for (let i = 1; i < existing.length; i++) {
      const k = norm(existing[i]?.[0]);
      const hq = (existing[i]?.[3] || '').trim();
      if (k && hq) hqMap.set(k, hq);
    }

    const header = [existing[0]?.[0] || 'Localidad', existing[0]?.[1] || 'Zona', existing[0]?.[2] || '', existing[0]?.[3] || 'Sede'];
    const values = [header, ...rows.map((r) => [r.name.trim(), r.zone_name.trim(), r.schedule.trim(), hqMap.get(norm(r.name)) || 'BA'])];

    if (rowCount < values.length) {
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SID}:batchUpdate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: [{ appendDimension: { sheetId, dimension: 'ROWS', length: values.length - rowCount + 20 } }] }),
      });
    }

    const upd = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SID}/values:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: [{ range: `'Localidades'!A1:D${values.length}`, values }] }),
    });
    if (!upd.ok) throw new Error(`Update failed: ${await upd.text()}`);

    const maxClear = Math.max(rowCount, existing.length);
    if (maxClear > values.length) {
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SID}/values/${encodeURIComponent(`'Localidades'!A${values.length + 1}:D${maxClear}`)}:clear`,
        { method: 'POST', headers: { Authorization: `Bearer ${token}` } }
      );
    }
    console.log('SHEET SNAPSHOT WRITTEN:', rows.length, 'rows');

    const alreadyLocked = (sheet.protectedRanges || []).some(
      (pr) => !pr.warningOnly && (pr.description === LOCK_DESC || (!pr.range?.startRowIndex && !pr.range?.endRowIndex))
    );
    if (!alreadyLocked) {
      const prot = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SID}:batchUpdate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: [{
            addProtectedRange: {
              protectedRange: {
                range: { sheetId },
                description: LOCK_DESC,
                warningOnly: false,
                editors: { users: [email], domainUsersCanEdit: false },
              },
            },
          }],
        }),
      });
      if (!prot.ok) throw new Error(`Protect failed: ${await prot.text()}`);
      console.log('SHEET PROTECTED READ-ONLY! Allowed service account:', email);
    } else {
      console.log('SHEET ALREADY PROTECTED');
    }
  } finally {
    await db.end();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
