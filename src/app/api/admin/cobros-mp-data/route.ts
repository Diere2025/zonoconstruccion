export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getMPPaymentDayBounds } from '@/lib/mpPaymentDate';
import { loadMonthlyAccountIncome } from '@/lib/mpAccountIncomeServer';
import { nextAliasDay, suggestDailyAliases, type DailyAliases } from '@/lib/mpDailyAliases';
import { getMPOrderLinkWarnings } from '@/lib/mpOrderLinkWarnings';
import { treasuryToday } from '@/lib/treasuryTransactionTime';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.dummy';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

type PaymentRole = 'seller' | 'admin' | 'administracion' | 'logistica' | 'fletero';

async function getPaymentAccess(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;

  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;

  const { data: seller, error: sellerError } = await supabaseAdmin
    .from('sellers')
    .select('role, roles, is_active')
    .eq('id', user.id)
    .maybeSingle();
  if (sellerError) return null;

  const roles = new Set([seller?.role, ...(Array.isArray(seller?.roles) ? seller.roles : [])]);
  const email = (user.email || '').toLowerCase();
  const isAdmin = roles.has('admin') || ['diego.boveda@gmail.com', 'caroibarra.93@gmail.com'].includes(email);
  const role: PaymentRole | undefined = isAdmin ? 'admin' : (['administracion', 'logistica', 'fletero', 'seller'] as const)
    .find(role => roles.has(role));
  if (!role) return null;
  const canPlan = (role === 'admin' && seller?.is_active !== false)
    || (roles.has('administracion') && seller?.is_active === true && email === 'lauraguerra@zono.com.ar');
  const canReadAliases = canPlan || (roles.has('logistica') && seller?.is_active === true);
  return { role, userId: user.id, canPlan, canReadAliases };
}

export async function GET(request: Request) {
  try {
    const access = await getPaymentAccess(request);
    if (!access) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
    const { role: userRole, canPlan, canReadAliases } = access;
    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action') || 'list';
    if (userRole === 'seller' && !['list', 'accounts', 'search-orders'].includes(action)) {
      return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
    }

    if (action === 'accounts') {
      const { data, error } = await supabaseAdmin
        .from('mp_accounts')
        .select(userRole === 'seller' ? 'id, name, alias, color, is_active' : '*')
        .order('name');
      if (error) throw error;
      return NextResponse.json({ success: true, data: data || [] });
    }

    if (action === 'internal-payers') {
      const { data, error } = await supabaseAdmin
        .from('mp_internal_payers')
        .select('*')
        .order('name');
      if (error) throw error;
      return NextResponse.json({ success: true, data: data || [] });
    }

    if (action === 'fleteros') {
      const { data, error } = await supabaseAdmin
        .from('sellers')
        .select('id, full_name, email')
        .eq('role', 'fletero')
        .eq('is_active', true)
        .order('full_name');
      if (error) throw error;
      return NextResponse.json({ success: true, data: data || [] });
    }

    if (action === 'search-orders') {
      const queryText = (searchParams.get('q') || '').trim();
      let q = supabaseAdmin
        .from('orders')
        .select('id, legacy_code, customer_name, total_amount, status, created_at')
        .order('created_at', { ascending: false });

      if (queryText) {
        q = q.or(`legacy_code.ilike.%${queryText}%,customer_name.ilike.%${queryText}%`);
      }

      const { data, error } = await q.limit(25);
      if (error) throw error;

      return NextResponse.json({
        success: true,
        data: (data || []).map(o => ({
          id: o.id,
          order_code: o.legacy_code || `ORD-${o.id.substring(0, 6)}`,
          client_name: o.customer_name || 'Cliente S/D',
          total_amount: Number(o.total_amount) || 0,
          status: o.status,
          created_at: o.created_at
        }))
      });
    }

    if (action === 'list') {
      const accountId = searchParams.get('accountId');
      const search = searchParams.get('search');
      let dateRange = searchParams.get('dateRange') || 'TODAY';
      const type = searchParams.get('type') || 'ALL';
      const linkedStatus = searchParams.get('linkedStatus') || 'ALL';
      const fleteroFilter = searchParams.get('fleteroFilter') || 'ALL';
      const showHidden = searchParams.get('showHidden') === 'true';
      const hideInternal = searchParams.get('hideInternal') === 'true';
      const includeMeta = searchParams.get('includeMeta') === '1';
      const skipMonthly = searchParams.get('skipMonthly') === '1';

      const isLogistica = userRole === 'logistica';
      const isFletero = userRole === 'fletero';
      const isAdminOrAdminStaff = userRole === 'admin' || userRole === 'administracion';

      // Apply strict role restrictions
      if (userRole === 'seller') {
        dateRange = 'TODAY';
      } else if (isLogistica) {
        if (!['TODAY', 'YESTERDAY', 'LAST_3_DAYS', 'YESTERDAY_TODAY'].includes(dateRange)) {
          dateRange = 'LAST_3_DAYS';
        }
      } else if (isFletero) {
        if (dateRange !== 'TODAY' && dateRange !== 'LAST_15_MIN') {
          dateRange = 'LAST_15_MIN';
        }
      }

      // Exact Argentina (UTC-3) Day Boundary Helper:
      const now = new Date();
      const argNow = new Date(now.getTime() - 3 * 3600 * 1000);

      const getArgDayBounds = (offsetDays: number = 0) => {
        const target = new Date(argNow.getTime() + offsetDays * 24 * 3600 * 1000);
        const y = target.getUTCFullYear();
        const m = String(target.getUTCMonth() + 1).padStart(2, '0');
        const d = String(target.getUTCDate()).padStart(2, '0');
        const dayStr = `${y}-${m}-${d}`;

        const next = new Date(target.getTime() + 24 * 3600 * 1000);
        const ny = next.getUTCFullYear();
        const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
        const nd = String(next.getUTCDate()).padStart(2, '0');
        const nextDayStr = `${ny}-${nm}-${nd}`;

        return {
          startIso: `${dayStr}T03:00:00.000Z`,
          endIso: `${nextDayStr}T02:59:59.999Z`
        };
      };

      const specificDayBounds = dateRange === 'SPECIFIC_DATE'
        ? getMPPaymentDayBounds(searchParams.get('date') || '')
        : null;
      if (dateRange === 'SPECIFIC_DATE' && !specificDayBounds) {
        return NextResponse.json({ error: 'Fecha inválida. Usá el formato AAAA-MM-DD.' }, { status: 400 });
      }

      const rangeStart=dateRange==='CUSTOM_RANGE'?getMPPaymentDayBounds(searchParams.get('from')||''):null;
      const rangeEnd=dateRange==='CUSTOM_RANGE'?getMPPaymentDayBounds(searchParams.get('to')||''):null;
      if(dateRange==='CUSTOM_RANGE'&&(!rangeStart||!rangeEnd||rangeStart.startIso>rangeEnd.startIso))return NextResponse.json({error:'Rango de fechas inválido.'},{status:400});
      // Monthly projection uses the current Argentina month, independently of list filters.
      const asOf = treasuryToday(now);
      const todayBounds = getArgDayBounds(0);
      const yesterdayBounds = getArgDayBounds(-1);
      const threeDaysBounds = getArgDayBounds(-2);
      const sevenDaysBounds = getArgDayBounds(-6);
      const fifteenMinsAgoIso = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
      const oneHourAgoIso = new Date(now.getTime() - 60 * 60 * 1000).toISOString();

      let accountFilter = '';
      if (accountId && accountId !== 'ALL') {
        const cleanAcc = accountId.trim();
        const { data: matchedAccounts } = await supabaseAdmin
          .from('mp_accounts')
          .select('id, name, alias')
          .or(`id.ilike."%${cleanAcc}%",name.ilike."%${cleanAcc}%",alias.ilike."%${cleanAcc}%"`);

        const idsToMatch = new Set<string>();
        const namesToMatch = new Set<string>();
        idsToMatch.add(cleanAcc);
        namesToMatch.add(cleanAcc);

        if (matchedAccounts && matchedAccounts.length > 0) {
          matchedAccounts.forEach(a => {
            if (a.id) idsToMatch.add(a.id);
            if (a.name) namesToMatch.add(a.name);
            if (a.alias) namesToMatch.add(a.alias);
          });
        }

        const orClauses: string[] = [];
        idsToMatch.forEach(id => {
          orClauses.push(`account_id.eq."${id}"`);
        });
        namesToMatch.forEach(n => {
          orClauses.push(`account_name.ilike."%${n}%"`);
        });

        accountFilter = orClauses.join(',');
      }

      // Both queries use the same filters; totals include matches beyond the 300-row list.
      const createFilteredQuery = () => {
        let query = supabaseAdmin
          .from('mp_payments')
          .select('*')
          .order('received_at', { ascending: false });

        // Non-admin / non-administracion users NEVER see internal user payments, or if admin explicitly hides them
        if (!isAdminOrAdminStaff || hideInternal) {
          query = query.or('is_internal.is.null,is_internal.eq.false');
        }

        // Hidden filter: only admin and administracion can view hidden items
        if (isAdminOrAdminStaff && showHidden) {
          query = query.eq('is_hidden', true);
        } else {
          query = query.or('is_hidden.is.null,is_hidden.eq.false');
        }

        // Date Range Filter with strict Argentina timezone boundaries
        if (isFletero || dateRange === 'LAST_15_MIN') {
          query = query.gte('received_at', fifteenMinsAgoIso);
        } else if (dateRange === 'LAST_HOUR') {
          query = query.gte('received_at', oneHourAgoIso);
        } else if (dateRange === 'CUSTOM_RANGE' && rangeStart && rangeEnd) {
          query=query.gte('received_at',rangeStart.startIso).lt('received_at',rangeEnd.endExclusiveIso);
        } else if (dateRange === 'SPECIFIC_DATE' && specificDayBounds) {
          query = query.gte('received_at', specificDayBounds.startIso).lt('received_at', specificDayBounds.endExclusiveIso);
        } else if (dateRange === 'TODAY') {
          const bounds = getMPPaymentDayBounds(argNow.toISOString().slice(0, 10))!;
          query = query.gte('received_at', bounds.startIso).lt('received_at', bounds.endExclusiveIso);
        } else if (dateRange === 'YESTERDAY') {
          query = query.gte('received_at', yesterdayBounds.startIso).lte('received_at', yesterdayBounds.endIso);
        } else if (dateRange === 'YESTERDAY_TODAY') {
          query = query.gte('received_at', yesterdayBounds.startIso);
        } else if (dateRange === 'LAST_3_DAYS') {
          query = query.gte('received_at', threeDaysBounds.startIso);
        } else if (dateRange === 'LAST_7_DAYS') {
          query = query.gte('received_at', sevenDaysBounds.startIso);
        }

        if (accountFilter) query = query.or(accountFilter);

        if (type && type !== 'ALL') {
          query = query.eq('payment_type', type);
        }

        if (linkedStatus === 'UNLINKED') {
          // A manually linked order can have a code even when no matching orders row exists.
          query = query.is('order_id', null).is('order_code', null);
        } else if (linkedStatus === 'LINKED') {
          query = query.or('order_id.not.is.null,order_code.not.is.null');
        }

        if (fleteroFilter === 'WITH_FLETERO') {
          query = query.not('confirmed_by_fletero_name', 'is', null);
        } else if (fleteroFilter === 'WITHOUT_FLETERO') {
          query = query.is('confirmed_by_fletero_name', null);
        } else if (fleteroFilter && fleteroFilter !== 'ALL') {
          const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fleteroFilter);
          if (isUuid) {
            query = query.or(`confirmed_by_fletero_id.eq.${fleteroFilter},confirmed_by_fletero_name.ilike.%${fleteroFilter}%`);
          } else {
            query = query.ilike('confirmed_by_fletero_name', `%${fleteroFilter}%`);
          }
        }

        if (search) {
          query = query.or(`payer_name.ilike.%${search}%,formatted_amount.ilike.%${search}%,raw_body.ilike.%${search}%,order_code.ilike.%${search}%`);
        }

        return query;
      };

      const query = createFilteredQuery();
      const filteredStatsPromise = isAdminOrAdminStaff ? (async () => {
        const pageSize = 1000;
        let totalCount = 0;
        let totalAmount = 0;
        const byAccount=new Map<string,{id:string;name:string;periodAmount:number}>();
        for (let offset = 0; ; offset += pageSize) {
          const { data: rows, error: statsError } = await createFilteredQuery()
            .select('amount, id, account_id, account_name')
            .order('id', { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (statsError) throw statsError;
          totalCount += rows?.length || 0;
          totalAmount += (rows || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
          if(userRole==='admin')for(const payment of rows||[]){const p=payment as unknown as {account_id:string;account_name:string;amount:number};const id=p.account_id||p.account_name||'sin-cuenta';const previous=byAccount.get(id)||{id,name:p.account_name||id,periodAmount:0};previous.periodAmount+=Number(p.amount)||0;byAccount.set(id,previous);}
          if (!rows || rows.length < pageSize) break;
        }
        return { totalCount, totalAmount, ...(userRole==='admin'?{accounts:[...byAccount.values()]}:{}) };
      })() : Promise.resolve(null);

      const tomorrow = nextAliasDay(asOf);
      const [
        { data, error },
        filteredStats,
        monthlyIncome,
        aliasRows,
        metaAccountsRes,
        metaInternalRes,
        metaFleterosRes,
      ] = await Promise.all([
        query.limit(300),
        filteredStatsPromise,
        canPlan && !skipMonthly ? loadMonthlyAccountIncome(supabaseAdmin, asOf) : null,
        canReadAliases && !skipMonthly ? supabaseAdmin.from('mp_daily_aliases').select('collection_date, aliases')
          .in('collection_date', canPlan ? [asOf, tomorrow] : [asOf]) : null,
        includeMeta
          ? supabaseAdmin
              .from('mp_accounts')
              .select(userRole === 'seller' ? 'id, name, alias, color, is_active' : '*')
              .order('name')
          : null,
        includeMeta && userRole !== 'seller'
          ? supabaseAdmin.from('mp_internal_payers').select('*').order('name')
          : null,
        includeMeta && userRole !== 'seller'
          ? supabaseAdmin
              .from('sellers')
              .select('id, full_name, email')
              .eq('role', 'fletero')
              .eq('is_active', true)
              .order('full_name')
          : null,
      ]);
      if (error) throw error;
      let dailyAliases: DailyAliases | null | undefined;
      if (aliasRows) {
        try {
          if (aliasRows.error) throw aliasRows.error;
          if (canPlan && monthlyIncome) {
            dailyAliases = {
              view: 'planning', today: asOf, tomorrow,
              published: aliasRows.data.map(row => ({ date: row.collection_date, aliases: row.aliases })),
              plan: suggestDailyAliases(monthlyIncome, asOf),
            };
          } else {
            const published = aliasRows.data.find(row => row.collection_date === asOf);
            const yesterday = yesterdayBounds.startIso.slice(0, 10);
            const aliases = published?.aliases ?? suggestDailyAliases(
              await loadMonthlyAccountIncome(supabaseAdmin, yesterday), yesterday,
            ).aliases.map(item => item.alias);
            dailyAliases = { view: 'today', today: asOf, aliases };
          }
        } catch (error) {
          console.error('[Alias diarios MP]', error);
          dailyAliases = null;
        }
      }

      return NextResponse.json({
        success: true,
        data: data || [],
        filteredStats,
        accountIncome: monthlyIncome?.map(account => ({
          ...account, periodAmount: filteredStats?.accounts?.find(row => row.id === account.id)?.periodAmount || 0,
        })),
        dailyAliases,
        ...(includeMeta ? {
          meta: {
            accounts: metaAccountsRes?.data || [],
            ...(userRole !== 'seller' ? {
              internalPayers: metaInternalRes?.data || [],
              fleteros: metaFleterosRes?.data || [],
            } : {}),
          },
        } : {}),
        effectiveRole: userRole,
        effectiveRange: dateRange
      });
    }

    return NextResponse.json({ error: 'Acción no soportada' }, { status: 400 });
  } catch (err: any) {
    console.error('[API Cobros MP Data GET Error]:', err);
    return NextResponse.json({ error: err.message || 'Error interno' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const access = await getPaymentAccess(request);
    if (!access) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
    const { role: userRole, canPlan, userId } = access;
    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action');
    const body = await request.json().catch(() => ({}));

    if (action === 'publish-daily-aliases') {
      if (!canPlan) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
      const today = treasuryToday();
      const tomorrow = nextAliasDay(today);
      if (body?.date !== tomorrow || !Array.isArray(body.aliases) || body.aliases.length < 1 || body.aliases.length > 2) {
        return NextResponse.json({ error: 'Actualizá la sugerencia para mañana.' }, { status: 409 });
      }
      const { data: published, error: readError } = await supabaseAdmin.from('mp_daily_aliases')
        .select('aliases').eq('collection_date', tomorrow).maybeSingle();
      if (readError) throw readError;
      if (published) {
        if (published.aliases.length === body.aliases.length && published.aliases.every((alias: string, index: number) => alias === body.aliases[index])) {
          return NextResponse.json({ success: true });
        }
        return NextResponse.json({ error: 'Ya hay alias publicados para mañana.' }, { status: 409 });
      }
      const accounts = await loadMonthlyAccountIncome(supabaseAdmin, today);
      const plan = suggestDailyAliases(accounts, today);
      const aliases = plan.aliases.map(item => item.alias);
      if (today !== treasuryToday() || aliases.length < 1 || aliases.length > 2 || aliases.length !== body.aliases.length || aliases.some((alias, index) => alias !== body.aliases[index])) {
        return NextResponse.json({ error: 'La sugerencia cambió con los últimos cobros. Revisá los alias actualizados.' }, { status: 409 });
      }
      const { error } = await supabaseAdmin.from('mp_daily_aliases')
        .insert({ collection_date: tomorrow, aliases, published_by: userId });
      if (error?.code === '23505') {
        return NextResponse.json({ error: 'Ya hay alias publicados para mañana.' }, { status: 409 });
      }
      if (error) throw error;
      return NextResponse.json({ success: true });
    }

    body.userRole = userRole;
    if (userRole === 'seller') {
      if (!['link-order', 'unlink-order'].includes(action || '')) {
        return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
      }
      const day = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
      const bounds = getMPPaymentDayBounds(day)!;
      const { data: payment, error } = await supabaseAdmin.from('mp_payments')
        .select('id').eq('id', body.paymentId)
        .gte('received_at', bounds.startIso).lt('received_at', bounds.endExclusiveIso)
        .or('is_hidden.is.null,is_hidden.eq.false')
        .or('is_internal.is.null,is_internal.eq.false').maybeSingle();
      if (error || !payment) {
        return NextResponse.json({ error: 'Solo podés vincular pagos visibles del día de hoy' }, { status: 403 });
      }
    }

    if (action === 'toggle-internal-payer') {
      const { paymentId, payerName, isInternal } = body;
      if (!payerName) return NextResponse.json({ error: 'payerName requerido' }, { status: 400 });
      const normName = payerName.toLowerCase().trim();

      if (isInternal) {
        await supabaseAdmin.from('mp_internal_payers').upsert({
          name: payerName.trim(),
          normalized_name: normName,
          notes: 'Marcado desde transacción'
        }, { onConflict: 'name' });

        await supabaseAdmin
          .from('mp_payments')
          .update({ is_internal: true })
          .or(`id.eq.${paymentId},payer_name.ilike.%${normName}%`);
      } else {
        await supabaseAdmin.from('mp_internal_payers').delete().eq('normalized_name', normName);

        await supabaseAdmin
          .from('mp_payments')
          .update({ is_internal: false })
          .or(`id.eq.${paymentId},payer_name.ilike.%${normName}%`);
      }

      return NextResponse.json({ success: true, isInternal });
    }

    if (action === 'add-internal-payer') {
      const { name, notes } = body;
      if (!name) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 });
      const normName = name.toLowerCase().trim();

      const { data, error } = await supabaseAdmin.from('mp_internal_payers').upsert({
        name: name.trim(),
        normalized_name: normName,
        notes: notes || 'Usuario propio'
      }, { onConflict: 'name' }).select().single();

      if (error) throw error;

      await supabaseAdmin
        .from('mp_payments')
        .update({ is_internal: true })
        .ilike('payer_name', `%${normName}%`);

      return NextResponse.json({ success: true, data });
    }

    if (action === 'remove-internal-payer') {
      const { id, name } = body;
      if (!id && !name) return NextResponse.json({ error: 'id o name requerido' }, { status: 400 });

      let q = supabaseAdmin.from('mp_internal_payers').delete();
      if (id) q = q.eq('id', id);
      else if (name) q = q.eq('name', name);

      const { error } = await q;
      if (error) throw error;

      if (name) {
        await supabaseAdmin
          .from('mp_payments')
          .update({ is_internal: false })
          .ilike('payer_name', `%${name.toLowerCase().trim()}%`);
      }

      return NextResponse.json({ success: true });
    }

    if (action === 'fletero-confirm') {
      const { paymentId, fleteroId, fleteroName } = body;
      if (!paymentId) return NextResponse.json({ error: 'paymentId requerido' }, { status: 400 });

      const { data, error } = await supabaseAdmin
        .from('mp_payments')
        .update({
          confirmed_by_fletero_id: fleteroId || null,
          confirmed_by_fletero_name: fleteroName || 'Fletero',
          confirmed_by_fletero_at: new Date().toISOString()
        })
        .eq('id', paymentId)
        .select()
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, payment: data });
    }

    if (action === 'fletero-unconfirm') {
      const { paymentId } = body;
      if (!paymentId) return NextResponse.json({ error: 'paymentId requerido' }, { status: 400 });

      const { data, error } = await supabaseAdmin
        .from('mp_payments')
        .update({
          confirmed_by_fletero_id: null,
          confirmed_by_fletero_name: null,
          confirmed_by_fletero_at: null
        })
        .eq('id', paymentId)
        .select()
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, payment: data });
    }

    if (action === 'link-order') {
      const { paymentId, orderId, orderCode, linkedBy, userRole } = body;
      if (!paymentId || !orderCode) {
        return NextResponse.json({ error: 'paymentId y orderCode son requeridos' }, { status: 400 });
      }

      const isFletero = userRole === 'fletero' || userRole === 'carrier';
      if (isFletero) {
        return NextResponse.json({ error: 'Los fleteros no tienen permisos para vincular pedidos' }, { status: 403 });
      }

      const cleanCode = String(orderCode).trim().toUpperCase();
      if (!cleanCode) {
        return NextResponse.json({ error: 'Ingresá un código o referencia para vincular' }, { status: 400 });
      }

      // La referencia sigue siendo libre, pero los avisos deben verse antes de guardar.
      // Escapar comodines evita confundir un texto libre con un código existente.
      let matchedOrderId: string | null = null;
      let exists: boolean | null = null;
      try {
        let lookup = supabaseAdmin.from('orders').select('id, legacy_code');
        lookup = orderId
          ? lookup.eq('id', orderId)
          : lookup.ilike('legacy_code', cleanCode.replace(/[\\%_]/g, '\\$&'));
        const { data: matchedOrder, error: lookupError } = await lookup.maybeSingle();
        if (!lookupError) {
          const matchedCode = matchedOrder?.legacy_code || (matchedOrder ? `ORD-${matchedOrder.id.substring(0, 6)}` : '');
          exists = Boolean(matchedOrder && matchedCode.trim().toUpperCase() === cleanCode);
          if (exists) matchedOrderId = matchedOrder!.id;
        }
      } catch (e) {
        console.warn('Error verificando código de pedido:', e);
      }
      const warnings = getMPOrderLinkWarnings(cleanCode, exists);
      if (warnings.length && body.confirmedWarningCode !== cleanCode) {
        return NextResponse.json({ success: false, requiresConfirmation: true, warnings, orderCode: cleanCode });
      }

      // Fetch existing payment to check for conflict
      const { data: existingPayment } = await supabaseAdmin
        .from('mp_payments')
        .select('id, order_code, linked_by, order_id')
        .eq('id', paymentId)
        .maybeSingle();

      const isAdminOrStaff = userRole === 'admin' || userRole === 'administracion';
      let finalCode = cleanCode;
      let finalLinkedBy = linkedBy || 'Usuario';
      const finalOrderId = matchedOrderId;

      // Conflict handling: If payment was already linked to a different code, and user is NOT admin/administracion
      if (existingPayment?.order_code && existingPayment.order_code !== cleanCode && !isAdminOrStaff) {
        finalCode = `${existingPayment.order_code} / ${cleanCode}`;
        finalLinkedBy = `${existingPayment.linked_by || 'Ventas/Logística'} | ${linkedBy || userRole}`;
      }

      const { data, error } = await supabaseAdmin
        .from('mp_payments')
        .update({
          order_id: finalOrderId,
          order_code: finalCode,
          linked_by: finalLinkedBy,
          linked_at: new Date().toISOString()
        })
        .eq('id', paymentId)
        .select()
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, payment: data });
    }

    if (action === 'unlink-order') {
      const { paymentId, userRole } = body;
      if (!paymentId) return NextResponse.json({ error: 'paymentId requerido' }, { status: 400 });

      const isFletero = userRole === 'fletero' || userRole === 'carrier';
      if (isFletero) {
        return NextResponse.json({ error: 'Los fleteros no tienen permisos para desvincular pedidos' }, { status: 403 });
      }

      const { data, error } = await supabaseAdmin
        .from('mp_payments')
        .update({
          order_id: null,
          order_code: null,
          linked_by: null,
          linked_at: null
        })
        .eq('id', paymentId)
        .select()
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, payment: data });
    }

    if (action === 'toggle-hide') {
      const { paymentId, isHidden, userRole } = body;
      if (!paymentId) return NextResponse.json({ error: 'paymentId requerido' }, { status: 400 });

      const isAdminOrStaff = userRole === 'admin' || userRole === 'administracion';
      if (!isAdminOrStaff) {
        return NextResponse.json({ error: 'Solo administración y admin pueden ocultar o desocultar transacciones' }, { status: 403 });
      }

      const { data, error } = await supabaseAdmin
        .from('mp_payments')
        .update({
          is_hidden: Boolean(isHidden)
        })
        .eq('id', paymentId)
        .select()
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, payment: data });
    }

    if (action === 'delete-payment') {
      const { paymentId, userRole } = body;
      if (!paymentId) return NextResponse.json({ error: 'paymentId requerido' }, { status: 400 });

      // ONLY full admin can delete! Administracion, Ventas, Logistica, Fleteros are blocked!
      if (userRole !== 'admin') {
        return NextResponse.json({ error: 'Solo el Administrador Principal (Admin) puede eliminar transacciones' }, { status: 403 });
      }

      const { data, error } = await supabaseAdmin
        .from('mp_payments')
        .delete()
        .eq('id', paymentId)
        .select('id')
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, message: 'Pago eliminado con éxito', id: data?.id });
    }

    if (action === 'update-account-color') {
      const { id, color } = body;
      if (!id || typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) {
        return NextResponse.json({ error: 'Cuenta o color inválido' }, { status: 400 });
      }

      const { data, error } = await supabaseAdmin
        .from('mp_accounts')
        .update({ color })
        .eq('id', id)
        .select('id, color')
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, data });
    }

    if (action === 'save-account') {
      const { id, name, alias, color } = body;
      if (!name) return NextResponse.json({ error: 'Nombre de cuenta requerido' }, { status: 400 });

      const accountId = id || `acc_${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
      const { data, error } = await supabaseAdmin
        .from('mp_accounts')
        .upsert({
          id: accountId,
          name: name.trim(),
          alias: (alias || name).trim(),
          color: color || '#0069ff',
          is_active: true
        }, { onConflict: 'id' })
        .select()
        .single();

      if (error) throw error;
      return NextResponse.json({ success: true, data });
    }

    if (action === 'delete-account') {
      const { id } = body;
      if (!id) return NextResponse.json({ error: 'id requerido' }, { status: 400 });

      // Reassign any payments pointing to this account to diegozono_mp
      await supabaseAdmin.from('mp_payments').update({
        account_id: 'diegozono_mp',
        account_name: 'diegozono.mp'
      }).eq('account_id', id);

      const { error } = await supabaseAdmin.from('mp_accounts').delete().eq('id', id);
      if (error) throw error;
      return NextResponse.json({ success: true });
    }

    if (action === 'simulate') {
      const { title, text, account } = body;
      const testTitle = title || 'Mercado Pago';
      const testText = text || 'Recibiste $ 15.000 de Juan Carlos Pérez';
      const testAccount = account || 'Cuenta MP3';

      const amountMatch = testText.match(/\$\s*([\d\.,]+)/);
      const rawAmount = amountMatch ? parseFloat(amountMatch[1].replace(/\./g, '').replace(',', '.')) : 15000;
      const hasDecimals = rawAmount % 1 !== 0;
      const formattedAmount = `$ ${rawAmount.toLocaleString('es-AR', {
        minimumFractionDigits: hasDecimals ? 2 : 0,
        maximumFractionDigits: 2
      })}`;

      let payerName = 'Juan Carlos Pérez';
      const deMatch = testText.match(/(?:de|recibiste de)\s+([^.]+)/i);
      if (deMatch && deMatch[1]) payerName = deMatch[1].trim();

      // Check if internal payer
      let isInternal = false;
      const { data: internalPayers } = await supabaseAdmin.from('mp_internal_payers').select('normalized_name');
      const normPayer = payerName.toLowerCase().trim();
      if (internalPayers && internalPayers.some(ip => normPayer.includes(ip.normalized_name) || ip.normalized_name.includes(normPayer))) {
        isInternal = true;
      }

      const paymentRecord = {
        id: `mp_sim_${Date.now()}`,
        account_id: testAccount.toLowerCase().replace(/\s+/g, '_'),
        account_name: testAccount,
        amount: rawAmount,
        formatted_amount: formattedAmount,
        payer_name: payerName,
        payment_type: testText.toLowerCase().includes('qr') ? 'QR' : testText.toLowerCase().includes('point') ? 'POINT' : 'TRANSFERENCIA',
        source: 'SIMULATION',
        received_at: new Date().toISOString(),
        raw_title: testTitle,
        raw_body: testText,
        is_verified: true,
        is_hidden: false,
        is_internal: isInternal
      };

      const { data, error } = await supabaseAdmin.from('mp_payments').insert(paymentRecord).select().single();
      if (error) throw error;

      return NextResponse.json({ success: true, payment: data });
    }

    if (action === 'purge-tests') {
      const { data, error } = await supabaseAdmin
        .from('mp_payments')
        .delete()
        .or('source.eq.SIMULATION,payer_name.ilike.%prueba%,payer_name.ilike.%test%')
        .select('id');

      if (error) throw error;
      return NextResponse.json({
        success: true,
        message: `Se eliminaron ${data ? data.length : 0} pagos de prueba`,
        deletedCount: data ? data.length : 0
      });
    }

    if (action === 'clear-all') {
      const { data, error } = await supabaseAdmin.from('mp_payments').delete().neq('id', 'non_existing').select('id');
      if (error) throw error;
      return NextResponse.json({ success: true, message: 'Todos los pagos fueron eliminados', count: data ? data.length : 0 });
    }

    if (action === 'save-account') {
      const { id, name, alias, color } = body;
      if (!name) return NextResponse.json({ error: 'Nombre de cuenta requerido' }, { status: 400 });

      const accId = id || `acc_${name.toLowerCase().replace(/\s+/g, '_')}`;
      const { data, error } = await supabaseAdmin.from('mp_accounts').upsert({
        id: accId,
        name,
        alias: alias || name,
        color: color || '#0069ff',
        is_active: true
      }).select().single();

      if (error) throw error;
      return NextResponse.json({ success: true, account: data });
    }

    return NextResponse.json({ error: 'Acción no soportada' }, { status: 400 });
  } catch (err: any) {
    console.error('[API Cobros MP Data POST Error]:', err);
    return NextResponse.json({ error: err.message || 'Error interno' }, { status: 500 });
  }
}
