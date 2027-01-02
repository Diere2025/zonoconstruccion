export const runtime = 'edge';
export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { reportingDates, type Metrics } from '@/lib/meta-ads-review';
import { zonoAccounts } from '@/lib/metaZonoBalance.mjs';
import { extractMetaLoadsFromActivities, persistMetaLoads } from '@/lib/metaAdAccountLoads';
import { upsertMetaAdsCatalogRows, type MetaAdCatalogRow } from '@/lib/metaAdsCatalogServer';

const TTL = 180000;
const cacheMap = new Map<string, { at: number; data: any }>();
const pendingMap = new Map<string, Promise<any>>();
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
    if (!ISO_DATE_RE.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

type LiveMetrics = Metrics & { spendArs: number; cpm: number };

type AccountConfig = {
    id: string;
    fallbackName?: string;
    expectedCurrency: 'USD' | 'ARS';
    token: string;
    version: string;
};

const makeMetric = (rate: number, isArs: boolean) => (r: any = {}): LiveMetrics => {
    const rawSpend = Number(r.spend || 0);
    return {
        spendUsd: isArs ? rawSpend / rate : rawSpend,
        spendArs: isArs ? rawSpend : rawSpend * rate,
        messages: Number(r.actions?.find((a: any) => a.action_type === 'onsite_conversion.messaging_conversation_started_7d')?.value || 0),
        frequency: Number(r.frequency || 0),
        ctr: Number(r.ctr || 0),
        cpm: Number(r.cpm || 0),
        impressions: Number(r.impressions || 0),
    };
};

function resolveAccountConfigs(raw: string | null): AccountConfig[] | null {
    const primaryAccountId = process.env.META_AD_ACCOUNT_ID || 'act_1077861488005193';
    const primaryToken = process.env.META_ACCESS_TOKEN;
    const zonoToken = process.env.META_ZONO_ACCESS_TOKEN;
    const primaryVersion = process.env.META_API_VERSION || 'v21.0';
    const zonoVersion = process.env.META_ZONO_API_VERSION || 'v24.0';

    const normalized = (raw || '').trim().toLowerCase();
    if (!normalized || normalized === 'all') {
        const configs: AccountConfig[] = [];
        if (primaryToken) {
            configs.push({ id: primaryAccountId, expectedCurrency: 'USD', token: primaryToken, version: primaryVersion });
        }
        if (zonoToken) {
            for (const zono of zonoAccounts) {
                configs.push({ id: zono.id, fallbackName: zono.name, expectedCurrency: 'ARS', token: zonoToken, version: zonoVersion });
            }
        }
        return configs;
    }
    if (normalized === 'default' || normalized === 's731.04' || normalized === 's731' || normalized === primaryAccountId.toLowerCase()) {
        return primaryToken ? [{ id: primaryAccountId, expectedCurrency: 'USD', token: primaryToken, version: primaryVersion }] : [];
    }
    const matchedZono = zonoAccounts.find(zono => {
        const lowerName = zono.name.toLowerCase();
        return normalized === lowerName || normalized === lowerName.replace(/-/g, '') || normalized === zono.id.toLowerCase();
    });
    if (matchedZono) {
        return zonoToken ? [{ id: matchedZono.id, fallbackName: matchedZono.name, expectedCurrency: 'ARS', token: zonoToken, version: zonoVersion }] : [];
    }
    return null;
}

export async function GET(request: Request) {
    const params = new URL(request.url).searchParams;
    const rate = Number(params.get('exchangeRate') || 1704);
    if (!Number.isFinite(rate) || rate <= 0)
        return NextResponse.json({ error: 'Tipo de cambio inválido' }, { status: 400 });

    const resolvedConfigs = resolveAccountConfigs(params.get('account'));
    if (resolvedConfigs === null)
        return NextResponse.json({ error: 'Cuenta publicitaria no reconocida' }, { status: 400 });
    const accountConfigs: AccountConfig[] = resolvedConfigs;

    const rawDateFrom = (params.get('dateFrom') || '').trim();
    const rawDateTo = (params.get('dateTo') || '').trim();
    const dateFrom = rawDateFrom || rawDateTo;
    const dateTo = rawDateTo || rawDateFrom;
    if ((dateFrom && !isValidIsoDate(dateFrom)) || (dateTo && !isValidIsoDate(dateTo)))
        return NextResponse.json({ error: 'Rango de fechas inválido. Usar formato YYYY-MM-DD.' }, { status: 400 });
    if (dateFrom && dateTo && dateFrom > dateTo)
        return NextResponse.json({ error: 'La fecha desde no puede ser mayor que la fecha hasta.' }, { status: 400 });

    const rangeKey = dateFrom || dateTo ? `:${dateFrom}:${dateTo}` : '';
    const key = `${accountConfigs.map(c => c.id).join(',')}:${rate}${rangeKey}`;
    const force = params.get('force') === 'true' || params.get('refresh') === 'true';
    const reply = (data: any, at: number, error?: string) => NextResponse.json({
        ...data,
        isCached: true,
        cacheAgeSeconds: Math.floor((Date.now() - at) / 1000),
        stale: !!error || !!data.stale || Date.now() - at > TTL,
        apiError: error || data.apiError,
    }, { headers: { 'Cache-Control': 'private, no-store' } });

    const cached = cacheMap.get(key);
    if (cached && cached.data.dates.today === reportingDates(new Date(), cached.data.account.timezone).today && Date.now() - cached.at < (force ? 25000 : TTL))
        return reply(cached.data, cached.at);
    if (!accountConfigs.length)
        return NextResponse.json({ error: 'No hay credencial de Meta configurada. Recomendaciones suspendidas.' }, { status: 503 });

    async function graph(cfg: AccountConfig, path: string, values: Record<string, string> = {}, list = false): Promise<any> {
        let url: URL | null = new URL(`https://graph.facebook.com/${cfg.version}/${path}`);
        Object.entries(values).forEach(([k, v]) => url!.searchParams.set(k, v));
        url.searchParams.set('access_token', cfg.token);
        const rows: any[] = [];
        const seen = new Set<string>();
        while (url) {
            if (url.origin !== 'https://graph.facebook.com' || seen.has(url.href))
                throw new Error('Paginación inválida de Meta');
            seen.add(url.href);
            let res: Response;
            try {
                res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
            } catch (error) {
                const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
                throw new Error(timeout
                    ? 'Meta tardó más de 20 segundos en responder. Volvé a actualizar; las recomendaciones quedan suspendidas.'
                    : 'El servidor no pudo conectarse con Meta. Revisar la conexión de red del servidor y volver a actualizar.');
            }
            const body: any = await res.json().catch(() => null);
            if (!body) throw new Error(`Meta devolvió una respuesta no válida (HTTP ${res.status}). Volvé a actualizar.`);
            if (!res.ok || body.error)
                throw new Error(`Meta no pudo completar la consulta (código ${body.error?.code || res.status}${body.error?.error_subcode ? '/' + body.error.error_subcode : ''}). Revisar permisos, restricciones y vigencia de la credencial.`);
            if (!list)
                return body;
            if (!Array.isArray(body.data))
                throw new Error('Meta devolvió una respuesta incompleta');
            rows.push(...body.data);
            url = body.paging?.next ? new URL(body.paging.next) : null;
        }
        return rows;
    }

    async function collectAccount(cfg: AccountConfig) {
        const account = await graph(cfg, cfg.id, { fields: 'name,currency,timezone_name,account_status,disable_reason,spend_cap,amount_spent,balance,is_prepay_account' });
        const accountName = account.name || cfg.fallbackName || cfg.id;
        if (account.currency !== cfg.expectedCurrency) {
            throw new Error(cfg.expectedCurrency === 'USD'
                ? 'La cuenta no está en USD; se suspendió la conversión para evitar importes incorrectos.'
                : `La cuenta ${accountName} no está en ARS; se suspendió la lectura para evitar importes incorrectos.`);
        }
        const isArs = account.currency === 'ARS';
        const metric = makeMetric(rate, isArs);
        const dates = reportingDates(new Date(), account.timezone_name);
        const selectedSince = dateFrom || dates.today;
        const selectedUntil = dateTo || dates.today;
        const isTodaySelected = selectedSince === dates.today && selectedUntil === dates.today;
        const selectedDaysCount = Math.max(
            1,
            Math.round((Date.parse(`${selectedUntil}T12:00:00Z`) - Date.parse(`${selectedSince}T12:00:00Z`)) / 86400000) + 1
        );
        const windows: Record<string, { since: string; until: string }> = {
            today: { since: dates.today, until: dates.today },
            yesterday: { since: dates.yesterday, until: dates.yesterday },
            week: { since: dates.weekStart, until: dates.yesterday },
        };
        let selectedWindowKey: 'today' | 'yesterday' | 'week' | 'selected' = 'today';
        if (selectedSince === dates.today && selectedUntil === dates.today) {
            selectedWindowKey = 'today';
        } else if (selectedSince === dates.yesterday && selectedUntil === dates.yesterday) {
            selectedWindowKey = 'yesterday';
        } else if (selectedSince === dates.weekStart && selectedUntil === dates.yesterday) {
            selectedWindowKey = 'week';
        } else {
            selectedWindowKey = 'selected';
            windows.selected = { since: selectedSince, until: selectedUntil };
        }
        const insights: Record<string, any[]> = {};
        const fields = 'campaign_id,campaign_name,spend,actions,frequency,impressions,ctr,cpm';
        // Sequential periods bound API concurrency; pagination must complete before publishing totals.
        for (const [period, range] of Object.entries(windows)) {
            const results = await Promise.allSettled(['ad', 'campaign'].map(level => graph(cfg, cfg.id + '/insights', { fields: fields + (level === 'ad' ? ',ad_id,ad_name,adset_id,adset_name' : ''), level, time_range: JSON.stringify(range), limit: '150' }, true)));
            for (let i = 0; i < results.length; i++) {
                const r = results[i];
                if (r.status === 'rejected')
                    throw r.reason;
                insights[`${period}_${i === 0 ? 'ad' : 'campaign'}`] = r.value;
            }
        }
        const metadata = await graph(cfg, cfg.id + '/ads', { fields: 'id,name,status,effective_status,campaign_id,campaign{id,name,status,effective_status,daily_budget},adset{id,name,daily_budget,optimization_goal,learning_stage_info},creative{thumbnail_url,image_url,title,body}', limit: '150' }, true);
        const catalogRows: MetaAdCatalogRow[] = metadata
            .filter((ad: any) => ad?.id && (ad?.campaign?.id || ad?.campaign_id))
            .map((ad: any) => ({
                ad_id: String(ad.id).trim(),
                account_id: cfg.id,
                account_name: accountName,
                currency: account.currency === 'USD' ? 'USD' : 'ARS',
                campaign_id: String(ad.campaign?.id || ad.campaign_id).trim(),
                campaign_name: String(ad.campaign?.name || ad.campaign_id || '').trim(),
                adset_id: ad.adset?.id || null,
                adset_name: ad.adset?.name || null,
                ad_name: String(ad.name || ad.id).trim(),
                ad_status: ad.status || null,
                effective_status: ad.effective_status || null,
                title: ad.creative?.title || null,
                body: ad.creative?.body || null,
                thumbnail_url: ad.creative?.thumbnail_url || null,
            }));
        if (catalogRows.length) {
            try {
                await upsertMetaAdsCatalogRows(catalogRows);
            } catch (catalogErr) {
                console.warn('[meta-ads-live] No se pudo actualizar meta_ads_catalog:', catalogErr);
            }
        }
        const adsById = new Map<string, any>(metadata.map((ad: any) => [ad.id, ad]));
        for (const period of Object.keys(windows))
            for (const r of insights[period + '_ad'])
                if (!adsById.has(r.ad_id))
                    adsById.set(r.ad_id, { id: r.ad_id, name: r.ad_name, effective_status: 'UNKNOWN', campaign_id: r.campaign_id, campaign: { id: r.campaign_id, name: r.campaign_name, effective_status: 'UNKNOWN' }, adset: { id: r.adset_id, name: r.adset_name } });
        const maps = Object.fromEntries(Object.entries(insights).map(([k, rows]) => [k, new Map(rows.map(r => [k.endsWith('_ad') ? r.ad_id : r.campaign_id, r]))]));
        const periods = (id: string, level: string) => Object.fromEntries((['today', 'yesterday', 'week'] as const).map(p => [p, metric(maps[p + '_' + level].get(id))]));
        const selectedMetric = (id: string, level: string) => metric(maps[`${selectedWindowKey}_${level}`].get(id));
        const campaigns = new Map<string, any>();
        for (const ad of adsById.values()) {
            const p = periods(ad.id, 'ad');
            const selAd = selectedMetric(ad.id, 'ad');
            if (
                ad.effective_status !== 'ACTIVE' &&
                !Object.values(p).some(m => m.spendUsd > 0 || m.spendArs > 0 || m.messages > 0) &&
                !(selAd.spendUsd > 0 || selAd.spendArs > 0 || selAd.messages > 0)
            )
                continue;
            const c = ad.campaign;
            if (!c)
                continue;
            if (!campaigns.has(c.id)) {
                const cp = periods(c.id, 'campaign');
                const selCamp = selectedMetric(c.id, 'campaign');
                const offer = c.name.match(/\((.*?)\)/)?.[1] || c.name;
                const product = /bio/i.test(offer) ? 'Biodigestores' : /cooper|universal|termo/i.test(offer) ? 'Termotanques' : /meps/i.test(offer) ? 'MEPS' : /tanque|aquafort/i.test(offer) ? 'Tanques' : 'Otros';
                const rawBudget = Number(c.daily_budget || 0) / 100;
                const dailyBudgetUsd = isArs ? rawBudget / rate : rawBudget;
                const budgetArs = isArs ? rawBudget : rawBudget * rate;
                const periodBudgetArs = budgetArs * selectedDaysCount;
                campaigns.set(c.id, {
                    campaignId: c.id,
                    campaignName: c.name,
                    commercialOffer: offer,
                    product,
                    phoneLine: c.name.match(/\[([\d|]+)\]/)?.[1]?.replaceAll('|', ' / ') || '',
                    accountId: cfg.id,
                    accountName,
                    currency: account.currency,
                    status: c.effective_status || c.status || 'UNKNOWN',
                    ...selCamp,
                    periods: cp,
                    costPerActionUsd: selCamp.messages ? selCamp.spendUsd / selCamp.messages : 0,
                    cprArs: selCamp.messages ? selCamp.spendArs / selCamp.messages : 0,
                    dailyBudgetUsd,
                    budgetArs,
                    periodBudgetArs,
                    budgetConsumedPercent: periodBudgetArs ? Math.round((selCamp.spendArs / periodBudgetArs) * 1000) / 10 : 0,
                    ads: [],
                });
            }
            campaigns.get(c.id).ads.push({
                id: ad.id,
                name: ad.name,
                status: ad.status,
                effectiveStatus: ad.effective_status,
                accountId: cfg.id,
                accountName,
                currency: account.currency,
                adsetId: ad.adset?.id,
                adsetName: ad.adset?.name,
                adsetDailyBudget: ad.adset?.daily_budget ? Number(ad.adset.daily_budget) / 100 : null,
                adsetOptimizationGoal: ad.adset?.optimization_goal || null,
                adsetLearningStage: ad.adset?.learning_stage_info || null,
                thumbnailUrl: ad.creative?.thumbnail_url,
                imageUrl: ad.creative?.image_url,
                title: ad.creative?.title,
                body: ad.creative?.body,
                ...selAd,
                periods: p,
                costPerActionUsd: selAd.messages ? selAd.spendUsd / selAd.messages : 0,
                cprArs: selAd.messages ? selAd.spendArs / selAd.messages : 0,
                alerts: [],
            });
        }
        const rows = [...campaigns.values()];
        rows.forEach(c => c.ads.sort((a: any, b: any) => b.spendArs - a.spendArs));
        const selectedCampaignRows = insights[`${selectedWindowKey}_campaign`];
        const selectedSpendNative = selectedCampaignRows.reduce((s, r) => s + Number(r.spend || 0), 0);
        const totalSpendUsd = isArs ? selectedSpendNative / rate : selectedSpendNative;
        const totalSpendArs = isArs ? selectedSpendNative : selectedSpendNative * rate;
        const totalMessages = selectedCampaignRows.reduce((s, r) => s + metric(r).messages, 0);
        let activities: any[] = [];
        let activitiesError: string | null = null;
        try {
            const rawActivities = await graph(cfg, cfg.id + '/activities', { fields: 'event_time,event_type,translated_event_type,object_id,object_name,extra_data', since: String(Math.floor(new Date(dates.weekStart + 'T00:00:00Z').getTime() / 1000)), limit: '100' }, true);
            activities = rawActivities.map((ev: any) => ({ ...ev, accountName, accountCurrency: account.currency }));
            const parsedLoads = extractMetaLoadsFromActivities(
                { id: cfg.id, name: accountName, currency: account.currency },
                rawActivities
            );
            if (parsedLoads.length) {
                try {
                    await persistMetaLoads(parsedLoads, 'meta_ads_live');
                } catch (persistError) {
                    console.warn('[meta-ads-live] No se pudieron guardar cargas de Meta:', persistError);
                }
            }
        }
        catch (e) {
            activitiesError = e instanceof Error ? e.message : 'Historial no disponible';
        }
        if (reportingDates(new Date(), account.timezone_name).today !== dates.today)
            throw new Error('Cambió el día durante la consulta; actualizar nuevamente.');
        const cap = account.spend_cap == null ? null : Number(account.spend_cap) / 100;
        const spent = account.amount_spent == null ? null : Number(account.amount_spent) / 100;
        const balance = account.balance == null ? null : Number(account.balance) / 100;
        return {
            dates,
            selectedRange: {
                since: selectedSince,
                until: selectedUntil,
                days: selectedDaysCount,
                isToday: isTodaySelected,
            },
            account: {
                id: cfg.id,
                name: accountName,
                status: account.account_status,
                disableReason: account.disable_reason,
                timezone: account.timezone_name,
                currency: account.currency,
                spendCap: cap,
                remaining: cap && spent !== null ? Math.max(0, cap - spent) : null,
                balance,
                isPrepay: account.is_prepay_account,
            },
            campaigns: rows,
            activities,
            activitiesError,
            totals: {
                totalMessages,
                totalSpendUsd,
                totalSpendArs,
                totalSpendUsdNative: isArs ? 0 : selectedSpendNative,
                totalSpendArsNative: isArs ? selectedSpendNative : 0,
            },
        };
    }

    async function collect() {
        const settled = await Promise.allSettled(accountConfigs.map(collectAccount));
        const fulfilled: Awaited<ReturnType<typeof collectAccount>>[] = [];
        const accountsSummary: any[] = [];
        const partialErrors: string[] = [];

        settled.forEach((result, index) => {
            const cfg = accountConfigs[index];
            if (result.status === 'fulfilled') {
                fulfilled.push(result.value);
                accountsSummary.push(result.value.account);
            } else {
                const msg = result.reason instanceof Error ? result.reason.message : 'No se pudo consultar Meta';
                partialErrors.push(`${cfg.fallbackName || cfg.id}: ${msg}`);
                accountsSummary.push({
                    id: cfg.id,
                    name: cfg.fallbackName || cfg.id,
                    currency: cfg.expectedCurrency,
                    status: null,
                    spendCap: null,
                    remaining: null,
                    error: msg,
                });
            }
        });

        if (!fulfilled.length) {
            const first = settled[0];
            throw first.status === 'rejected' ? first.reason : new Error('No se pudo consultar Meta');
        }

        const primary = fulfilled[0];
        const rows = fulfilled.flatMap(item => item.campaigns).sort((a, b) => b.spendArs - a.spendArs);
        const activities = fulfilled
            .flatMap(item => item.activities)
            .sort((a, b) => (Date.parse(b.event_time || '') || 0) - (Date.parse(a.event_time || '') || 0));
        const activitiesErrors = fulfilled
            .filter(item => item.activitiesError)
            .map(item => fulfilled.length > 1 ? `${item.account.name}: ${item.activitiesError}` : item.activitiesError!);
        const activitiesError = activitiesErrors.length ? activitiesErrors.join(' | ') : null;

        const totalMessages = fulfilled.reduce((s, item) => s + item.totals.totalMessages, 0);
        const totalSpendUsd = fulfilled.reduce((s, item) => s + item.totals.totalSpendUsd, 0);
        const totalSpendArs = fulfilled.reduce((s, item) => s + item.totals.totalSpendArs, 0);
        const totalSpendUsdNative = fulfilled.reduce((s, item) => s + item.totals.totalSpendUsdNative, 0);
        const totalSpendArsNative = fulfilled.reduce((s, item) => s + item.totals.totalSpendArsNative, 0);
        const totalBudgetArs = rows.filter(c => c.status === 'ACTIVE').reduce((s, c) => s + c.budgetArs, 0);
        const totalPeriodBudgetArs = totalBudgetArs * primary.selectedRange.days;

        return {
            tab: 'live',
            source: 'meta_api_direct',
            updatedAt: new Date().toISOString(),
            stale: partialErrors.length > 0,
            apiError: partialErrors.length ? `Algunas cuentas no respondieron: ${partialErrors.join(' | ')}` : undefined,
            exchangeRate: rate,
            dates: primary.dates,
            selectedRange: primary.selectedRange,
            account: primary.account,
            accounts: accountsSummary,
            activities,
            activitiesError,
            summary: {
                totalMessages,
                totalSpendUsd,
                totalSpendArs,
                totalSpendUsdNative,
                totalSpendArsNative,
                totalBudgetArs,
                totalPeriodBudgetArs,
                avgCprUsd: totalMessages ? totalSpendUsd / totalMessages : 0,
                avgCprArs: totalMessages ? totalSpendArs / totalMessages : 0,
                pacingPercent: totalPeriodBudgetArs ? totalSpendArs / totalPeriodBudgetArs * 100 : 0,
                activeCampaignsCount: rows.filter(c => c.status === 'ACTIVE').length,
                pausedCampaignsCount: rows.filter(c => c.status === 'PAUSED').length,
                totalCampaignsCount: rows.length,
            },
            campaigns: rows,
        };
    }

    try {
        let work = pendingMap.get(key);
        if (!work) {
            work = collect();
            pendingMap.set(key, work);
        }
        const data = await work;
        const at = Date.parse(data.updatedAt);
        cacheMap.set(key, { at, data });
        if (pendingMap.get(key) === work)
            pendingMap.delete(key);
        return reply(data, at);
    }
    catch (e) {
        pendingMap.delete(key);
        const error = e instanceof Error ? e.message : 'No se pudo consultar Meta';
        if (cached)
            return reply(cached.data, cached.at, error);
        return NextResponse.json({ error }, { status: 503 });
    }
}
