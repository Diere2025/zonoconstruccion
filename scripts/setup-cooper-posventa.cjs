const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const fs = require('node:fs');
const { Client } = require('pg');
process.loadEnvFile('.env.local');

const directory = 'output/cooper-posventa';
const credentialPath = directory + '/worker-control-token';

async function main() {
  const mode = process.argv[2];
  if (!['check-db', 'apply-db', 'preview', 'status'].includes(mode)) throw Error('Modo inválido');
  if (mode === 'status' || mode === 'preview') {
    const origin = new URL(process.argv[3]);
    assert.match(origin.hostname, /^zono-cooper-posventa\.[a-z0-9-]+\.workers\.dev$/);
    assert.equal(origin.protocol, 'https:');
    const url = new URL('/' + mode, origin);
    if (mode === 'preview' && process.argv[4]) url.searchParams.set('day', process.argv[4]);
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + fs.readFileSync(credentialPath, 'utf8') },
      signal: AbortSignal.timeout(60000),
    });
    const result = await response.json();
    console.log(JSON.stringify(result, null, 2));
    assert.ok(response.ok);
    return;
  }

  const apply = mode === 'apply-db';
  fs.mkdirSync(directory, { recursive: true });
  if (apply && !fs.existsSync(credentialPath)) {
    fs.writeFileSync(credentialPath, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  }
  const token = apply ? fs.readFileSync(credentialPath, 'utf8') : randomBytes(32).toString('hex');
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000, statement_timeout: 20000 });
  await db.connect();
  try {
    await db.query('begin');
    await db.query(fs.readFileSync('database/db_migration_20261112_cooper_posventa.sql', 'utf8'));
    await db.query(`insert into cooper_posventa_auth (singleton, token_hash) values (true, $1)
      on conflict (singleton) do update set token_hash = excluded.token_hash`,
    [createHash('sha256').update(token).digest('hex')]);
    if (apply) {
      await db.query('commit');
      console.log('Registro de posventa instalado');
      return;
    }
    await db.query('set local role anon');
    const rpc = async (action, from, to, order, state) =>
      (await db.query('select cooper_posventa($1,$2,$3,$4,$5,$6) result', [token, action, from, to, order, state])).rows[0].result;
    const day = '2026-11-10';
    const orders = await rpc('list', day, day);
    assert.ok(orders.some(order => order.code === 'DB0068' && !order.link));
    assert.ok(orders.some(order => order.code === 'JS26781' && order.link));
    const order = orders.find(row => !row.state);
    if (order) {
      assert.equal(await rpc('claim', order.day, null, order.id), true);
      assert.equal(await rpc('claim', order.day, null, order.id), false);
      assert.equal(await rpc('finish', order.day, null, order.id, 'sent'), true);
    }
    console.log(JSON.stringify({ candidates: orders.map(({ code, medium, link }) => ({ code, medium, whaticket: Boolean(link) })) }));
    await db.query('rollback');
  } finally {
    await db.end();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
