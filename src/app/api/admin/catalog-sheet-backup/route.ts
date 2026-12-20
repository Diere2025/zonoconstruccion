export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { upsertProductInBdProductosSheet } from '@/lib/googleSheets';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

/**
 * POST /api/admin/catalog-sheet-backup
 * Respalda altas y actualizaciones de productos del ERP hacia 🔴Zono - Data Base -> BDProductos.
 */
export async function POST(req: Request) {
  try {
    const auth = req.headers.get('authorization') || '';
    const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
    if (!token) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }
    const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !authData?.user) {
      return NextResponse.json({ error: 'Sesión inválida o expirada.' }, { status: 401 });
    }
    const { data: seller } = await supabaseAdmin
      .from('sellers')
      .select('id, role, roles, is_active')
      .eq('id', authData.user.id)
      .maybeSingle();

    if (!seller || seller.is_active === false) {
      return NextResponse.json({ error: 'Usuario sin acceso autorizado.' }, { status: 403 });
    }
    const roles = new Set<string>([
      ...(seller.role ? [String(seller.role).toLowerCase()] : []),
      ...(Array.isArray(seller.roles) ? seller.roles.map((r: unknown) => String(r).toLowerCase()) : [])
    ]);
    if (!roles.has('admin') && !roles.has('compras')) {
      return NextResponse.json({ error: 'Requiere perfil de Administrador o Compras.' }, { status: 403 });
    }

    const body = await req.json();
    const name = String(body?.name || '').trim();
    if (!name) {
      return NextResponse.json({ error: 'El nombre del producto es obligatorio.' }, { status: 400 });
    }

    let supplierName = String(body?.supplierName || '').trim();
    if (!supplierName && body?.supplierId) {
      const { data: sup } = await supabaseAdmin
        .from('suppliers')
        .select('name')
        .eq('id', String(body.supplierId))
        .maybeSingle();
      if (sup?.name) supplierName = String(sup.name);
    }

    const sheetSync = await upsertProductInBdProductosSheet({
      name,
      sku: body?.sku ? String(body.sku) : null,
      category: body?.category ? String(body.category) : null,
      brand: body?.brand ? String(body.brand) : null,
      supplierName: supplierName || null,
    });

    return NextResponse.json({ success: sheetSync.success, sheetSync });
  } catch (err: unknown) {
    console.error('[catalog-sheet-backup] Error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error al respaldar producto.' }, { status: 500 });
  }
}
