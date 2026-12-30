export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { zonoAccounts } from '@/lib/metaZonoBalance.mjs';

const ZONO_ARS_FEE_RATE = 0.05;

function argentinaTodayISO(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function isoToArDate(isoDate: string): string {
  const parts = isoDate.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoDate;
}

interface MetaGraphInsightRow {
  date_start?: string;
  campaign_id?: string;
  campaign_name?: string;
  spend?: string | number;
  actions?: Array<{ action_type?: string; value?: string | number }>;
  impressions?: string | number;
  reach?: string | number;
  frequency?: string | number;
  ctr?: string | number;
  cpm?: string | number;
}

async function fetchZonoDailyCampaignInsights(
  account: { id: string; name: string },
  dateFrom: string,
  dateTo: string,
  token: string,
  version: string
): Promise<MetaGraphInsightRow[]> {
  const rows: MetaGraphInsightRow[] = [];
  let url: URL | null = new URL(`https://graph.facebook.com/${version}/${account.id}/insights`);
  url.searchParams.set('fields', 'date_start,campaign_id,campaign_name,spend,actions,impressions,reach,frequency,ctr,cpm');
  url.searchParams.set('level', 'campaign');
  url.searchParams.set('time_increment', '1');
  url.searchParams.set('time_range', JSON.stringify({ since: dateFrom, until: dateTo }));
  url.searchParams.set('limit', '500');

  const seen = new Set<string>();
  let pages = 0;
  while (url && pages < 20) {
    if (url.origin !== 'https://graph.facebook.com' || seen.has(url.href)) break;
    seen.add(url.href);
    const headers: Record<string, string> = {};
    if (!url.searchParams.has('access_token')) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(url, {
      cache: 'no-store',
      headers,
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => null) as { error?: { message?: string }; data?: MetaGraphInsightRow[]; paging?: { next?: string } } | null;
    if (!res.ok || !body || body.error || !Array.isArray(body.data)) {
      throw new Error(`Meta API (${account.name}): ${body?.error?.message || `HTTP ${res.status}`}`);
    }
    rows.push(...body.data);
    pages += 1;
    url = body.paging?.next ? new URL(body.paging.next) : null;
  }
  return rows;
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

interface DbMetaCampaignRow {
  record_key: string;
  date_ar: string;
  account_name: string;
  currency: 'USD' | 'ARS';
  campaign_id?: string | null;
  campaign_name: string;
  messages: number;
  comments: number;
  reactions: number;
  ctr: string;
  cpr_usd: number | string;
  spend_usd: number | string;
  reach: number;
  impressions: number;
  frequency: number | string;
  cpm: string;
  fee_percent: string;
  exchange_rate: number | string;
  spend_ars: number | string;
  fee_ars: number | string;
  source: string;
}

async function fetchDbHistory(dateFrom: string, dateTo: string): Promise<DbMetaCampaignRow[]> {
  const rows: DbMetaCampaignRow[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabaseAdmin
      .from('meta_ads_daily_campaigns')
      .select('record_key,date_ar,account_name,currency,campaign_id,campaign_name,messages,comments,reactions,ctr,cpr_usd,spend_usd,reach,impressions,frequency,cpm,fee_percent,exchange_rate,spend_ars,fee_ars,source')
      .gte('date_ar', dateFrom)
      .lte('date_ar', dateTo)
      .order('date_ar', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw error;
    const chunk = (data || []) as DbMetaCampaignRow[];
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return rows;
}

function categorizeCampaign(campaign: string): string {
  const lower = campaign.toLowerCase();
  if (lower.includes('termo') || lower.includes('cooper') || lower.includes('universal')) return 'Termotanques';
  if (lower.includes('tanque') || lower.includes('aquafort') || lower.includes('rotoplas') || lower.includes('tricapa')) return 'Tanques';
  if (lower.includes('biofort') || lower.includes('biodigestor') || lower.includes('bio auto') || lower.includes('bios')) return 'Biodigestores';
  if (lower.includes('meps') || lower.includes('equilibrio')) return 'MEPS';
  if (lower.includes('ingletadora') || lower.includes('daewoo') || lower.includes('herramienta') || lower.includes('escalera') || lower.includes('omaha') || lower.includes('gl16') || lower.includes('cargador') || lower.includes('cat')) return 'Herramientas';
  if (lower.includes('calefactor') || lower.includes('sirena') || lower.includes('flowater') || lower.includes('sillón') || lower.includes('sillon') || lower.includes('colombraro')) return 'Hogar';
  if (lower.includes('latex') || lower.includes('látex')) return 'Pinturas';
  return 'Otros';
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const tab = searchParams.get('tab') || 'live';

    const todayStr = argentinaTodayISO();
    const defaultFromDate = new Date();
    defaultFromDate.setDate(defaultFromDate.getDate() - 30);
    const dateFrom = searchParams.get('dateFrom') || argentinaTodayISO(defaultFromDate);
    const dateTo = searchParams.get('dateTo') || todayStr;

    if (tab === 'live') {
      // Fallback desde Postgres (sin lectura de Google Sheets)
      const todayRows = await fetchDbHistory(todayStr, todayStr);
      const liveCampaigns = todayRows.map((r, index) => {
        const spendArs = Number(r.spend_ars) || 0;
        const spendUsd = Number(r.spend_usd) || 0;
        const messages = Number(r.messages) || 0;
        const lineMatch = r.campaign_name.match(/\[([\d|]+)\]/);
        return {
          id: `db-live-${index}`,
          status: 'ACTIVE',
          account: r.account_name,
          campaign: r.campaign_name,
          category: categorizeCampaign(r.campaign_name),
          phoneLine: lineMatch ? lineMatch[1].replaceAll('|', ' / ') : '',
          messages,
          comments: Number(r.comments) || 0,
          reactions: Number(r.reactions) || 0,
          ctr: r.ctr || '',
          cprUsd: Number(r.cpr_usd) || 0,
          spendUsd,
          reach: Number(r.reach) || 0,
          impressions: Number(r.impressions) || 0,
          frequency: Number(r.frequency) || 0,
          cpm: r.cpm || '',
          budgetUsd: 0,
          spendArs,
          budgetArs: 0,
          cprArs: messages > 0 ? Math.round(spendArs / messages) : 0,
          pacingPercent: 0,
        };
      });

      const totalMessages = liveCampaigns.reduce((s, c) => s + c.messages, 0);
      const totalSpendUsd = liveCampaigns.reduce((s, c) => s + c.spendUsd, 0);
      const totalSpendArs = liveCampaigns.reduce((s, c) => s + c.spendArs, 0);

      return NextResponse.json({
        tab: 'live',
        source: 'database',
        updatedAt: new Date().toISOString(),
        summary: {
          totalMessages,
          totalSpendUsd,
          totalSpendArs,
          totalBudgetArs: 0,
          avgCprArs: totalMessages > 0 ? totalSpendArs / totalMessages : 0,
          pacingPercent: 0,
          activeCampaignsCount: liveCampaigns.length,
          pausedCampaignsCount: 0,
          totalCampaignsCount: liveCampaigns.length,
        },
        campaigns: liveCampaigns,
      });
    }

    if (tab === 'history') {
      const zonoToken = process.env.META_ZONO_ACCESS_TOKEN;
      const zonoVersion = process.env.META_ZONO_API_VERSION || 'v24.0';

      const [dbRows, zonoSettled, erpRpcResult] = await Promise.all([
        fetchDbHistory(dateFrom, dateTo),
        zonoToken
          ? Promise.allSettled(
              zonoAccounts.map(acc => fetchZonoDailyCampaignInsights(acc, dateFrom, dateTo, zonoToken, zonoVersion))
            )
          : Promise.resolve(null),
        Promise.resolve(
          supabaseAdmin.rpc('get_daily_orders_totals', {
            p_from: dateFrom,
            p_to: dateTo,
          })
        ).catch((err) => ({ data: null, error: err })),
      ]);

      // Build unified record map keyed by record_key; fresh Meta API rows supersede prior meta_api rows and persist to Postgres
      const mergedByKey = new Map<string, {
        recordKey: string;
        isoDate: string;
        dateStr: string;
        account: string;
        currency: 'USD' | 'ARS';
        campaignId: string | null;
        campaign: string;
        messages: number;
        comments: number;
        reactions: number;
        ctr: string;
        cprUsd: number;
        spendUsd: number;
        reach: number;
        impressions: number;
        frequency: number;
        cpm: string;
        feePercent: string;
        exchangeRate: number;
        spendArs: number;
        feeArs: number;
        source: string;
      }>();

      const sheetBackfillAccountDays = new Set<string>();
      for (const r of dbRows) {
        if (r.source === 'sheet_backfill') {
          sheetBackfillAccountDays.add(`${r.account_name.trim().toUpperCase()}|${r.date_ar}`);
        }
        mergedByKey.set(r.record_key, {
          recordKey: r.record_key,
          isoDate: r.date_ar,
          dateStr: isoToArDate(r.date_ar),
          account: r.account_name,
          currency: r.currency === 'ARS' ? 'ARS' : 'USD',
          campaignId: r.campaign_id ? String(r.campaign_id).trim() : null,
          campaign: r.campaign_name,
          messages: Number(r.messages) || 0,
          comments: Number(r.comments) || 0,
          reactions: Number(r.reactions) || 0,
          ctr: r.ctr || '',
          cprUsd: Number(r.cpr_usd) || 0,
          spendUsd: Number(r.spend_usd) || 0,
          reach: Number(r.reach) || 0,
          impressions: Number(r.impressions) || 0,
          frequency: Number(r.frequency) || 0,
          cpm: r.cpm || '',
          feePercent: r.fee_percent || '',
          exchangeRate: Number(r.exchange_rate) || 0,
          spendArs: Number(r.spend_ars) || 0,
          feeArs: Number(r.fee_ars) || 0,
          source: r.source || 'sheet_backfill',
        });
      }

      const zonoWarnings: string[] = [];
      const toPersist: Array<Record<string, unknown>> = [];
      const staleRecordKeysToDelete: string[] = [];

      if (zonoSettled) {
        zonoSettled.forEach((result, index) => {
          const acc = zonoAccounts[index];
          if (result.status === 'rejected') {
            const msg = result.reason instanceof Error ? result.reason.message : `No se pudo leer ${acc.name}`;
            zonoWarnings.push(msg);
            return;
          }
          const accUpper = acc.name.toUpperCase();
          const freshKeysForAccount = new Set<string>();
          const freshDatesForAccount = new Set<string>();

          for (const row of result.value) {
            const isoDate = String(row.date_start || '').trim();
            if (!isoDate || isoDate < dateFrom || isoDate > dateTo) continue;
            if (sheetBackfillAccountDays.has(`${accUpper}|${isoDate}`)) continue;

            const spendArs = Number(row.spend || 0);
            const actions = Array.isArray(row.actions) ? row.actions : [];
            const messages = Number(
              actions.find(a => a.action_type === 'onsite_conversion.messaging_conversation_started_7d')?.value || 0
            );
            const comments = Number(actions.find(a => a.action_type === 'comment')?.value || 0);
            const reactions = Number(actions.find(a => a.action_type === 'post_reaction')?.value || 0);
            const impressions = Number(row.impressions || 0);
            const reach = Number(row.reach || 0);
            const frequency = Number(row.frequency || 0);
            if (spendArs <= 0 && messages <= 0 && impressions <= 0) continue;

            const campaign = String(row.campaign_name || '').trim();
            const campaignId = String(row.campaign_id || '').trim();
            if (!campaign && !campaignId) continue;

            const feeArs = Math.round(spendArs * ZONO_ARS_FEE_RATE * 100) / 100;
            const ctrVal = Number(row.ctr || 0);
            const cpmVal = Number(row.cpm || 0);
            const ctr = ctrVal > 0 ? `${ctrVal.toFixed(2)}%` : '';
            const cpm = cpmVal > 0 ? `$ ${Math.round(cpmVal).toLocaleString('es-AR')}` : '';
            const recordKey = campaignId
              ? `${isoDate}|${accUpper}|ID:${campaignId}`
              : `${isoDate}|${accUpper}|${campaign.toUpperCase()}`;

            freshKeysForAccount.add(recordKey);
            freshDatesForAccount.add(isoDate);

            mergedByKey.set(recordKey, {
              recordKey,
              isoDate,
              dateStr: isoToArDate(isoDate),
              account: acc.name,
              currency: 'ARS',
              campaignId: campaignId || null,
              campaign: campaign || campaignId,
              messages,
              comments,
              reactions,
              ctr,
              cprUsd: 0,
              spendUsd: 0,
              reach,
              impressions,
              frequency,
              cpm,
              feePercent: '5%',
              exchangeRate: 0,
              spendArs,
              feeArs,
              source: 'meta_api',
            });

            toPersist.push({
              record_key: recordKey,
              date_ar: isoDate,
              account_name: acc.name,
              currency: 'ARS',
              campaign_id: campaignId || null,
              campaign_name: campaign || campaignId,
              messages: Math.round(messages),
              comments: Math.round(comments),
              reactions: Math.round(reactions),
              ctr,
              cpr_usd: 0,
              spend_usd: 0,
              reach: Math.round(reach),
              impressions: Math.round(impressions),
              frequency: Math.round(frequency * 10000) / 10000,
              cpm,
              fee_percent: '5%',
              exchange_rate: 0,
              spend_ars: Math.round(spendArs * 100) / 100,
              fee_ars: feeArs,
              source: 'meta_api',
              synced_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          }

          // Purge stale meta_api rows (e.g. legacy name-based record_keys before campaign_id or renamed campaigns)
          // for dates where Meta API returned authoritative data for this account.
          if (freshDatesForAccount.size > 0) {
            for (const r of dbRows) {
              if (r.source !== 'meta_api') continue;
              if (r.account_name.trim().toUpperCase() !== accUpper) continue;
              if (!freshDatesForAccount.has(r.date_ar)) continue;
              if (sheetBackfillAccountDays.has(`${accUpper}|${r.date_ar}`)) continue;
              if (!freshKeysForAccount.has(r.record_key)) {
                mergedByKey.delete(r.record_key);
                staleRecordKeysToDelete.push(r.record_key);
              }
            }
          }
        });
      }

      if (toPersist.length > 0) {
        try {
          await supabaseAdmin
            .from('meta_ads_daily_campaigns')
            .upsert(toPersist, { onConflict: 'record_key' });
        } catch (persistErr) {
          console.warn('[meta-ads] No se pudieron persistir insights diarios de Meta API:', persistErr);
        }
      }

      if (staleRecordKeysToDelete.length > 0) {
        try {
          const uniqueStale = Array.from(new Set(staleRecordKeysToDelete));
          for (let i = 0; i < uniqueStale.length; i += 200) {
            const chunk = uniqueStale.slice(i, i + 200);
            await supabaseAdmin
              .from('meta_ads_daily_campaigns')
              .delete()
              .eq('source', 'meta_api')
              .in('record_key', chunk);
          }
        } catch (cleanupErr) {
          console.warn('[meta-ads] No se pudieron depurar record_keys obsoletos de Meta API:', cleanupErr);
        }
      }

      const parsedHistory: Array<Record<string, unknown>> = [];
      const dailyMap: Record<string, {
        isoDate: string;
        dateStr: string;
        spendArs: number;
        feeArs: number;
        totalInvestmentArs: number;
        spendUsd: number;
        messages: number;
        impressions: number;
        reach: number;
        categories: Record<string, { totalInvestmentArs: number; messages: number }>;
        accounts: Record<string, { totalInvestmentArs: number; messages: number }>;
      }> = {};
      const categoryMap: Record<string, { name: string; totalInvestment: number; messages: number; spendUsd: number }> = {};

      let totalMessages = 0;
      let totalSpendUsd = 0;
      let totalSpendArs = 0;
      let totalSpendArsNative = 0;
      let totalFeeArs = 0;
      let totalImpressions = 0;
      let totalReach = 0;

      for (const rec of mergedByKey.values()) {
        const totalInvestmentArs = rec.spendArs + rec.feeArs;
        totalMessages += rec.messages;
        totalSpendUsd += rec.spendUsd;
        totalSpendArs += rec.spendArs;
        if (rec.currency === 'ARS') totalSpendArsNative += rec.spendArs;
        totalFeeArs += rec.feeArs;
        totalImpressions += rec.impressions;
        totalReach += rec.reach;

        const lineMatch = rec.campaign.match(/\[([\d|]+)\]/);
        const phoneLine = lineMatch ? lineMatch[1].replaceAll('|', ' / ') : '';
        const category = categorizeCampaign(rec.campaign);

        if (!dailyMap[rec.isoDate]) {
          dailyMap[rec.isoDate] = {
            isoDate: rec.isoDate,
            dateStr: rec.dateStr,
            spendArs: 0,
            feeArs: 0,
            totalInvestmentArs: 0,
            spendUsd: 0,
            messages: 0,
            impressions: 0,
            reach: 0,
            categories: {},
            accounts: {},
          };
        }
        const day = dailyMap[rec.isoDate];
        day.spendArs += rec.spendArs;
        day.feeArs += rec.feeArs;
        day.totalInvestmentArs += totalInvestmentArs;
        day.spendUsd += rec.spendUsd;
        day.messages += rec.messages;
        day.impressions += rec.impressions;
        day.reach += rec.reach;

        if (!day.categories[category]) day.categories[category] = { totalInvestmentArs: 0, messages: 0 };
        day.categories[category].totalInvestmentArs += totalInvestmentArs;
        day.categories[category].messages += rec.messages;

        const accKey = rec.account || 'S731.04';
        if (!day.accounts[accKey]) day.accounts[accKey] = { totalInvestmentArs: 0, messages: 0 };
        day.accounts[accKey].totalInvestmentArs += totalInvestmentArs;
        day.accounts[accKey].messages += rec.messages;

        if (!categoryMap[category]) categoryMap[category] = { name: category, totalInvestment: 0, messages: 0, spendUsd: 0 };
        categoryMap[category].totalInvestment += totalInvestmentArs;
        categoryMap[category].messages += rec.messages;
        categoryMap[category].spendUsd += rec.spendUsd;

        parsedHistory.push({
          date: rec.dateStr,
          dateObj: `${rec.isoDate}T12:00:00.000Z`,
          isoDate: rec.isoDate,
          account: accKey,
          currency: rec.currency,
          campaign: rec.campaign,
          category,
          phoneLine,
          messages: rec.messages,
          comments: rec.comments,
          reactions: rec.reactions,
          ctr: rec.ctr,
          cprUsd: rec.cprUsd,
          spendUsd: rec.spendUsd,
          reach: rec.reach,
          impressions: rec.impressions,
          frequency: rec.frequency,
          cpm: rec.cpm,
          feePercent: rec.feePercent,
          exchangeRate: rec.exchangeRate,
          spendArs: rec.spendArs,
          feeArs: rec.feeArs,
          totalInvestmentArs,
          cprArs: rec.messages > 0 ? Math.round(totalInvestmentArs / rec.messages) : 0,
        });
      }

      parsedHistory.sort((a, b) => String(b.isoDate || '').localeCompare(String(a.isoDate || '')));

      const erpDayMap: Record<string, { revenue: number; count: number }> = {};
      if (erpRpcResult.error) {
        console.error('Error fetching ERP orders for ROAS:', erpRpcResult.error);
      } else {
        for (const row of (erpRpcResult.data || []) as Array<{ order_date: string; revenue: number | string; orders_count: number }>) {
          if (!row.order_date) continue;
          erpDayMap[row.order_date] = {
            revenue: Number(row.revenue) || 0,
            count: Number(row.orders_count) || 0,
          };
        }
      }

      const dailyTimeline = Object.keys(dailyMap).sort().map(isoDate => {
        const d = dailyMap[isoDate];
        const erp = erpDayMap[isoDate] || { revenue: 0, count: 0 };
        const cpr = d.messages > 0 ? Math.round(d.totalInvestmentArs / d.messages) : 0;
        const roas = d.totalInvestmentArs > 0 ? Number((erp.revenue / d.totalInvestmentArs).toFixed(2)) : 0;

        return {
          isoDate,
          dateStr: d.dateStr,
          totalInvestmentArs: d.totalInvestmentArs,
          spendUsd: d.spendUsd,
          messages: d.messages,
          cprArs: cpr,
          impressions: d.impressions,
          reach: d.reach,
          erpRevenue: erp.revenue,
          erpOrdersCount: erp.count,
          roas,
          categories: d.categories,
          accounts: d.accounts,
        };
      });

      const erpDayValues = Object.values(erpDayMap);
      const erpOrdersCount = erpDayValues.reduce((acc, d) => acc + d.count, 0);
      const erpRevenueArs = erpDayValues.reduce((acc, d) => acc + d.revenue, 0);

      const totalInvestmentArs = totalSpendArs + totalFeeArs;
      const roas = totalInvestmentArs > 0 ? (erpRevenueArs / totalInvestmentArs) : 0;
      const cac = erpOrdersCount > 0 ? Math.round(totalInvestmentArs / erpOrdersCount) : 0;
      const avgCprArs = totalMessages > 0 ? Math.round(totalInvestmentArs / totalMessages) : 0;
      const conversionRate = totalMessages > 0 ? ((erpOrdersCount / totalMessages) * 100).toFixed(1) : '0';

      const categoriesList = Object.values(categoryMap).map(c => ({
        ...c,
        cprArs: c.messages > 0 ? Math.round(c.totalInvestment / c.messages) : 0
      })).sort((a, b) => b.totalInvestment - a.totalInvestment);

      return NextResponse.json({
        tab: 'history',
        source: 'database',
        dateFrom,
        dateTo,
        zonoWarnings: zonoWarnings.length ? zonoWarnings : undefined,
        summary: {
          totalMessages,
          totalSpendUsd,
          totalSpendArs,
          totalSpendArsNative,
          totalFeeArs,
          totalInvestmentArs,
          totalImpressions,
          totalReach,
          avgCprArs,
          erpRevenueArs,
          erpOrdersCount,
          roas: Number(roas.toFixed(2)),
          cac,
          conversionRate
        },
        categories: categoriesList,
        dailyTimeline,
        records: parsedHistory
      });
    }

    return NextResponse.json({ error: 'Tab not supported' }, { status: 400 });
  } catch (err: unknown) {
    console.error('Error in meta-ads-sheet route:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal Server Error' }, { status: 500 });
  }
}
