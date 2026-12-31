import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireFinanceAdmin } from '@/lib/financeAdminAccess';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

type DolarApiOfficial = {
  compra?: number;
  venta?: number;
  casa?: string;
  nombre?: string;
  fechaActualizacion?: string;
};

export async function GET(request: Request) {
  const denied = await requireFinanceAdmin(request, 'supplier-accounts');
  if (denied) {
    return NextResponse.json({ error: denied.error }, { status: denied.status });
  }

  let venta: number | null = null;
  let compra: number | null = null;
  let updatedAt: string | null = null;
  let source = 'BNA Venta';
  let live = false;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch('https://dolarapi.com/v1/dolares/oficial', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as DolarApiOfficial;
      if (Number.isFinite(data?.venta) && Number(data.venta) > 0) {
        venta = Number(data.venta);
        compra = Number.isFinite(data?.compra) ? Number(data.compra) : null;
        updatedAt = typeof data.fechaActualizacion === 'string' ? data.fechaActualizacion : null;
        source = 'BNA Venta';
        live = true;
      }
    }
  } catch {
    // Fallback below
  }

  if (venta === null) {
    try {
      const db = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false } },
      );
      const { data } = await db
        .from('site_settings')
        .select('usd_exchange_rate, updated_at')
        .limit(1)
        .maybeSingle();
      if (data && Number(data.usd_exchange_rate) > 0) {
        venta = Number(data.usd_exchange_rate);
        updatedAt = data.updated_at || null;
        source = 'Referencia ERP (sin conexión BNA)';
      }
    } catch {
      // Ignore fallback error
    }
  }

  if (venta === null) {
    return NextResponse.json(
      { error: 'No se pudo obtener la cotización BNA Venta automáticamente. Ingresala manualmente.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(
    { venta, compra, source, updatedAt, live },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
