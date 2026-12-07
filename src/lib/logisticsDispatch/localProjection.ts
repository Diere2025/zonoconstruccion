import { dispatchCostTerms, allocationLinks } from './settlementAccountingServer';
import { fetchSpreadsheetValues } from '@/lib/googleSheets';
import { orderMargin } from '@/lib/costs/dailyMargin';
import { centralInternalOrder } from './centralInternal';
import { splitOrderCodes } from '@/lib/orderSync';
import { calculateRealDispatchCosts } from './costs';
import { normalizeSettlementCarriers } from '@/lib/carrierIdentity';
import { dispatchDatabase, dispatchRows, prepareDispatchSync, readDispatches, dispatchDetail } from './server';

type DB = ReturnType<typeof dispatchDatabase>;

const ORDER_COLUMNS = 'id,legacy_code,customer_name,total_amount,status,payment_status,employee_withdrawal';
let cached: { key: string; at: number; value: Promise<any> } | undefined;

export const isLocalDispatchRequest = (request: Request) =>
  process.env.NODE_ENV === 'development' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname);

async function fetchOrdersForAttemptCodes(db: DB, rawCodes: string[]) {
  const codes = [...new Set(rawCodes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean))];
  if (!codes.length) return [];

  const exactChunks: Promise<any[]>[] = [];
  for (let offset = 0; offset < codes.length; offset += 150) {
    const chunk = codes.slice(offset, offset + 150);
    exactChunks.push(
      dispatchRows(db.from('orders').select(ORDER_COLUMNS).in('legacy_code', chunk).order('id'))
    );
  }

  // Compound legacy_code rows (e.g. "CODE1 / CODE2") are very rare (~50 total),
  // so fetching only compound rows avoids scanning the entire orders table.
  const slashPromise = dispatchRows(
    db.from('orders').select(ORDER_COLUMNS).ilike('legacy_code', '%/%').order('id')
  );
  const commaPromise = dispatchRows(
    db.from('orders').select(ORDER_COLUMNS).ilike('legacy_code', '%,%').order('id')
  );

  const [slashRows, commaRows, ...exactBatches] = await Promise.all([
    slashPromise,
    commaPromise,
    ...exactChunks,
  ]);
  const byId = new Map<string, any>();
  for (const row of slashRows) byId.set(row.id, row);
  for (const row of commaRows) byId.set(row.id, row);
  for (const batch of exactBatches) {
    for (const row of batch) byId.set(row.id, row);
  }
  return [...byId.values()];
}

async function fetchOrderDiagnostics(db: DB, orders: any[]) {
  const realOrders = orders.filter((o) => o?.id && !String(o.id).startsWith('central:'));
  if (!realOrders.length) return [];
  const ids = [...new Set(realOrders.map((o) => o.id))];
  const deliveryChunks: Promise<any[]>[] = [];
  for (let offset = 0; offset < ids.length; offset += 150) {
    const chunk = ids.slice(offset, offset + 150);
    deliveryChunks.push(
      dispatchRows(
        db
          .from('deliveries')
          .select('order_id,status,delivery_date,real_delivery_date')
          .in('order_id', chunk)
          .order('id')
      )
    );
  }
  const deliveryBatches = await Promise.all(deliveryChunks);
  const byOrder = new Map<string, any[]>();
  for (const batch of deliveryBatches) {
    for (const d of batch) {
      byOrder.set(d.order_id, [...(byOrder.get(d.order_id) || []), d]);
    }
  }
  return realOrders.map((o) => ({
    id: o.id,
    orderStatus: o.status || null,
    employeeWithdrawal: Boolean(o.employee_withdrawal),
    deliveries: byOrder.get(o.id) || [],
  }));
}

async function load(db: DB, from: string, to: string, refresh = false) {
  const key = from + '|' + to;
  if (!refresh && cached?.key === key && Date.now() - cached.at < 60000) return cached.value;

  const value = (async () => {
    const prepared = await prepareDispatchSync(db, from, to);
    const attemptCodes = prepared.payload.attempts.map((a: any) => a.orderCode);
    const [current, orders, catalog] = await Promise.all([
      readDispatches(db, from, to),
      fetchOrdersForAttemptCodes(db, attemptCodes),
      dispatchRows(db.from('carriers').select('id,name,is_active').order('id')),
    ]);
    const orderDiagnostics = await fetchOrderDiagnostics(db, orders);

    const index = new Map<string, any[]>();
    for (const o of orders) {
      for (const code of splitOrderCodes(o.legacy_code)) {
        index.set(code, [...(index.get(code) || []), o]);
      }
    }

    const lkCandidates = index.get('LK01606') || [];
    const originalLK = lkCandidates.find((o: any) => o.id === '733ed5c8-2862-44fe-a5a5-0d953b0fe4c8');
    if (originalLK) index.set('LK01606', [originalLK]);

    const supplementalOrders: any[] = [];
    if (prepared.payload.attempts.some((a: any) => a.orderCode === 'RMRH00153') && !index.has('RMRH00153')) {
      const centralId = '1nz545_xNUgdI2LMAGIDCjh6Qs8-vUDHdynzj7jU2wm0';
      const codes = await fetchSpreadsheetValues(centralId, "'Central pedidos'!B1:B50000");
      const positions = codes
        .map((r: any, i: number) => (String(r[0] || '').trim().toUpperCase() === 'RMRH00153' ? i + 1 : 0))
        .filter(Boolean);
      if (positions.length === 1) {
        const [headers, rows] = await Promise.all([
          fetchSpreadsheetValues(centralId, "'Central pedidos'!A1:CB1"),
          fetchSpreadsheetValues(centralId, "'Central pedidos'!A" + positions[0] + ':CB' + positions[0]),
        ]);
        const recovered = centralInternalOrder(headers[0], rows[0], 'RMRH00153', positions[0]);
        index.set('RMRH00153', [recovered]);
        supplementalOrders.push(recovered);
      }
    }

    const unclosedWithdrawalIds = orderDiagnostics
      .filter((d: any) => {
        if (!d.employeeWithdrawal) return false;
        const st = String(d.orderStatus || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (st.includes('cancelad') || st.includes('anulad')) return false;
        return !(d.deliveries || []).some((del: any) => String(del.status || '').toLowerCase() === 'entregado' && del.real_delivery_date);
      })
      .map((d: any) => d.id);

    const additionalMargins: any[] = [];
    if (supplementalOrders.length || unclosedWithdrawalIds.length) {
      const [state, withdrawalOrders] = await Promise.all([
        db.from('cost_system_state').select('payload').eq('id', true).single(),
        unclosedWithdrawalIds.length
          ? dispatchRows(
              db
                .from('orders')
                .select('id,legacy_code,total_amount,totals,status,order_items(product_id,product_name,quantity,unit_price,subtotal,historical_unit_cost)')
                .in('id', unclosedWithdrawalIds)
                .order('id')
            )
          : Promise.resolve([]),
      ]);
      if (state.error) throw state.error;
      const currentCatalog = state.data.payload.current || [];
      for (const o of supplementalOrders) {
        const dates = [
          ...new Set(
            prepared.payload.attempts
              .filter((a: any) => a.orderCode === o.legacy_code && a.executed && a.status.includes('Entregado'))
              .map((a: any) => a.date)
          ),
        ];
        if (dates.length === 1) {
          additionalMargins.push({
            ...orderMargin(o, dates[0], currentCatalog, 'historical'),
            source: 'Central · pedido interno',
          });
        }
      }
      for (const o of withdrawalOrders) {
        const codes = new Set(splitOrderCodes(o.legacy_code));
        const dates = [
          ...new Set(
            prepared.payload.attempts
              .filter((a: any) => codes.has(String(a.orderCode || '').trim().toUpperCase()) && a.executed && /entregado/i.test(String(a.status || '')))
              .map((a: any) => a.date)
          ),
        ];
        if (dates.length === 1) {
          additionalMargins.push({
            ...orderMargin(o, dates[0], currentCatalog, 'historical'),
            source: 'Retiro de empleado · entregado en planilla',
          });
        }
      }
    }

    const feeRows = prepared.payload.movements.filter(
      (m: any) => m.code.startsWith('LOG_REC_') && m.type === 'egreso' && m.category === 'Servicio de Flete'
    );
    const txIds = [
      ...new Set(
        prepared.payload.movementLinks
          .filter((l: any) => feeRows.some((m: any) => m.row === l.sourceRow))
          .map((l: any) => l.transactionId)
      ),
    ];
    const [txs, reversalIds] = txIds.length
      ? await Promise.all([
          dispatchRows(
            db
              .from('cash_transactions')
              .select('id,movement_code,type,amount,currency,concept,created_at,category,sub_category,reversal_of_transaction_id,financial_accounts(name)')
              .in('id', txIds)
              .order('id')
          ),
          dispatchRows(
            db
              .from('cash_transactions')
              .select('reversal_of_transaction_id')
              .in('reversal_of_transaction_id', txIds)
              .order('id')
          ),
        ])
      : [[], []];
    const reversed = new Set<string>(reversalIds.map((r: any) => r.reversal_of_transaction_id));

    const dispatches = normalizeSettlementCarriers(
      prepared.payload.dispatches.map((d: any) => ({
        ...d,
        delivery_date: d.date,
        carrier_name: d.carrierName,
        id: current.dispatches.find((c: any) => c.code === d.code)?.id || 'source:' + d.code,
      })),
      catalog
    );

    const sourceMovements = feeRows.map((m: any) => {
      const d = dispatches.find((item: any) => item.code === m.code);
      const link = prepared.payload.movementLinks.find((l: any) => l.sourceRow === m.row && l.code === m.code);
      const tx = txs.find((t: any) => t.id === link?.transactionId);
      return {
        dispatch_id: d?.id,
        transaction_id: tx?.id || 'source:cash:' + m.row,
        cash_transactions: tx || {
          id: 'source:cash:' + m.row,
          movement_code: 'Caja · fila ' + m.row,
          type: m.type,
          amount: m.amount,
          currency: 'ARS',
          concept: m.concept,
          category: 'Servicio de Flete',
          created_at: m.date + 'T12:00:00-03:00',
          financial_accounts: { name: m.account },
          source_only: true,
          source_date: m.date,
        },
      };
    });

    const persistedDispatchIds = dispatches
      .map((d: any) => d.id)
      .filter((id: string) => !id.startsWith('source:'));

    const [effectiveMovements, costTerms] = await Promise.all([
      allocationLinks(
        db,
        sourceMovements,
        persistedDispatchIds,
        'id,movement_code,type,amount,currency,concept,created_at,category,sub_category,reversal_of_transaction_id,financial_accounts(name)'
      ),
      dispatchCostTerms(db, persistedDispatchIds),
    ]);

    const allocationIds = [
      ...new Set(
        effectiveMovements
          .filter((m: any) => m.allocated_amount !== undefined)
          .map((m: any) => m.transaction_id)
      ),
    ];
    if (allocationIds.length) {
      const reversals = await dispatchRows(
        db
          .from('cash_transactions')
          .select('reversal_of_transaction_id')
          .in('reversal_of_transaction_id', allocationIds)
          .order('id')
      );
      reversals.forEach((r: any) => reversed.add(r.reversal_of_transaction_id));
    }

    const details = new Map<string, any>();
    for (const d of dispatches) {
      const attempts = prepared.payload.attempts
        .filter((a: any) => a.code === d.code)
        .map((a: any) => {
          const matches = index.get(a.orderCode) || [];
          const order = matches.length === 1 ? matches[0] : null;
          return {
            id: d.code + '|' + a.orderCode,
            order_code: a.orderCode,
            order_id: order?.id || null,
            orders: order,
            outcome: a.status,
            executed: a.executed && !d.data.notDeparted,
            source_rows: a.sourceRows,
          };
        });
      const movements = effectiveMovements.filter((m: any) => m.dispatch_id === d.id);
      const realCosts = calculateRealDispatchCosts(
        attempts,
        movements,
        reversed,
        costTerms.find((t) => t.dispatch_id === d.id)
      );
      details.set(d.code, {
        dispatch: d,
        attempts,
        feeMovements: movements,
        realCosts: {
          ...realCosts,
          ...(realCosts.status === 'missing' && (d.data.notDeparted || d.data.zone === 'Depósito')
            ? {
                status: 'not_applicable',
                notApplicableReason: d.data.notDeparted
                  ? 'Salida no realizada: no corresponde asignar costo de entrega.'
                  : 'Registro de depósito: no requiere pago de flete.',
              }
            : {}),
          localSource: true,
          notImportedPaymentCount: movements.filter((m: any) => m.cash_transactions.source_only).length,
        },
      });
    }

    return {
      prepared,
      current,
      details,
      additionalMargins,
      orderDiagnostics,
      dispatches: dispatches.map((d: any) => {
        const local = details.get(d.code);
        const original = current.dispatches.find((c: any) => c.code === d.code);
        const { payments, ...realCosts } = local.realCosts;
        return {
          ...d,
          realCosts,
          attemptCount: local.attempts.filter((a: any) => a.executed).length,
          excludedAttempts: local.attempts.filter((a: any) => !a.executed).length,
          missingOrders: local.attempts.filter((a: any) => a.executed && !a.order_id).length,
          settlementCount: original?.settlementCount || 0,
          movementCount: local.feeMovements.length,
        };
      }),
    };
  })();

  cached = { key, at: Date.now(), value };
  try {
    return await value;
  } catch (e) {
    cached = undefined;
    throw e;
  }
}

export async function localDispatchRead(
  db: DB,
  from: string,
  to: string,
  code?: string,
  refresh = false
) {
  const local = await load(db, from, to, refresh);
  if (!code) {
    return {
      dispatches: local.dispatches,
      additionalMargins: local.additionalMargins,
      orderDiagnostics: local.orderDiagnostics,
      issues: local.prepared.payload.issues,
      localProjection: process.env.NODE_ENV === 'development',
      sourceProjection: true,
      from,
      to,
    };
  }

  const detail = local.details.get(code);
  if (!detail) {
    // Allow direct deep-links (?delivery=LOG_REC_...) to open persisted dispatches outside [from, to].
    try {
      return await dispatchDetail(db, code);
    } catch {
      throw Object.assign(new Error('Salida fuera del período seleccionado.'), { status: 404 });
    }
  }

  let original: any = { settlements: [], movements: [], routes: [], verifiedDigitalPayments: [] };
  if (local.current.dispatches.some((d: any) => d.code === code)) {
    original = await dispatchDetail(db, code);
  }
  const sourceSettlements = new Map(local.prepared.payload.settlements.map((s: any) => [s.code, s.dispatchCode]));
  const settlements = original.settlements.filter((l: any) => {
    const s = Array.isArray(l.treasury_settlements) ? l.treasury_settlements[0] : l.treasury_settlements;
    return !sourceSettlements.has(s.code) || sourceSettlements.get(s.code) === code;
  });
  const others = original.movements.filter((l: any) => {
    const t = Array.isArray(l.cash_transactions) ? l.cash_transactions[0] : l.cash_transactions;
    return t?.category !== 'Servicio de Flete' && t?.sub_category !== 'Servicio de Flete';
  });
  return {
    ...original,
    ...detail,
    settlements,
    movements: [...others, ...detail.feeMovements],
    localProjection: process.env.NODE_ENV === 'development',
    sourceProjection: true,
  };
}

export async function refreshLocalDispatch(db: DB, from: string, to: string) {
  const local = await load(db, from, to, true);
  return {
    summary: {
      ...local.prepared.summary,
      movements: local.dispatches.reduce((n: number, d: any) => n + d.movementCount, 0),
    },
    localProjection: process.env.NODE_ENV === 'development',
    sourceProjection: true,
  };
}
