import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { zonoAccounts } from '@/lib/metaZonoBalance.mjs';

export interface MetaAdCatalogRow {
  ad_id: string;
  account_id: string;
  account_name: string;
  currency: 'USD' | 'ARS';
  campaign_id: string;
  campaign_name: string;
  adset_id: string | null;
  adset_name: string | null;
  ad_name: string;
  ad_status: string | null;
  effective_status: string | null;
  title: string | null;
  body: string | null;
  thumbnail_url: string | null;
}

type AccountMetaCfg = {
  id: string;
  name: string;
  currency: 'USD' | 'ARS';
  token: string;
  version: string;
};

function getServiceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export function getMetaCatalogAccounts(): AccountMetaCfg[] {
  const primaryAccountId = process.env.META_AD_ACCOUNT_ID || 'act_1077861488005193';
  const primaryToken = process.env.META_ACCESS_TOKEN;
  const zonoToken = process.env.META_ZONO_ACCESS_TOKEN;
  const primaryVersion = process.env.META_API_VERSION || 'v21.0';
  const zonoVersion = process.env.META_ZONO_API_VERSION || 'v24.0';

  const list: AccountMetaCfg[] = [];
  if (zonoToken) {
    for (const acc of zonoAccounts) {
      list.push({
        id: acc.id,
        name: acc.name,
        currency: 'ARS',
        token: zonoToken,
        version: zonoVersion,
      });
    }
  }
  if (primaryToken) {
    list.push({
      id: primaryAccountId,
      name: 'S731.04',
      currency: 'USD',
      token: primaryToken,
      version: primaryVersion,
    });
  }
  return list;
}

function accountNameFromId(rawAccountId: string | undefined | null): { accountId: string; accountName: string; currency: 'USD' | 'ARS' } {
  const clean = String(rawAccountId || '').trim();
  const normalized = clean.startsWith('act_') ? clean : clean ? `act_${clean}` : 'act_unknown';
  const matchedZono = zonoAccounts.find(a => a.id === normalized);
  if (matchedZono) {
    return { accountId: matchedZono.id, accountName: matchedZono.name, currency: 'ARS' };
  }
  const primaryId = process.env.META_AD_ACCOUNT_ID || 'act_1077861488005193';
  if (normalized === primaryId) {
    return { accountId: primaryId, accountName: 'S731.04', currency: 'USD' };
  }
  return { accountId: normalized, accountName: normalized, currency: 'ARS' };
}

export async function upsertMetaAdsCatalogRows(
  rows: MetaAdCatalogRow[],
  dbArg?: SupabaseClient
): Promise<number> {
  if (!rows.length) return 0;
  const db = dbArg || getServiceClient();
  if (!db) return 0;

  const nowIso = new Date().toISOString();
  const deduped = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const adId = String(r.ad_id || '').trim();
    const campaignId = String(r.campaign_id || '').trim();
    if (!adId || !campaignId) continue;
    deduped.set(adId, {
      ad_id: adId,
      account_id: r.account_id,
      account_name: r.account_name,
      currency: r.currency === 'USD' ? 'USD' : 'ARS',
      campaign_id: campaignId,
      campaign_name: r.campaign_name || campaignId,
      adset_id: r.adset_id || null,
      adset_name: r.adset_name || null,
      ad_name: r.ad_name || adId,
      ad_status: r.ad_status || null,
      effective_status: r.effective_status || null,
      title: r.title || null,
      body: r.body || null,
      thumbnail_url: r.thumbnail_url || null,
      last_seen_at: nowIso,
      updated_at: nowIso,
    });
  }

  const payload = Array.from(deduped.values());
  let saved = 0;
  for (let i = 0; i < payload.length; i += 200) {
    const chunk = payload.slice(i, i + 200);
    const { error } = await db
      .from('meta_ads_catalog')
      .upsert(chunk, { onConflict: 'ad_id' });
    if (error) {
      throw new Error(`Error guardando meta_ads_catalog: ${error.message}`);
    }
    saved += chunk.length;
  }
  return saved;
}

async function fetchAccountAds(cfg: AccountMetaCfg, maxPages = 6): Promise<MetaAdCatalogRow[]> {
  const out: MetaAdCatalogRow[] = [];
  let url: URL | null = new URL(`https://graph.facebook.com/${cfg.version}/${cfg.id}/ads`);
  url.searchParams.set(
    'fields',
    'id,name,status,effective_status,campaign_id,campaign{id,name},adset_id,adset{id,name},creative{thumbnail_url,title,body}'
  );
  url.searchParams.set('limit', '200');

  const seen = new Set<string>();
  let page = 0;
  while (url && page < maxPages) {
    if (url.origin !== 'https://graph.facebook.com' || seen.has(url.href)) break;
    seen.add(url.href);
    const headers: Record<string, string> = {};
    if (!url.searchParams.has('access_token')) {
      headers.Authorization = `Bearer ${cfg.token}`;
    }
    const res = await fetch(url, {
      cache: 'no-store',
      headers,
      signal: AbortSignal.timeout(15000),
    });
    const body = (await res.json().catch(() => null)) as {
      error?: { message?: string };
      data?: Array<{
        id?: string;
        name?: string;
        status?: string;
        effective_status?: string;
        campaign_id?: string;
        campaign?: { id?: string; name?: string };
        adset_id?: string;
        adset?: { id?: string; name?: string };
        creative?: { thumbnail_url?: string; title?: string; body?: string };
      }>;
      paging?: { next?: string };
    } | null;
    if (!res.ok || !body || body.error || !Array.isArray(body.data)) {
      throw new Error(`${cfg.name}: ${body?.error?.message || `HTTP ${res.status}`}`);
    }
    for (const ad of body.data) {
      const adId = String(ad?.id || '').trim();
      const campaignId = String(ad?.campaign?.id || ad?.campaign_id || '').trim();
      if (!adId || !campaignId) continue;
      out.push({
        ad_id: adId,
        account_id: cfg.id,
        account_name: cfg.name,
        currency: cfg.currency,
        campaign_id: campaignId,
        campaign_name: String(ad?.campaign?.name || campaignId).trim(),
        adset_id: ad?.adset?.id || ad?.adset_id || null,
        adset_name: ad?.adset?.name || null,
        ad_name: String(ad?.name || adId).trim(),
        ad_status: ad?.status || null,
        effective_status: ad?.effective_status || null,
        title: ad?.creative?.title || null,
        body: ad?.creative?.body || null,
        thumbnail_url: ad?.creative?.thumbnail_url || null,
      });
    }
    page += 1;
    url = body.paging?.next ? new URL(body.paging.next) : null;
  }
  return out;
}

export async function syncMetaAdsCatalogFromMeta(db: SupabaseClient): Promise<{
  synced: number;
  warnings: string[];
}> {
  const accounts = getMetaCatalogAccounts();
  if (!accounts.length) {
    return { synced: 0, warnings: ['No hay credenciales de Meta configuradas para sincronizar el catálogo de anuncios.'] };
  }

  const settled = await Promise.allSettled(accounts.map(acc => fetchAccountAds(acc)));
  const allRows: MetaAdCatalogRow[] = [];
  const warnings: string[] = [];

  settled.forEach((res, idx) => {
    const acc = accounts[idx];
    if (res.status === 'fulfilled') {
      allRows.push(...res.value);
    } else {
      warnings.push(res.reason instanceof Error ? res.reason.message : `No se pudo leer catálogo de ${acc.name}`);
    }
  });

  const synced = await upsertMetaAdsCatalogRows(allRows, db);
  return { synced, warnings };
}

export async function resolveUnknownAdIdsFromMeta(
  db: SupabaseClient,
  adIds: string[]
): Promise<{ resolved: MetaAdCatalogRow[]; warnings: string[] }> {
  const unique = Array.from(new Set(adIds.map(id => String(id || '').trim()).filter(Boolean)));
  if (!unique.length) return { resolved: [], warnings: [] };

  const tokens = [
    process.env.META_ZONO_ACCESS_TOKEN
      ? { token: process.env.META_ZONO_ACCESS_TOKEN, version: process.env.META_ZONO_API_VERSION || 'v24.0' }
      : null,
    process.env.META_ACCESS_TOKEN
      ? { token: process.env.META_ACCESS_TOKEN, version: process.env.META_API_VERSION || 'v21.0' }
      : null,
  ].filter(Boolean) as Array<{ token: string; version: string }>;

  if (!tokens.length) {
    return { resolved: [], warnings: [] };
  }

  const resolved: MetaAdCatalogRow[] = [];
  const warnings: string[] = [];
  const fields = 'id,name,status,effective_status,account_id,campaign_id,campaign{id,name},adset_id,adset{id,name},creative{thumbnail_url,title,body}';

  for (const adId of unique.slice(0, 25)) {
    let found = false;
    for (const { token, version } of tokens) {
      try {
        const url = new URL(`https://graph.facebook.com/${version}/${encodeURIComponent(adId)}`);
        url.searchParams.set('fields', fields);
        const res = await fetch(url, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(10000),
        });
        const ad = (await res.json().catch(() => null)) as {
          error?: unknown;
          id?: string;
          name?: string;
          status?: string;
          effective_status?: string;
          account_id?: string;
          campaign_id?: string;
          campaign?: { id?: string; name?: string };
          adset_id?: string;
          adset?: { id?: string; name?: string };
          creative?: { thumbnail_url?: string; title?: string; body?: string };
        } | null;
        if (!res.ok || !ad || ad.error || !ad.id) continue;
        const campaignId = String(ad?.campaign?.id || ad?.campaign_id || '').trim();
        if (!campaignId) continue;
        const acc = accountNameFromId(ad.account_id);
        resolved.push({
          ad_id: String(ad.id).trim(),
          account_id: acc.accountId,
          account_name: acc.accountName,
          currency: acc.currency,
          campaign_id: campaignId,
          campaign_name: String(ad?.campaign?.name || campaignId).trim(),
          adset_id: ad?.adset?.id || ad?.adset_id || null,
          adset_name: ad?.adset?.name || null,
          ad_name: String(ad?.name || ad.id).trim(),
          ad_status: ad?.status || null,
          effective_status: ad?.effective_status || null,
          title: ad?.creative?.title || null,
          body: ad?.creative?.body || null,
          thumbnail_url: ad?.creative?.thumbnail_url || null,
        });
        found = true;
        break;
      } catch {
        continue;
      }
    }
    if (!found) {
      warnings.push(`No se pudo resolver el anuncio ${adId} en Meta Graph API.`);
    }
  }

  if (resolved.length) {
    await upsertMetaAdsCatalogRows(resolved, db);
  }
  return { resolved, warnings };
}
