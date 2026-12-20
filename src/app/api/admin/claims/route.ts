export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { appendClaimToGoogleSheet } from '@/lib/googleSheets';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

async function authorizeClaimsUser(req: Request): Promise<{ ok: true; userId: string } | { ok: false; response: NextResponse }> {
  const auth = req.headers.get('authorization') || '';
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!token) {
    return { ok: false, response: NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 }) };
  }
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Sesión inválida o expirada.' }, { status: 401 }) };
  }
  const { data: seller } = await supabaseAdmin
    .from('sellers')
    .select('id, role, roles, is_active')
    .eq('id', authData.user.id)
    .maybeSingle();

  if (!seller || seller.is_active === false) {
    return { ok: false, response: NextResponse.json({ error: 'Usuario sin acceso autorizado.' }, { status: 403 }) };
  }
  return { ok: true, userId: authData.user.id };
}

function argentinaTodayISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

async function generateNextClaimCode(): Promise<string> {
  const { data } = await supabaseAdmin
    .from('customer_claims')
    .select('claim_code')
    .ilike('claim_code', 'REC%')
    .order('created_at', { ascending: false })
    .limit(500);

  let maxNum = 0;
  for (const row of data || []) {
    const m = String(row.claim_code || '').toUpperCase().match(/^REC(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `REC${String(maxNum + 1).padStart(4, '0')}`;
}

export async function GET(req: Request) {
  const auth = await authorizeClaimsUser(req);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const search = (url.searchParams.get('search') || '').trim();
    const limit = Math.min(500, Math.max(10, Number(url.searchParams.get('limit') || 200)));

    let query = supabaseAdmin
      .from('customer_claims')
      .select('*')
      .order('claim_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(limit);

    if (search) {
      query = query.or(`claim_code.ilike.%${search}%,order_code.ilike.%${search}%,customer_name.ilike.%${search}%,detail.ilike.%${search}%`);
    }

    const { data, error } = await query;
    if (error) throw error;

    return NextResponse.json({ success: true, claims: data || [] });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error al consultar reclamos.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await authorizeClaimsUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const claimCode = String(body?.claimCode || '').trim().toUpperCase() || (await generateNextClaimCode());
    const orderCode = String(body?.orderCode || '').trim().toUpperCase();
    const claimDate = String(body?.claimDate || argentinaTodayISO()).trim();
    const customerName = String(body?.customerName || '').trim();
    const detail = String(body?.detail || '').trim();
    const productType = String(body?.productType || '').trim();

    if (!customerName && !orderCode) {
      return NextResponse.json({ error: 'Indicá al menos el cliente o el código de pedido.' }, { status: 400 });
    }

    const groupMessage = String(body?.groupMessage || '').trim() ||
      `⚠️RECLAMO ${claimCode}\n➡️Cliente: ${customerName}\n➡️Código de Pedido: ${orderCode}\n➡️Producto: ${productType}\n➡️Detalle de Falla: ${detail}`;

    const record = {
      claim_code: claimCode,
      order_code: orderCode,
      claim_date: /^\d{4}-\d{2}-\d{2}$/.test(claimDate) ? claimDate : argentinaTodayISO(),
      delivery_date: /^\d{4}-\d{2}-\d{2}$/.test(String(body?.deliveryDate || '')) ? String(body.deliveryDate) : null,
      order_date: /^\d{4}-\d{2}-\d{2}$/.test(String(body?.orderDate || '')) ? String(body.orderDate) : null,
      deadline_date: /^\d{4}-\d{2}-\d{2}$/.test(String(body?.deadlineDate || '')) ? String(body.deadlineDate) : null,
      customer_name: customerName,
      phone: String(body?.phone || '').trim(),
      phone2: String(body?.phone2 || '').trim(),
      email: String(body?.email || '').trim(),
      detail,
      group_message: groupMessage,
      sale_origin: String(body?.saleOrigin || '').trim(),
      seller_name: String(body?.sellerName || '').trim(),
      status: String(body?.status || 'Pendiente').trim(),
      locality: String(body?.locality || '').trim(),
      address: String(body?.address || '').trim(),
      maps_link: String(body?.mapsLink || '').trim(),
      product_type: productType,
      payment_method: String(body?.paymentMethod || '').trim(),
      dni_cuit: String(body?.dniCuit || '').trim(),
      payment_status: String(body?.paymentStatus || '').trim(),
      source: 'erp' as const,
      created_by: auth.userId,
    };

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from('customer_claims')
      .insert(record)
      .select('*')
      .single();

    if (insErr || !inserted) {
      throw new Error(insErr?.message || 'No se pudo registrar el reclamo en el ERP.');
    }

    const sheetSync = await appendClaimToGoogleSheet({
      claimCode: inserted.claim_code,
      groupMessage: inserted.group_message,
      claimDate: inserted.claim_date,
      orderCode: inserted.order_code,
      deliveryDate: inserted.delivery_date,
      orderDate: inserted.order_date,
      deadlineDate: inserted.deadline_date,
      customerName: inserted.customer_name,
      phone: inserted.phone,
      phone2: inserted.phone2,
      email: inserted.email,
      detail: inserted.detail,
      saleOrigin: inserted.sale_origin,
      sellerName: inserted.seller_name,
      status: inserted.status,
      locality: inserted.locality,
      address: inserted.address,
      mapsLink: inserted.maps_link,
      productType: inserted.product_type,
      paymentMethod: inserted.payment_method,
      dniCuit: inserted.dni_cuit,
      paymentStatus: inserted.payment_status,
    });

    await supabaseAdmin
      .from('customer_claims')
      .update({
        sheet_row_number: sheetSync.rowNumber ?? null,
        sheet_synced_at: sheetSync.success ? new Date().toISOString() : null,
        sheet_sync_error: sheetSync.success ? null : (sheetSync.message || 'Error al respaldar en Sheets'),
        updated_at: new Date().toISOString(),
      })
      .eq('id', inserted.id);

    return NextResponse.json({ success: true, claim: inserted, sheetSync });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error al crear reclamo.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await authorizeClaimsUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const id = String(body?.id || '').trim();
    if (!id) return NextResponse.json({ error: 'ID de reclamo requerido.' }, { status: 400 });

    const { data: existing, error: readErr } = await supabaseAdmin
      .from('customer_claims')
      .select('*')
      .eq('id', id)
      .single();

    if (readErr || !existing) {
      return NextResponse.json({ error: 'Reclamo no encontrado.' }, { status: 404 });
    }

    if (body?.retrySheetSync === true && !existing.sheet_synced_at) {
      const sheetSync = await appendClaimToGoogleSheet({
        claimCode: existing.claim_code,
        groupMessage: existing.group_message,
        claimDate: existing.claim_date,
        orderCode: existing.order_code,
        deliveryDate: existing.delivery_date,
        orderDate: existing.order_date,
        deadlineDate: existing.deadline_date,
        customerName: existing.customer_name,
        phone: existing.phone,
        phone2: existing.phone2,
        email: existing.email,
        detail: existing.detail,
        saleOrigin: existing.sale_origin,
        sellerName: existing.seller_name,
        status: existing.status,
        locality: existing.locality,
        address: existing.address,
        mapsLink: existing.maps_link,
        productType: existing.product_type,
        paymentMethod: existing.payment_method,
        dniCuit: existing.dni_cuit,
        paymentStatus: existing.payment_status,
      });

      await supabaseAdmin
        .from('customer_claims')
        .update({
          sheet_row_number: sheetSync.rowNumber ?? null,
          sheet_synced_at: sheetSync.success ? new Date().toISOString() : null,
          sheet_sync_error: sheetSync.success ? null : (sheetSync.message || 'Error al reintentar respaldo'),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);

      return NextResponse.json({ success: sheetSync.success, sheetSync });
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body?.status === 'string') patch.status = body.status.trim();
    if (typeof body?.detail === 'string') patch.detail = body.detail.trim();

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('customer_claims')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (updErr) throw updErr;
    return NextResponse.json({ success: true, claim: updated });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error al actualizar reclamo.' }, { status: 500 });
  }
}
