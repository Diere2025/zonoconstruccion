#!/usr/bin/env node
/**
 * Backfill / Sync de atribución de pedidos (ZTicket -> order_ad_attributions)
 * Uso: node scripts/sync-order-attribution.cjs [--from=2026-12-23] [--to=2027-01-02] [--force]
 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createClient } = require('@supabase/supabase-js');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}

loadEnv(path.resolve(__dirname, '..', '.env.local'));

function loadTsModule(relPath) {
  const abs = path.resolve(__dirname, '..', relPath);
  const src = fs.readFileSync(abs, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', transpiled.outputText)(require, mod, mod.exports);
  return mod.exports;
}

const attr = loadTsModule('src/lib/metaAdsAttribution.ts');

const args = Object.fromEntries(
  process.argv.slice(2).map(a => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v === undefined ? true : v];
  })
);

const dateFrom = String(args.from || '2026-12-23');
const dateTo = String(args.to || new Date().toISOString().slice(0, 10));
const force = Boolean(args.force);

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ZT_URL = String(process.env.ZTICKET_BASE_URL || 'https://zticket.zono.com.ar').replace(/\/+$/, '');
const ZT_TOKEN = process.env.ZTICKET_INTEGRATION_TOKEN;

if (!SB_URL || !SB_KEY || !ZT_TOKEN) {
  console.error('Faltan NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY o ZTICKET_INTEGRATION_TOKEN.');
  process.exit(1);
}

const db = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });

async function zt(endpoint) {
  const res = await fetch(`${ZT_URL}/integration/v1${endpoint}`, {
    headers: { Authorization: `Bearer ${ZT_TOKEN}` },
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}

async function runWithConcurrency(items, concurrency, fn) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await fn(current);
    }
  });
  await Promise.all(workers);
}

(async () => {
  console.log(`Sincronizando atribución de pedidos desde ${dateFrom} hasta ${dateTo} (force=${force})...`);

  const { data: catRows } = await db.from('meta_ads_catalog').select('*').limit(5000);
  const catalogMap = new Map((catRows || []).map(r => [r.ad_id, r]));
  console.log(`Catálogo Meta Ads actual en DB: ${catalogMap.size} anuncios`);

  const orders = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db
      .rpc('get_orders_for_attribution', {
        p_from: dateFrom,
        p_to: dateTo,
        p_delivered_only: false,
      })
      .range(offset, offset + 999);
    if (error) throw error;
    orders.push(...(data || []));
    if (!data || data.length < 1000) break;
  }

  console.log(`Pedidos válidos en rango: ${orders.length}`);
  const nowIso = new Date().toISOString();

  const nonZticket = [];
  const zticketPending = [];
  for (const o of orders) {
    const parsed = attr.parseChatTicketLink(o.whaticket_link);
    if (parsed.provider === 'zticket' && parsed.zticketId) {
      if (force || o.attribution_status === null || o.attribution_status === 'zticket_error') {
        zticketPending.push({ order: o, zticketId: parsed.zticketId });
      }
    } else if (force || o.attribution_status === null) {
      const isNonWa = ['web_organica', 'mostrador_minorista', 'mayorista'].includes(
        String(o.channel || '').trim().toLowerCase()
      );
      nonZticket.push({
        order_id: o.order_id,
        link_provider: parsed.provider,
        attribution_status: parsed.provider === 'none' && isNonWa ? 'no_ad_referral' : 'untraceable_link',
        synced_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  if (nonZticket.length) {
    for (let i = 0; i < nonZticket.length; i += 200) {
      const { error } = await db
        .from('order_ad_attributions')
        .upsert(nonZticket.slice(i, i + 200), { onConflict: 'order_id' });
      if (error) throw error;
    }
    console.log(`Clasificados ${nonZticket.length} pedidos sin ZTicket.`);
  }

  console.log(`Consultando ${zticketPending.length} tickets en ZTicket...`);
  const results = [];
  let done = 0;
  let adHits = 0;
  let noAd = 0;
  let errs = 0;

  await runWithConcurrency(zticketPending, 6, async ({ order, zticketId }) => {
    try {
      const [tRes, mRes] = await Promise.all([
        zt(`/tickets/${encodeURIComponent(zticketId)}`),
        zt(`/tickets/${encodeURIComponent(zticketId)}/messages?limit=500`),
      ]);
      if (!mRes.ok) {
        errs += 1;
        results.push({
          order_id: order.order_id,
          zticket_id: zticketId,
          link_provider: 'zticket',
          attribution_status: 'zticket_error',
          last_error: `ZTicket HTTP ${mRes.status}`,
          synced_at: nowIso,
          updated_at: nowIso,
        });
      } else {
        const messages = Array.isArray(mRes.body?.messages) ? mRes.body.messages : [];
        const ticket = tRes.ok ? tRes.body : null;
        const rawTags = [
          ...(Array.isArray(ticket?.tags) ? ticket.tags : []),
          ...(Array.isArray(ticket?.contact?.tags) ? ticket.contact.tags : []),
        ];
        const ticketTags = Array.from(new Set(rawTags.map(t => String(t?.name || t || '').trim()).filter(Boolean)));
        const selected = attr.selectLastTouchAdReferral(messages, {
          orderCreatedAt: order.created_at,
          orderDate: order.order_date,
          lastPriorOrderAt: order.last_prior_order_at,
          lastPriorOrderDate: order.last_prior_order_date,
        });
        if (selected) adHits += 1;
        else noAd += 1;
        const cat = selected?.adId ? catalogMap.get(selected.adId) : null;
        results.push({
          order_id: order.order_id,
          zticket_id: zticketId,
          zticket_numeric_id: ticket?.numericId ?? null,
          zticket_whatsapp_id: ticket?.whatsappId != null ? Number(ticket.whatsappId) : null,
          zticket_line_name: ticket?.whatsapp?.name || null,
          zticket_contact_id: ticket?.contactId != null ? String(ticket.contactId) : (ticket?.contact?.id != null ? String(ticket.contact.id) : null),
          zticket_contact_number: ticket?.contact?.number || null,
          link_provider: 'zticket',
          attribution_status: selected ? 'ad_attributed' : 'no_ad_referral',
          ad_id: selected?.adId || null,
          ad_title: selected?.adTitle || cat?.title || null,
          ad_body: selected?.adBody || cat?.body || null,
          ad_source_url: selected?.adSourceUrl || null,
          ad_clicked_at: selected?.adClickedAt || null,
          first_ad_id: selected?.firstAdId || null,
          first_ad_clicked_at: selected?.firstAdClickedAt || null,
          touchpoints_count: selected?.touchpointsCount || 0,
          campaign_id: cat?.campaign_id || null,
          campaign_name: cat?.campaign_name || null,
          adset_id: cat?.adset_id || null,
          adset_name: cat?.adset_name || null,
          ad_name: cat?.ad_name || null,
          account_id: cat?.account_id || null,
          account_name: cat?.account_name || null,
          ticket_tags: ticketTags,
          scanned_messages_count: messages.length,
          last_error: null,
          synced_at: nowIso,
          updated_at: nowIso,
        });
      }
    } catch (e) {
      errs += 1;
      results.push({
        order_id: order.order_id,
        zticket_id: zticketId,
        link_provider: 'zticket',
        attribution_status: 'zticket_error',
        last_error: String(e.message || e).slice(0, 200),
        synced_at: nowIso,
        updated_at: nowIso,
      });
    } finally {
      done += 1;
      if (done % 50 === 0 || done === zticketPending.length) {
        console.log(`  progreso: ${done}/${zticketPending.length} (adHits=${adHits}, noAd=${noAd}, errs=${errs})`);
      }
    }
  });

  for (let i = 0; i < results.length; i += 100) {
    const { error } = await db
      .from('order_ad_attributions')
      .upsert(results.slice(i, i + 100), { onConflict: 'order_id' });
    if (error) throw error;
  }

  console.log('Backfill ZTicket finalizado OK:', { totalScanned: results.length, adHits, noAd, errs });
})().catch(e => {
  console.error(e);
  process.exit(1);
});
