import { NextResponse } from 'next/server';
import { requireFinanceAdmin } from '@/lib/financeAdminAccess';
import { costDatabase } from '@/lib/costs/server';
import {
  accruals,
  validateMonth,
  validateLines,
  type Line,
  type Person,
  type Payment,
  type WithdrawalInstallment,
} from '@/lib/payroll';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';
type Db = ReturnType<typeof costDatabase>;

const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

function fail(e: unknown) {
  const code = (e as { code?: string })?.code;
  const message =
    e instanceof Error
      ? e.message
      : code === 'P0001' || code === '40001'
        ? (e as { message: string }).message
        : code === 'PGRST205' || code === '42P01'
          ? 'Falta instalar el módulo de sueldos en la base de datos.'
          : code === '23505'
            ? 'Ese pago ya está vinculado. Actualizá el período.'
            : 'No se pudo procesar la liquidación.';
  return reply({ error: message }, code === '40001' || code === '23505' ? 409 : code === '42501' ? 403 : 400);
}

async function roster(db: Db): Promise<Person[]> {
  const [employees, temporary] = await Promise.all([
    db.from('employees').select('id,full_name,base_salary,is_active,role,cuit').eq('is_active', true).order('full_name'),
    db.from('financial_people').select('employee_id').contains('kinds', ['temporary']).eq('is_active', true),
  ]);
  if (employees.error || temporary.error) throw employees.error || temporary.error;
  const ids = new Set((temporary.data ?? []).map((p: { employee_id: string | null }) => p.employee_id));
  return (employees.data ?? []).map((p) => ({ ...p, temporary: ids.has(p.id) }));
}

function shiftMonth(month: string, delta: number): string {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

async function payments(db: Db, month: string, other: string): Promise<Payment[]> {
  const nextMonth = shiftMonth(month, 1);
  const extraCashMonths = [...new Set([nextMonth, other].filter((m) => m !== month))];
  const rows: Payment[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = db
      .from('payroll_payments')
      .select('id,code,day,concept,amount,employee_id,payroll,kind,period,target,manual,category');
    const orParts = [
      'month.eq.' + month,
      ...extraCashMonths.map(
        (m) => 'and(month.eq.' + m + ',period.is.null,target.is.null,manual.eq.false)',
      ),
    ];
    query = query.or(orParts.join(','));
    const result = await query
      .order('day', { ascending: false })
      .order('id')
      .range(offset, offset + 499);
    if (result.error) throw result.error;
    rows.push(...(result.data ?? []));
    if ((result.data ?? []).length < 500) break;
  }

  if (rows.length > 0) {
    try {
      const accountById = new Map<string, string>();
      for (let i = 0; i < rows.length; i += 200) {
        const ids = rows.slice(i, i + 200).map((r) => r.id);
        const txQuery = await db
          .from('cash_transactions')
          .select('id,financial_accounts(name)')
          .in('id', ids);
        if (!txQuery.error && Array.isArray(txQuery.data)) {
          for (const tx of txQuery.data as Array<{
            id: string;
            financial_accounts?: { name?: string | null } | Array<{ name?: string | null }> | null;
          }>) {
            const acc = Array.isArray(tx.financial_accounts)
              ? tx.financial_accounts[0]
              : tx.financial_accounts;
            if (acc?.name) accountById.set(tx.id, acc.name);
          }
        }
      }
      for (const row of rows) {
        row.account_name = accountById.get(row.id) ?? null;
      }
    } catch {
      // Optional enrichment; keep payments working even if join fails.
    }
  }
  return rows;
}

async function loadWithdrawals(db: Db, month: string): Promise<WithdrawalInstallment[]> {
  try {
    const [year, m] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
    const start = `${month}-01`;
    const end = `${month}-${String(lastDay).padStart(2, '0')}`;
    const res = await db
      .from('employee_withdrawal_installments')
      .select(
        'order_id,number,cadence,period_start,period_end,expected_on,amount,applied_at,employee_withdrawals!inner(employee_id,state,orders!inner(legacy_code))',
      )
      .gte('expected_on', start)
      .lte('expected_on', end)
      .order('expected_on', { ascending: true });
    if (res.error || !Array.isArray(res.data)) return [];
    const items: WithdrawalInstallment[] = [];
    for (const row of res.data as Array<Record<string, unknown>>) {
      const ew = (Array.isArray(row.employee_withdrawals)
        ? row.employee_withdrawals[0]
        : row.employee_withdrawals) as Record<string, unknown> | undefined;
      if (!ew || ew.state !== 'approved') continue;
      const ord = (Array.isArray(ew.orders) ? ew.orders[0] : ew.orders) as Record<string, unknown> | undefined;
      items.push({
        order_id: String(row.order_id ?? ''),
        order_code: String(ord?.legacy_code ?? ''),
        employee_id: String(ew.employee_id ?? ''),
        number: Number(row.number ?? 1),
        cadence: String(row.cadence ?? 'monthly'),
        period_start: String(row.period_start ?? ''),
        period_end: String(row.period_end ?? ''),
        expected_on: String(row.expected_on ?? ''),
        amount: Number(row.amount ?? 0),
        applied_at: row.applied_at ? String(row.applied_at) : null,
      });
    }
    return items;
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  const denied = await requireFinanceAdmin(request);
  if (denied) return reply({ error: 'Solo administradores pueden consultar sueldos.' }, denied.status);
  try {
    const params = new URL(request.url).searchParams,
      month = validateMonth(params.get('month'));
    const other = validateMonth(params.get('cash') || month);
    const db = costDatabase();
    const previousDate = new Date(month + '-01T00:00:00Z');
    previousDate.setUTCMonth(previousDate.getUTCMonth() - 1);
    const previous = previousDate.toISOString().slice(0, 7);

    const [months, recentRes, people, movements, links, withdrawals] = await Promise.all([
      db.from('payroll_months').select('month,lines,closed,version').in('month', [month, previous]),
      db
        .from('payroll_months')
        .select('month,lines')
        .lt('month', month)
        .order('month', { ascending: false })
        .limit(6),
      roster(db),
      payments(db, month, other),
      db.from('payroll_links').select('transaction_id,target').eq('month', month),
      loadWithdrawals(db, month),
    ]);
    if (months.error || links.error) throw months.error || links.error;

    const current = (months.data ?? []).find((m: { month: string }) => m.month === month);
    const previousLines: Line[] = (months.data ?? []).find((m: { month: string }) => m.month === previous)?.lines ?? [];

    const recentProfiles: Record<string, Line> = {};
    if (!recentRes.error && Array.isArray(recentRes.data)) {
      for (const m of recentRes.data as Array<{ month: string; lines: Line[] }>) {
        if (!Array.isArray(m.lines)) continue;
        for (const line of m.lines) {
          if (line.kind === 'Mensual' && !recentProfiles[line.key]) {
            recentProfiles[line.key] = line;
          }
        }
      }
    }

    const stale = (links.data ?? []).filter(
      (l: { transaction_id: string; target: string }) =>
        !movements.some((m) => m.manual && m.id === l.transaction_id && m.target === l.target),
    );
    return reply({
      lines: current?.lines ?? [],
      version: current?.version ?? 0,
      closed: !!current?.closed,
      previous: previousLines,
      recentProfiles,
      people,
      payments: movements,
      withdrawals,
      stale,
    });
  } catch (e) {
    return fail(e);
  }
}

export async function PUT(request: Request) {
  const denied = await requireFinanceAdmin(request);
  if (denied) return reply({ error: 'Solo administradores pueden modificar sueldos.' }, denied.status);
  try {
    const { month: input, action, version, lines, id, target, amount } = await request.json();
    const month = validateMonth(input);
    if (
      !Number.isSafeInteger(version) ||
      version < 0 ||
      !['save', 'close', 'reopen', 'link', 'unlink'].includes(action)
    )
      throw Error('Operación inválida.');
    const db = costDatabase();
    const auth = await db.auth.getUser(request.headers.get('authorization')!.replace(/^Bearer\s+/i, ''));
    if (auth.error || !auth.data.user) return reply({ error: 'La sesión venció.' }, 401);
    let payload = {};
    if (action === 'save' || action === 'close') {
      const [people, existing] = await Promise.all([
        roster(db),
        db.from('payroll_months').select('lines').eq('month', month).maybeSingle(),
      ]);
      if (existing.error) throw existing.error;
      const validated = validateLines(lines, people, existing.data?.lines ?? [], action === 'close');
      payload = { lines: validated, costs: accruals(validated) };
    } else if (action !== 'reopen') {
      if (
        typeof id !== 'string' ||
        !/^([\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12})$/i.test(id) ||
        (action === 'link' &&
          (typeof target !== 'string' || !target || !Number.isFinite(amount) || amount <= 0))
      )
        throw Error('Revisá el movimiento y la liquidación.');
      payload = { id, target, amount };
    }
    const result = await db.rpc('save_payroll_month', {
      p_actor: auth.data.user.id,
      p_month: month,
      p_version: version,
      p_action: action,
      p_payload: payload,
    });
    if (result.error) throw result.error;
    return reply({ version: result.data });
  } catch (e) {
    return fail(e);
  }
}
