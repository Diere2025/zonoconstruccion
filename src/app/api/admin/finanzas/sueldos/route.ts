import { NextResponse } from 'next/server';
import { requireFinanceAdmin } from '@/lib/financeAdminAccess';
import { costDatabase } from '@/lib/costs/server';
import { accruals, validateMonth, validateLines, type Person, type Payment } from '@/lib/payroll';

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
    db.from('employees').select('id,full_name,base_salary,is_active').eq('is_active', true).order('full_name'),
    db.from('financial_people').select('employee_id').contains('kinds', ['temporary']).eq('is_active', true),
  ]);
  if (employees.error || temporary.error) throw employees.error || temporary.error;
  const ids = new Set(temporary.data.map((p) => p.employee_id));
  return employees.data.map((p) => ({ ...p, temporary: ids.has(p.id) }));
}
async function payments(db: Db, month: string, other: string) {
  const rows: Payment[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = db
      .from('payroll_payments')
      .select('id,code,day,concept,amount,employee_id,payroll,kind,period,target,manual');
    query =
      other === month
        ? query.eq('month', month)
        : query.or(
            'month.eq.' + month + ',and(month.eq.' + other + ',period.is.null,target.is.null,manual.eq.false)',
          );
    const result = await query
      .order('day', { ascending: false })
      .order('id')
      .range(offset, offset + 499);
    if (result.error) throw result.error;
    rows.push(...result.data);
    if (result.data.length < 500) return rows;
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
    const [months, people, movements, links] = await Promise.all([
      db.from('payroll_months').select('month,lines,closed,version').in('month', [month, previous]),
      roster(db),
      payments(db, month, other),
      db.from('payroll_links').select('transaction_id,target').eq('month', month),
    ]);
    if (months.error || links.error) throw months.error || links.error;
    const current = months.data.find((m) => m.month === month);
    const stale = links.data.filter(
      (l) => !movements.some((m) => m.manual && m.id === l.transaction_id && m.target === l.target),
    );
    return reply({
      lines: current?.lines ?? [],
      version: current?.version ?? 0,
      closed: !!current?.closed,
      previous: months.data.find((m) => m.month === previous)?.lines ?? [],
      people,
      payments: movements,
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
