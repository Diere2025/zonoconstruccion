#!/usr/bin/env node
// Rewrites https://app.whaticket.com/tickets/<uuid> -> https://zticket.zono.com.ar/tickets/<uuid>
// across ERP tables for tickets whose WhatsApp line is active (shadowMode = false, mirrorOnly = false) in ZTicket.
// Usage:
//   node scripts/sync-zticket-links.cjs --dry-run
//   node scripts/sync-zticket-links.cjs --apply
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { Client } = require('pg');

process.loadEnvFile('.env.local');

const ZTICKET_BASE = String(process.env.ZTICKET_BASE_URL || 'https://zticket.zono.com.ar').replace(/\/+$/, '');
const VPS_HOST = process.env.ZTICKET_VPS_HOST || 'root@157.245.243.223';
const SSH_KEY = process.env.ZTICKET_SSH_KEY || '/home/diego/.ssh/id_ed25519_zticket';

const TABLES = [
  { table: 'orders', column: 'whaticket_link', updateSource: false },
  { table: 'route_sales', column: 'whaticket_link', updateSource: true },
  { table: 'customer_claims', column: 'whaticket_link', updateSource: false },
  { table: 'returns_exchanges', column: 'whaticket_link', updateSource: false },
  { table: 'visit_commercial_data', column: 'whaticket_link', updateSource: false },
];

function loadActiveZticketUuids(uuidsFile) {
  let raw;
  if (uuidsFile) {
    raw = fs.readFileSync(uuidsFile, 'utf8');
  } else {
    raw = execFileSync(
      'ssh',
      [
        '-o', 'BatchMode=yes',
        '-o', 'ConnectTimeout=15',
        '-i', SSH_KEY,
        VPS_HOST,
        'docker exec zono_postgres psql -U postgres -d whaticket -t -A -c "SELECT t.uuid FROM \\"Tickets\\" t JOIN \\"Whatsapps\\" w ON w.id = t.\\"whatsappId\\" WHERE w.\\"shadowMode\\" = false AND w.\\"mirrorOnly\\" = false AND t.uuid IS NOT NULL;"',
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    );
  }
  return [...new Set(raw.split(/\r?\n/).map(s => s.trim().toLowerCase()).filter(s => /^[0-9a-f-]{36}$/.test(s)))];
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const fileIdx = args.indexOf('--uuids-file');
  const uuidsFile = fileIdx >= 0 ? args[fileIdx + 1] : null;

  const uuids = loadActiveZticketUuids(uuidsFile);
  if (!uuids.length) throw new Error('No se obtuvieron UUIDs activos de ZTicket.');

  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
  await db.connect();

  const summary = { mode: apply ? 'apply' : 'dry-run', zticketBase: ZTICKET_BASE, activeTicketUuids: uuids.length, tables: {} };

  try {
    await db.query('begin');
    await db.query('create temp table active_zticket_uuids(u text primary key) on commit drop');
    for (let i = 0; i < uuids.length; i += 2000) {
      await db.query(
        'insert into active_zticket_uuids(u) select unnest($1::text[]) on conflict do nothing',
        [uuids.slice(i, i + 2000)]
      );
    }

    for (const { table, column, updateSource } of TABLES) {
      const exists = await db.query(
        'select 1 from information_schema.columns where table_schema = $1 and table_name = $2 and column_name = $3',
        ['public', table, column]
      );
      if (!exists.rowCount) continue;

      if (apply) {
        const setSource = updateSource
          ? ", source = case when source = 'whaticket' then 'zticket' else source end, updated_at = now()"
          : '';
        const res = await db.query(
          `update public.${table}
           set ${column} = $1 || '/tickets/' || lower(substring(trim(${column}) from '/tickets/([a-fA-F0-9-]{36})'))${setSource}
           where trim(${column}) ~* '^https://app[.]whaticket[.]com/tickets/[a-f0-9-]{36}/?$'
             and lower(substring(trim(${column}) from '/tickets/([a-fA-F0-9-]{36})')) in (select u from active_zticket_uuids)`,
          [ZTICKET_BASE]
        );
        summary.tables[table] = { updated: res.rowCount };
      } else {
        const res = await db.query(
          `select count(*)::int as pending
           from public.${table}
           where trim(${column}) ~* '^https://app[.]whaticket[.]com/tickets/[a-f0-9-]{36}/?$'
             and lower(substring(trim(${column}) from '/tickets/([a-fA-F0-9-]{36})')) in (select u from active_zticket_uuids)`
        );
        summary.tables[table] = { pending: res.rows[0].pending };
      }
    }

    if (apply) {
      await db.query('commit');
    } else {
      await db.query('rollback');
    }
    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    await db.query('rollback').catch(() => {});
    throw err;
  } finally {
    await db.end();
  }
}

main().catch(err => {
  console.error(err.message || err);
  process.exitCode = 1;
});
