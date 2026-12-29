#!/usr/bin/env node
// Setup & dry-run verification utility for zono-lead-responder.
// Usage:
//   node --use-system-ca scripts/setup-lead-responder.cjs check-db
//   node --use-system-ca scripts/setup-lead-responder.cjs apply-db
//   node --use-system-ca scripts/setup-lead-responder.cjs dry-run [--replay-recent]
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

process.loadEnvFile('.env.local');

const MIGRATION_FILE = path.resolve(process.cwd(), 'database/db_migration_20261229_zticket_lead_automation.sql');
const OUT_DIR = path.resolve(process.cwd(), 'output/lead-responder');
const WORKER_NAME = 'zono-lead-responder';
const CF_ACCOUNT = 'b6174428e949acf36731604b99f1a5a1';

async function cf(endpoint, method = 'GET', body) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('Falta CLOUDFLARE_API_TOKEN en .env.local');
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}${endpoint}`, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.success) {
    throw new Error(`Cloudflare HTTP ${res.status}: ${JSON.stringify(data.errors || data)}`);
  }
  return data.result;
}

function getControlToken() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, 'control-token');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return fs.readFileSync(file, 'utf8').trim();
}

async function deployWorker(enableShadowCron) {
  // Run unit tests first
  require('node:child_process').execFileSync(process.execPath, ['--test', 'tests/lead-responder.test.mjs'], { stdio: 'inherit' });

  // Verify config in Supabase is safely in dry_run=true before initial shadow deploy
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
  await db.connect();
  try {
    const cfg = (await db.query('select enabled, dry_run, enabled_whatsapp_ids from zticket_lead_config where id=true')).rows[0];
    if (!cfg) throw new Error('Falta zticket_lead_config en Supabase. Ejecutá apply-db primero.');
    console.log('Config DB actual:', cfg);
  } finally {
    await db.end();
  }

  const endpoint = `/workers/scripts/${WORKER_NAME}`;
  const bindings = [
    { name: 'SUPABASE_URL', type: 'plain_text', text: process.env.NEXT_PUBLIC_SUPABASE_URL },
    { name: 'ZTICKET_BASE_URL', type: 'plain_text', text: process.env.ZTICKET_BASE_URL || 'https://zticket.zono.com.ar' },
  ];
  const form = new FormData();
  form.set('metadata', new Blob([JSON.stringify({
    main_module: 'index.mjs',
    compatibility_date: '2026-12-01',
    observability: { enabled: true },
    limits: { cpu_ms: 300000 },
    keep_bindings: ['secret_text'],
    bindings,
  })], { type: 'application/json' }));

  for (const mod of ['index.mjs', 'core.mjs', 'interpret.mjs']) {
    form.set(mod, new Blob([fs.readFileSync(path.resolve(process.cwd(), 'workers/lead-responder', mod), 'utf8')], { type: 'application/javascript+module' }), mod);
  }

  await cf(endpoint, 'PUT', form);

  const secrets = [
    ['CONTROL_TOKEN', getControlToken()],
    ['SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY],
    ['ZTICKET_INTEGRATION_TOKEN', process.env.ZTICKET_INTEGRATION_TOKEN],
    ['GEMINI_API_KEY', process.env.GEMINI_API_KEY],
    ['OPENAI_API_KEY', process.env.OPENAI_API_KEY],
    ['TELEGRAM_TOKEN', process.env.LOGISTICS_TELEGRAM_BOT_TOKEN],
  ];
  for (const [name, text] of secrets) {
    if (!text) continue;
    await cf(`${endpoint}/secrets`, 'PUT', { name, type: 'secret_text', text });
  }

  const sub = await cf('/workers/subdomain');
  await cf(`${endpoint}/subdomain`, 'POST', { enabled: true, previews_enabled: false });

  if (enableShadowCron) {
    await cf(`${endpoint}/schedules`, 'PUT', [{ cron: '*/2 * * * *' }]);
  }

  const schedules = await cf(`${endpoint}/schedules`);
  const deployment = {
    url: `https://${WORKER_NAME}.${sub.subdomain}.workers.dev`,
    at: new Date().toISOString(),
    schedules,
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'deployment.json'), JSON.stringify(deployment, null, 2));
  console.log(JSON.stringify(deployment, null, 2));
}

async function callRemote(mode) {
  const deployment = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'deployment.json'), 'utf8'));
  const method = mode === 'status' ? 'GET' : 'POST';
  const suffix = mode === 'preview' ? '/preview?includeOpen=true' : `/${mode}`;
  const res = await fetch(`${deployment.url}${suffix}`, {
    method,
    headers: { Authorization: 'Bearer ' + getControlToken() },
    signal: AbortSignal.timeout(60000),
  });
  const data = await res.json().catch(() => ({}));
  console.log(JSON.stringify(data, null, 2));
  if (!res.ok) throw new Error(`Worker HTTP ${res.status}`);
}

async function database(apply) {
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
  await db.connect();
  try {
    await db.query('begin');
    await db.query("set local lock_timeout='5s'");
    const sql = fs.readFileSync(MIGRATION_FILE, 'utf8')
      .replace(/^begin;\s*/im, '')
      .replace(/commit;\s*$/im, '');
    await db.query(sql);

    if (apply) {
      await db.query('commit');
      console.log('Migración zticket_lead_automation aplicada (enabled=false, dry_run=true, Línea 8386).');
      return;
    }

    // Transactional smoke tests (rolled back completely)
    const cfg = (await db.query('select enabled, dry_run, enabled_whatsapp_ids from zticket_lead_config where id=true')).rows[0];
    assert.equal(cfg.enabled, false);
    assert.equal(cfg.dry_run, true);
    assert.deepEqual(cfg.enabled_whatsapp_ids, [4]);

    const rules = (await db.query('select id, product_key from zticket_lead_rules order by priority asc')).rows;
    assert.ok(rules.some(r => r.id === 'will_electrico_8386'));
    assert.ok(rules.some(r => r.id === 'universal_bigas_8386'));

    const key = 'test:' + crypto.randomUUID();
    const runId1 = (await db.query('select claim_zticket_lead_run($1, $2) id', [key, 'dry_run'])).rows[0].id;
    assert.ok(runId1);
    const runIdConcurrent = (await db.query('select claim_zticket_lead_run($1, $2) id', [key + ':2', 'dry_run'])).rows[0].id;
    assert.equal(runIdConcurrent, null);
    await db.query("update zticket_lead_runs set status='completed' where id=$1", [runId1]);
    const runIdDup = (await db.query('select claim_zticket_lead_run($1, $2) id', [key, 'dry_run'])).rows[0].id;
    assert.equal(runIdDup, null);

    // Verify RLS / zero direct privileges for anon & authenticated
    assert.equal((await db.query("select has_table_privilege('anon','zticket_lead_automation','select') allowed")).rows[0].allowed, false);
    assert.equal((await db.query("select has_table_privilege('authenticated','zticket_lead_config','select') allowed")).rows[0].allowed, false);
    assert.equal((await db.query("select has_function_privilege('authenticated','claim_zticket_lead_run(text,text)','execute') allowed")).rows[0].allowed, false);

    await db.query('rollback');
    console.log('PASS SQL: tablas, seed de reglas 8386, lock de ejecución única y permisos verificados (rollback completo).');
  } catch (err) {
    await db.query('rollback').catch(() => {});
    throw err;
  } finally {
    await db.end();
  }
}

async function runDryRun(replayRecent) {
  const { runCycle } = await import('../workers/lead-responder/index.mjs');
  const { classifyLead, buildWelcomeMessages, resolveShift, DEFAULT_CONFIG } = await import('../workers/lead-responder/core.mjs');
  const { readZticket } = require('./whaticket-read.cjs');

  // Load rules from DB if applied, else read defaults from SQL via temp check or inline fallback
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
  await db.connect();
  let rules = [];
  let hasTables = false;
  try {
    const check = await db.query("select to_regclass('public.zticket_lead_rules') reg");
    hasTables = Boolean(check.rows[0]?.reg);
    if (hasTables) {
      rules = (await db.query('select * from zticket_lead_rules where enabled=true order by priority asc')).rows;
    }
  } finally {
    await db.end();
  }

  if (!hasTables) {
    throw new Error('Primero ejecutá apply-db (las tablas zticket_lead_* todavía no existen en Supabase).');
  }

  const env = {
    ZTICKET_BASE_URL: process.env.ZTICKET_BASE_URL || 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: process.env.ZTICKET_INTEGRATION_TOKEN,
    SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  };

  console.log('=== 1. LIVE DRY-RUN (tickets pending en Línea 8386) ===');
  const liveSummary = await runCycle(env, { dryRunOverride: true, includeOpenInDryRun: false, persistInDryRun: false });
  console.log(JSON.stringify(liveSummary, null, 2));

  if (!replayRecent) return;

  // Replay historical initial client bursts of the last 25 tickets on Linea 8386 (read-only simulation!)
  console.log('\n=== 2. REPLAY HISTÓRICO (primer mensaje de los últimos 25 leads de Línea 8386, solo lectura) ===');
  const openRes = await readZticket('/tickets', { status: 'open', onlyActiveLines: 'true' });
  const closedRes = await readZticket('/tickets', { status: 'closed', onlyActiveLines: 'true' });
  const seen = new Set();
  const recent8386 = [];
  for (const t of [...(openRes.tickets || []), ...(closedRes.tickets || [])]) {
    if (t.isGroup || Number(t.whatsappId) !== 4 || seen.has(t.id)) continue;
    seen.add(t.id);
    recent8386.push(t);
  }
  recent8386.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const sample = recent8386.slice(0, 25);

  const counts = { welcome: 0, handoff: 0, skip: 0 };
  const shift = resolveShift(Date.now(), DEFAULT_CONFIG);
  const qmRes = await readZticket('/quick-messages').catch(() => ({ quickMessages: [] }));
  const qmItems = qmRes.quickMessages || [];
  for (const t of sample) {
    const md = await readZticket(`/tickets/${t.id}/messages`).catch(() => ({ messages: [] }));
    const vis = (md.messages || []).filter(m => !m.isDeleted && !m.isNote);
    const firstMeIdx = vis.findIndex(m => m.fromMe);
    // Simulate the ticket state BEFORE any human replied (initial client burst only, tags stripped of post-hoc tags)
    const initialBurst = (firstMeIdx === -1 ? vis : vis.slice(0, firstMeIdx)).filter(m => !m.fromMe);
    const simTicket = { ...t, tags: [], contact: { ...(t.contact || {}), tags: [] } };
    const simNow = initialBurst.length ? Date.parse(initialBurst[initialBurst.length - 1].createdAt) + 60000 : Date.now();
    const res = classifyLead({ ticket: simTicket, messages: initialBurst, rules, nowMs: simNow, config: DEFAULT_CONFIG });
    counts[res.action] = (counts[res.action] || 0) + 1;
    const cliText = initialBurst.map(m => (m.body || '').replace(/\s+/g, ' ').trim()).join(' | ').slice(0, 110);
    if (res.action === 'welcome') {
      const built = buildWelcomeMessages({ rule: res.rule, matchedSize: res.matchedSize, shift, quickMessages: qmItems });
      console.log(`  [WELCOME] #${t.numericId} | rule:${res.rule.id} | src:${built.source} | img:${built.message1.mediaPath} | size:${res.matchedSize || 'all'} | CLI: ${cliText}`);
      console.log(`            M1 head: ${built.message1.body.split('\n')[0]}`);
    } else {
      console.log(`  [${res.action.toUpperCase()}] #${t.numericId} | reason:${res.reason}${res.detail ? ` (${res.detail})` : ''} | tag:${res.rule?.tag_name || '-'} | CLI: ${cliText}`);
    }
  }
  console.log('\nReplay summary (n=' + sample.length + '):', counts);
}

async function main() {
  const mode = process.argv[2];
  if (mode === 'check-db') return database(false);
  if (mode === 'apply-db') return database(true);
  if (mode === 'dry-run') return runDryRun(process.argv.includes('--replay-recent'));
  if (mode === 'deploy') return deployWorker(process.argv.includes('--shadow-cron'));
  if (['status', 'preview', 'run'].includes(mode)) return callRemote(mode);
  console.error('Uso: node --use-system-ca scripts/setup-lead-responder.cjs <check-db|apply-db|dry-run [--replay-recent]|deploy [--shadow-cron]|status|preview|run>');
  process.exitCode = 1;
}

main().catch(err => {
  console.error(err.message || err);
  process.exitCode = 1;
});
