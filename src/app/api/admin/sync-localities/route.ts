export const runtime = 'edge';
export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  fetchSpreadsheetValues,
  getLocalitiesSheetMetadata,
  LOCALITIES_SHEET_TITLE,
  LOCALITIES_SPREADSHEET_ID,
  protectLocalitiesSheetReadOnly,
  syncLocalitiesSnapshotToGoogleSheet,
  type LocalitySheetRow
} from '@/lib/googleSheets';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

function bearerToken(req: Request): string {
  const auth = req.headers.get('authorization') || '';
  return auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
}

async function authorizeLocalitiesAdmin(req: Request): Promise<{ ok: true; userId: string } | { ok: false; response: NextResponse }> {
  const token = bearerToken(req);
  if (!token) {
    return { ok: false, response: NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 }) };
  }
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Sesión inválida o expirada.' }, { status: 401 }) };
  }

  const { data: seller, error: sellerErr } = await supabaseAdmin
    .from('sellers')
    .select('id, role, roles, is_active')
    .eq('id', authData.user.id)
    .maybeSingle();

  if (sellerErr || !seller || seller.is_active === false) {
    return { ok: false, response: NextResponse.json({ error: 'Usuario sin acceso autorizado.' }, { status: 403 }) };
  }

  const roleSet = new Set<string>([
    ...(seller.role ? [String(seller.role).toLowerCase()] : []),
    ...(Array.isArray(seller.roles) ? seller.roles.map((r: unknown) => String(r).toLowerCase()) : [])
  ]);

  if (!roleSet.has('admin') && !roleSet.has('logistica')) {
    return { ok: false, response: NextResponse.json({ error: 'Requiere perfil de Administrador o Logística.' }, { status: 403 }) };
  }

  return { ok: true, userId: authData.user.id };
}

function normalizeName(name: string): string {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

async function loadActiveErpLocalities(): Promise<LocalitySheetRow[]> {
  const { data, error } = await supabaseAdmin
    .from('localities')
    .select('id, name, is_active, zones(name, delivery_schedule, is_active)')
    .eq('is_active', true)
    .order('name', { ascending: true });

  if (error) throw error;

  const rows: LocalitySheetRow[] = [];
  for (const item of data || []) {
    const rawZone = Array.isArray(item.zones) ? item.zones[0] : item.zones;
    const name = String(item.name || '').trim();
    if (!name) continue;
    rows.push({
      name,
      zoneName: String(rawZone?.name || '').trim(),
      schedule: String(rawZone?.delivery_schedule || '').trim()
    });
  }
  return rows;
}

/**
 * GET /api/admin/sync-localities
 * Audita el respaldo en Google Sheets contra el ERP (fuente de verdad) y consulta
 * si la planilla está protegida como solo lectura. Nunca modifica el ERP.
 */
export async function GET(req: Request) {
  const auth = await authorizeLocalitiesAdmin(req);
  if (!auth.ok) return auth.response;

  try {
    const [erpRows, sheetValues, sheetMeta] = await Promise.all([
      loadActiveErpLocalities(),
      fetchSpreadsheetValues(LOCALITIES_SPREADSHEET_ID, `'${LOCALITIES_SHEET_TITLE}'!A1:D`),
      getLocalitiesSheetMetadata()
    ]);

    const sheetRows: Array<{ name: string; zone: string }> = [];
    for (let i = 1; i < sheetValues.length; i++) {
      const name = String(sheetValues[i]?.[0] || '').trim();
      const zone = String(sheetValues[i]?.[1] || '').trim();
      if (!name) continue;
      sheetRows.push({ name, zone });
    }

    const sheetByKey = new Map<string, { name: string; zone: string }>();
    for (const row of sheetRows) {
      const key = normalizeName(row.name);
      if (key && !sheetByKey.has(key)) sheetByKey.set(key, row);
    }

    const erpByKey = new Map<string, LocalitySheetRow>();
    for (const row of erpRows) {
      const key = normalizeName(row.name);
      if (key) erpByKey.set(key, row);
    }

    const missingInSheet: Array<{ name: string; zone: string }> = [];
    const mismatchedZoneInSheet: Array<{ name: string; erpZone: string; sheetZone: string }> = [];
    for (const [key, erp] of erpByKey.entries()) {
      const sheet = sheetByKey.get(key);
      if (!sheet) {
        missingInSheet.push({ name: erp.name, zone: erp.zoneName });
      } else if (normalizeName(sheet.zone) !== normalizeName(erp.zoneName)) {
        mismatchedZoneInSheet.push({ name: erp.name, erpZone: erp.zoneName, sheetZone: sheet.zone });
      }
    }

    const extraInSheet: Array<{ name: string; zone: string }> = [];
    for (const [key, sheet] of sheetByKey.entries()) {
      if (!erpByKey.has(key)) {
        extraInSheet.push(sheet);
      }
    }

    const inSync =
      missingInSheet.length === 0 &&
      mismatchedZoneInSheet.length === 0 &&
      extraInSheet.length === 0;

    return NextResponse.json({
      spreadsheetId: LOCALITIES_SPREADSHEET_ID,
      erpCount: erpRows.length,
      sheetCount: sheetRows.length,
      inSync,
      isProtected: sheetMeta.isProtected,
      missingInSheet,
      extraInSheet,
      mismatchedZoneInSheet
    });
  } catch (err: unknown) {
    console.error('[sync-localities GET] Error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error al auditar respaldo en Google Sheets.' }, { status: 500 });
  }
}

/**
 * POST /api/admin/sync-localities
 * Publica el respaldo completo desde el ERP hacia Google Sheets (ERP -> Sheets)
 * y, si protectSheet=true, protege la hoja "Localidades" como solo lectura para humanos.
 */
export async function POST(req: Request) {
  const auth = await authorizeLocalitiesAdmin(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => ({}));
    const protectSheet = body?.protectSheet === true;

    const erpRows = await loadActiveErpLocalities();
    const syncResult = await syncLocalitiesSnapshotToGoogleSheet(erpRows);
    if (!syncResult.success) {
      return NextResponse.json({ error: syncResult.message || 'No se pudo actualizar la planilla de respaldo.' }, { status: 502 });
    }

    let protectionResult: { success: boolean; alreadyProtected?: boolean; protectedRangeId?: number; message?: string } | null = null;
    if (protectSheet) {
      protectionResult = await protectLocalitiesSheetReadOnly();
      if (!protectionResult.success) {
        return NextResponse.json({
          success: true,
          writtenRows: syncResult.writtenRows,
          isProtected: false,
          warning: protectionResult.message || 'El respaldo se actualizó, pero no se pudo proteger la hoja.'
        });
      }
    }

    const meta = await getLocalitiesSheetMetadata().catch(() => null);

    return NextResponse.json({
      success: true,
      writtenRows: syncResult.writtenRows,
      isProtected: meta ? meta.isProtected : protectSheet,
      protectionResult,
      message: protectionResult?.message || syncResult.message,
      syncedAt: new Date().toISOString()
    });
  } catch (err: unknown) {
    console.error('[sync-localities POST] Error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error interno al respaldar localidades.' }, { status: 500 });
  }
}
