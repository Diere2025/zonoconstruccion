export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { fetchSpreadsheetValues } from '@/lib/googleSheets';
import { parseLogisticsRemittanceRows } from '@/lib/logisticsRemittances';

const REMITTANCES_SPREADSHEET_ID = '1AogvMaQJH1JFlikdWfdGYPkgvnXfe-DecYbkHmxGR-s';
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

export async function GET() {
  try {
    const values = await fetchSpreadsheetValues(REMITTANCES_SPREADSHEET_ID, "'Imprimir'!A1:BZ40");
    const sheetCodes = Array.from(new Set(values
      .flatMap(row => String(row[1] || '').split(/[/,]/))
      .map(code => code.trim().toUpperCase())
      .filter(code => /^[A-Z0-9-]+$/.test(code))));
    let linkedOrderCodes: string[] = [];

    if (sheetCodes.length > 0) {
      const { data: exactData, error: exactError } = await supabaseAdmin
        .from('orders')
        .select('legacy_code')
        .in('legacy_code', sheetCodes)
        .limit(250);

      if (exactError) {
        console.warn('[RemitosPlanilla] No se pudieron consultar pedidos vinculados:', exactError.message);
      } else {
        const matchedCodes = new Set((exactData || []).map(order => String(order.legacy_code || '').trim().toUpperCase()).filter(Boolean));
        const unmatched = sheetCodes.filter(code => !matchedCodes.has(code));
        if (unmatched.length > 0) {
          const conditions = unmatched.map(code => `legacy_code.ilike.%${code}%`).join(',');
          const { data: fuzzyData, error: fuzzyError } = await supabaseAdmin
            .from('orders')
            .select('legacy_code')
            .or(conditions)
            .limit(250);
          if (!fuzzyError && fuzzyData?.length) {
            for (const row of fuzzyData) {
              const code = String(row.legacy_code || '').trim();
              if (code) matchedCodes.add(code.toUpperCase());
            }
          }
        }
        linkedOrderCodes = Array.from(matchedCodes);
      }
    }

    const remittances = parseLogisticsRemittanceRows(values, 1, linkedOrderCodes);
    return NextResponse.json({ remittances, fetchedAt: new Date().toISOString() });
  } catch (error) {
    console.error('[RemitosPlanilla] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudo leer la planilla de remitos.' },
      { status: 500 }
    );
  }
}
