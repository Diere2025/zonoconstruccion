const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client } = require('pg');

process.loadEnvFile('.env.local');

const SHEET_ID = '1q5n2GWzQTQQKrqWLApBV1s8TurN8sk5PIBnYQmitNSE';
const SHEET_TAB = 'CálculoParaEERR';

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

function parseSheetNumber(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined || val === '') return 0;
  const s = String(val).trim().replace(/[\$\s%]/g, '');
  if (!s) return 0;
  // If both dot and comma, dot is thousands and comma is decimal (es-AR)
  let clean = s;
  if (s.includes('.') && s.includes(',')) {
    clean = s.replace(/\./g, '').replace(/,/g, '.');
  } else if (s.includes(',')) {
    clean = s.replace(/,/g, '.');
  }
  const num = parseFloat(clean);
  return Number.isFinite(num) ? num : 0;
}

function formatPct(val) {
  if (typeof val === 'number') return `${(val * 100).toFixed(2)}%`;
  return String(val || '').trim();
}

function formatCpm(val) {
  if (typeof val === 'number') return `$${val.toFixed(2)}`;
  return String(val || '').trim();
}

function formatToISO(dateStr) {
  if (!dateStr) return null;
  const trimmed = String(dateStr).trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const parts = trimmed.split('/');
  if (parts.length === 3) {
    const dd = parts[0].padStart(2, '0');
    const mm = parts[1].padStart(2, '0');
    const yyyy = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
    if (/^\d{4}$/.test(yyyy) && /^\d{2}$/.test(mm) && /^\d{2}$/.test(dd)) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  return null;
}

async function run() {
  const token = await getGoogleToken();
  const range = encodeURIComponent(`'${SHEET_TAB}'!A:S`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Sheets error ${res.status}: ${await res.text()}`);
  const payload = await res.json();
  const rows = payload.values || [];

  const recordsByKey = new Map();
  let skipped = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const dateStr = r[0] || '';
    const account = String(r[1] || '').trim();
    const campaign = String(r[2] || '').trim();
    if (!dateStr || !campaign || dateStr.includes('date_start') || dateStr === 'MetaAdsConnector') {
      skipped++;
      continue;
    }
    const isoDate = formatToISO(dateStr);
    if (!isoDate) {
      skipped++;
      continue;
    }

    const currencyRaw = String(r[15] || '').toLowerCase();
    const currency = currencyRaw.includes('peso') || currencyRaw.includes('ars') ? 'ARS' : 'USD';
    const spendRaw = parseSheetNumber(r[7]);
    const spendUsd = currency === 'ARS' ? 0 : spendRaw;
    const spendArs = parseSheetNumber(r[16]);
    const feeArs = parseSheetNumber(r[17]);

    const baseKey = `${isoDate}|${(account || 'S731.04').toUpperCase()}|${campaign.toUpperCase()}`;
    const existing = recordsByKey.get(baseKey);
    if (existing) {
      // Aggregate if duplicate row for same date+account+campaign in sheet
      existing.messages += Math.round(parseSheetNumber(r[3]));
      existing.comments += Math.round(parseSheetNumber(r[4]));
      existing.reactions += Math.round(parseSheetNumber(r[8]));
      existing.spendUsd += spendUsd;
      existing.reach += Math.round(parseSheetNumber(r[9]));
      existing.impressions += Math.round(parseSheetNumber(r[10]));
      existing.spendArs += spendArs;
      existing.feeArs += feeArs;
    } else {
      recordsByKey.set(baseKey, {
        recordKey: baseKey,
        dateAr: isoDate,
        accountName: account || 'S731.04',
        currency,
        campaignName: campaign,
        messages: Math.round(parseSheetNumber(r[3])),
        comments: Math.round(parseSheetNumber(r[4])),
        reactions: Math.round(parseSheetNumber(r[8])),
        ctr: formatPct(r[5]),
        cprUsd: Math.min(999999999, Math.round(parseSheetNumber(r[6]) * 10000) / 10000),
        spendUsd: Math.round(spendUsd * 10000) / 10000,
        reach: Math.round(parseSheetNumber(r[9])),
        impressions: Math.round(parseSheetNumber(r[10])),
        frequency: Math.min(99999, Math.round(parseSheetNumber(r[11]) * 10000) / 10000),
        cpm: formatCpm(r[12]),
        feePercent: formatPct(r[13]),
        exchangeRate: Math.min(999999999, Math.round(parseSheetNumber(r[14]) * 10000) / 10000),
        spendArs: Math.round(spendArs * 100) / 100,
        feeArs: Math.round(feeArs * 100) / 100,
      });
    }
  }

  const records = Array.from(recordsByKey.values());
  console.log(`Parsed ${records.length} unique Meta Ads daily campaign records (skipped ${skipped} header/empty rows).`);

  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
  await db.connect();
  try {
    await db.query('begin');
    const batchSize = 200;
    for (let i = 0; i < records.length; i += batchSize) {
      const batch = records.slice(i, i + batchSize);
      const values = [];
      const placeholders = batch.map((rec, idx) => {
        const base = idx * 19;
        values.push(
          rec.recordKey, rec.dateAr, rec.accountName, rec.currency, rec.campaignName,
          rec.messages, rec.comments, rec.reactions, rec.ctr, rec.cprUsd,
          rec.spendUsd, rec.reach, rec.impressions, rec.frequency, rec.cpm,
          rec.feePercent, rec.exchangeRate, rec.spendArs, rec.feeArs
        );
        return `($${base+1},$${base+2},$${base+3},$${base+4},$${base+5},$${base+6},$${base+7},$${base+8},$${base+9},$${base+10},$${base+11},$${base+12},$${base+13},$${base+14},$${base+15},$${base+16},$${base+17},$${base+18},$${base+19},'sheet_backfill',now())`;
      });

      await db.query(`
        insert into public.meta_ads_daily_campaigns (
          record_key, date_ar, account_name, currency, campaign_name,
          messages, comments, reactions, ctr, cpr_usd,
          spend_usd, reach, impressions, frequency, cpm,
          fee_percent, exchange_rate, spend_ars, fee_ars, source, synced_at
        ) values ${placeholders.join(',')}
        on conflict (record_key) do update set
          currency = excluded.currency,
          messages = excluded.messages,
          comments = excluded.comments,
          reactions = excluded.reactions,
          ctr = excluded.ctr,
          cpr_usd = excluded.cpr_usd,
          spend_usd = excluded.spend_usd,
          reach = excluded.reach,
          impressions = excluded.impressions,
          frequency = excluded.frequency,
          cpm = excluded.cpm,
          fee_percent = excluded.fee_percent,
          exchange_rate = excluded.exchange_rate,
          spend_ars = excluded.spend_ars,
          fee_ars = excluded.fee_ars,
          updated_at = now()
      `, values);
    }
    await db.query('commit');

    const summary = await db.query(`
      select count(*)::int as total_rows, min(date_ar)::text as min_date, max(date_ar)::text as max_date,
             round(sum(spend_ars + fee_ars), 2)::text as total_investment_ars
      from public.meta_ads_daily_campaigns
    `);
    console.log('META ADS DB SUMMARY:', summary.rows[0]);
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
