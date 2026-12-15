import { NextResponse } from 'next/server';
import { requireFinanceAdmin } from '@/lib/financeAdminAccess';
import { costDatabase } from '@/lib/costs/server';
import { formatPeriodShort, validateMonth } from '@/lib/payroll';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^20[2-9]\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function fail(e: unknown) {
  const code = (e as { code?: string })?.code;
  const message =
    e instanceof Error
      ? e.message
      : code === 'PGRST205' || code === '42P01'
        ? 'Planificación de pagos no está habilitada en la base de datos.'
        : (e as { message?: string })?.message || 'No se pudo procesar el plan de pagos.';
  return reply({ error: message }, code === '42501' ? 403 : 400);
}

export async function GET(request: Request) {
  const denied = await requireFinanceAdmin(request);
  if (denied) return reply({ error: 'Solo administradores pueden consultar el plan de pagos.' }, denied.status);
  try {
    const month = validateMonth(new URL(request.url).searchParams.get('month'));
    const db = costDatabase();
    const prefix = `payroll:${month}:`;

    const [fundsRes, itemsRes] = await Promise.all([
      db
        .from('payment_planning_funds')
        .select('id,name,kind,currency')
        .eq('active', true)
        .eq('currency', 'ARS')
        .order('name'),
      db
        .from('payment_planning_items')
        .select(
          'id,fund_id,title,amount,closed_amount,scheduled_date,status,notes,employee_id,import_source_key,version,created_at',
        )
        .like('import_source_key', `${prefix}%`)
        .neq('status', 'cancelled')
        .order('scheduled_date', { ascending: true })
        .order('created_at', { ascending: true }),
    ]);

    if (fundsRes.error) throw fundsRes.error;
    if (itemsRes.error) throw itemsRes.error;

    const items = itemsRes.data ?? [];
    const itemIds = items.map((i) => i.id);
    const realizedByItem = new Map<string, number>();

    if (itemIds.length > 0) {
      const realRes = await db
        .from('payment_planning_realizations')
        .select('item_id,amount')
        .in('item_id', itemIds)
        .is('reversed_at', null);
      if (!realRes.error && Array.isArray(realRes.data)) {
        for (const r of realRes.data) {
          realizedByItem.set(r.item_id, (realizedByItem.get(r.item_id) ?? 0) + Number(r.amount || 0));
        }
      }
    }

    const fundMap = new Map((fundsRes.data ?? []).map((f) => [f.id, f]));
    const enriched = items.map((item) => {
      const fund = fundMap.get(item.fund_id);
      const realized = realizedByItem.get(item.id) ?? 0;
      const parts = String(item.import_source_key || '').split(':');
      const targetKey = parts[2] || item.employee_id || '';
      return {
        id: item.id,
        fund_id: item.fund_id,
        fund_name: fund?.name ?? 'Sin fondo',
        fund_kind: fund?.kind ?? 'other',
        title: item.title,
        amount: Number(item.amount || 0),
        realized_amount: realized,
        closed_amount: Number(item.closed_amount || 0),
        remaining_amount: Math.max(0, Number(item.amount || 0) - realized - Number(item.closed_amount || 0)),
        scheduled_date: item.scheduled_date || '',
        status: item.status,
        notes: item.notes || '',
        employee_id: item.employee_id,
        target_key: targetKey,
        version: item.version,
      };
    });

    return reply({ funds: fundsRes.data ?? [], items: enriched });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request) {
  const denied = await requireFinanceAdmin(request);
  if (denied) return reply({ error: 'Solo administradores pueden modificar el plan de pagos.' }, denied.status);
  try {
    const body = await request.json();
    const action = String(body?.action || '');
    const month = validateMonth(body?.month);
    const db = costDatabase();
    const auth = await db.auth.getUser(request.headers.get('authorization')!.replace(/^Bearer\s+/i, ''));
    if (auth.error || !auth.data.user) return reply({ error: 'La sesión venció.' }, 401);
    const actor = auth.data.user.id;

    if (action === 'create') {
      const { fund_id, target_key, target_name, employee_id, amount, scheduled_date, notes } = body;
      if (!UUID_RE.test(String(fund_id || ''))) throw Error('Elegí un fondo válido (Efectivo / Transferencia).');
      if (!DATE_RE.test(String(scheduled_date || ''))) throw Error('Elegí una fecha prevista válida.');
      const numAmount = Number(amount);
      if (!Number.isFinite(numAmount) || numAmount <= 0 || numAmount > 1e10)
        throw Error('Ingresá un importe mayor a cero.');
      const cleanName = String(target_name || '').trim();
      const cleanKey = String(target_key || '').trim();
      if (!cleanName || !cleanKey) throw Error('Seleccioná la persona o carga.');
      const cleanEmpId = employee_id && UUID_RE.test(String(employee_id)) ? String(employee_id) : null;
      const cleanNotes = String(notes || '').trim().slice(0, 500);
      const title = `Sueldo ${formatPeriodShort(month)} · ${cleanName}`.slice(0, 240);
      const importKey = `payroll:${month}:${cleanKey}:${crypto.randomUUID()}`;

      const ins = await db
        .from('payment_planning_items')
        .insert({
          fund_id,
          kind: 'expense',
          title,
          amount: Math.round(numAmount * 100) / 100,
          scheduled_date,
          due_date: scheduled_date,
          status: 'active',
          priority: 'normal',
          notes: cleanNotes,
          source: 'manual',
          employee_id: cleanEmpId,
          import_source_key: importKey,
          created_by: actor,
        })
        .select('id')
        .single();
      if (ins.error) throw ins.error;
      return reply({ id: ins.data.id });
    }

    if (action === 'update') {
      const { id, fund_id, amount, scheduled_date, notes } = body;
      if (!UUID_RE.test(String(id || ''))) throw Error('Orden inválida.');
      if (!UUID_RE.test(String(fund_id || ''))) throw Error('Fondo inválido.');
      if (!DATE_RE.test(String(scheduled_date || ''))) throw Error('Fecha prevista inválida.');
      const numAmount = Number(amount);
      if (!Number.isFinite(numAmount) || numAmount <= 0 || numAmount > 1e10)
        throw Error('Ingresá un importe válido.');

      const upd = await db
        .from('payment_planning_items')
        .update({
          fund_id,
          amount: Math.round(numAmount * 100) / 100,
          scheduled_date,
          due_date: scheduled_date,
          notes: String(notes || '').trim().slice(0, 500),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .like('import_source_key', `payroll:${month}:%`);
      if (upd.error) throw upd.error;
      return reply({ ok: true });
    }

    if (action === 'cancel') {
      const { id } = body;
      if (!UUID_RE.test(String(id || ''))) throw Error('Orden inválida.');
      const upd = await db
        .from('payment_planning_items')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('id', id)
        .like('import_source_key', `payroll:${month}:%`);
      if (upd.error) throw upd.error;
      return reply({ ok: true });
    }

    if (action === 'mark_paid') {
      const { id, effective_date, amount, notes } = body;
      if (!UUID_RE.test(String(id || ''))) throw Error('Orden inválida.');
      const { data: item, error: itemErr } = await db
        .from('payment_planning_items')
        .select('id,fund_id,amount,closed_amount,status')
        .eq('id', id)
        .like('import_source_key', `payroll:${month}:%`)
        .single();
      if (itemErr || !item) throw Error('No se encontró la orden planificada.');
      const payDate = DATE_RE.test(String(effective_date || ''))
        ? String(effective_date)
        : new Date().toISOString().slice(0, 10);
      const payAmount = Math.round(Number(amount || item.amount) * 100) / 100;
      if (!Number.isFinite(payAmount) || payAmount <= 0) throw Error('Importe inválido.');
      const ins = await db.from('payment_planning_realizations').insert({
        item_id: item.id,
        fund_id: item.fund_id,
        amount: payAmount,
        effective_date: payDate,
        notes: String(notes || 'Ejecutado desde Sueldos').slice(0, 500),
        created_by: actor,
      });
      if (ins.error) throw ins.error;
      return reply({ ok: true });
    }

    throw Error('Acción inválida.');
  } catch (e) {
    return fail(e);
  }
}
