export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { backupWholesaleListToGoogleSheet } from '@/lib/googleSheets';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.dummy';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      listNumber = "13",
      listDate = "Septiembre 2026",
      globalFreightPct = 10.0,
      globalMarginDistributorPct = 10.0,
      globalDiscountCorralonPct = 8.0,
      globalDiscountDistributorPct = 14.0,
      categoryConfigs = {},
      productStates = {},
      items = []
    } = body;

    const payloadToStore = {
      listNumber,
      listDate,
      globalFreightPct,
      globalMarginDistributorPct,
      globalDiscountCorralonPct,
      globalDiscountDistributorPct,
      categoryConfigs,
      productStates,
      itemsCount: items.length,
      commercializedCount: items.filter((i: Record<string, unknown>) => i.isCommercialized).length,
      confirmedCount: items.filter((i: Record<string, unknown>) => i.isConfirmed).length,
      items,
      savedAt: new Date().toISOString()
    };

    // 1. Guardar en site_settings para respaldo y lectura ultrarrápida
    const { error: settingsError } = await supabaseAdmin
      .from('site_settings')
      .upsert({
        id: `wholesale_price_list_${listNumber}`,
        value: JSON.stringify(payloadToStore)
      });

    if (settingsError) throw settingsError;

    // 2. Guardar también como lista activa principal
    const { error: activeSettingsError } = await supabaseAdmin
      .from('site_settings')
      .upsert({
        id: 'active_wholesale_price_list',
        value: JSON.stringify(payloadToStore)
      });
    if (activeSettingsError) throw activeSettingsError;

    // 3. Intentar guardar en la tabla relacional wholesale_price_lists si existe
      const { data: listData, error: listError } = await supabaseAdmin
        .from('wholesale_price_lists')
        .upsert({
          list_number: listNumber.toString(),
          name: `Lista ${listNumber} Mayorista`,
          valid_text: listDate,
          is_active: true,
          global_freight_pct: globalFreightPct,
          global_margin_dist_pct: globalMarginDistributorPct,
          global_discount_corralon_pct: globalDiscountCorralonPct,
          global_discount_dist_pct: globalDiscountDistributorPct,
          category_configs: categoryConfigs,
          metadata: {
            itemsCount: items.length,
            savedAt: new Date().toISOString()
          },
          updated_at: new Date().toISOString()
        }, { onConflict: 'list_number' })
        .select('id')
        .maybeSingle();

      if (listError || !listData?.id) throw listError || new Error('No se pudo guardar la lista mayorista');
      if (items.length > 0) {
        // Upsert items
        const rowsToInsert = items.map((p: Record<string, unknown>) => ({
          price_list_id: listData.id,
          product_id: p.id,
          product_name: p.name,
          category: p.category,
          family: p.family || '',
          liters: p.liters || '',
          is_manufactured: !!p.isManufactured,
          cost_base_real: p.costBaseReal || 0,
          price_list: p.priceList || 0,
          price_corralon: p.priceCorralon || 0,
          price_distributor: p.priceDistributor || 0,
          is_commercialized: p.isCommercialized !== false,
          is_confirmed: !!p.isConfirmed,
          override_mode: p.mode || 'auto',
          custom_fixed_list_price: p.customFixedListPrice || null,
          custom_margin_dist_pct: p.customMarginDistPct || null,
          updated_at: new Date().toISOString()
        }));

        const { error: itemsError } = await supabaseAdmin
          .from('wholesale_price_list_items')
          .upsert(rowsToInsert, { onConflict: 'price_list_id,product_id' });
        if (itemsError) throw itemsError;
      }

    // 4. Respaldo automático no bloqueante hacia 🔵BD Precios - Fábrica -> Respaldo_ERP
    const sheetSync = await backupWholesaleListToGoogleSheet(
      String(listNumber),
      String(listDate || ''),
      Array.isArray(items) ? items : []
    ).catch((err: unknown) => ({
      success: false,
      writtenRows: 0,
      message: err instanceof Error ? err.message : 'Error al respaldar lista en Sheets.'
    }));

    return NextResponse.json({
      success: true,
      message: sheetSync.success
        ? `Lista ${listNumber} guardada en el ERP y respaldada en Google Sheets (${sheetSync.writtenRows} productos).`
        : `Lista ${listNumber} guardada en el ERP (respaldo en Sheets pendiente: ${sheetSync.message || 'reintentar'}).`,
      savedAt: payloadToStore.savedAt,
      listNumber,
      itemsCount: items.length,
      sheetSync
    });

  } catch (error: unknown) {
    console.error('[API save-lista-mayorista] Error:', error);
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Error al guardar la lista mayorista en la base de datos'
    }, { status: 500 });
  }
}
