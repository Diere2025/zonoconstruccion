export const runtime = 'edge';
export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { calculateBulkPrices } from '@/lib/erp/prices';
import {inheritVariantPrices} from '@/lib/catalogVariantPrices';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.dummy';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
});
async function fetchAllProducts() {
  let allProducts: any[] = [];
  let page = 0;
  const pageSize = 1000;
  let hasMore = true;
  while (hasMore) {
    const { data, error } = await supabaseAdmin
      .from('products')
      .select('*')
      .eq('is_active', true)
      .order('id')
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (error) throw error;
    if (data && data.length > 0) {
      allProducts = [...allProducts, ...data];
      if (data.length < pageSize) {
        hasMore = false;
      } else {
        page++;
      }
    } else {
      hasMore = false;
    }
  }
  return allProducts;
}

async function priceOrderCatalog(rawProducts: any[], sellerType: 'minorista' | 'mayorista') {
  const prices = await calculateBulkPrices(supabaseAdmin, rawProducts, sellerType);
  return inheritVariantPrices(rawProducts.map(product => ({
    ...product,
    price: prices[product.id]?.price ?? product.price,
    stock_current: product.stock_current ?? 999,
  })));
}


export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId');
    if (!userId) {
      return NextResponse.json({ error: 'Missing userId parameter' }, { status: 400 });
    }
    const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return NextResponse.json({ error: 'Sesión requerida' }, { status: 401 });
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError && (authError.name === 'AuthRetryableFetchError' || !authError.status || authError.status === 429 || authError.status >= 500)) {
      return NextResponse.json({ error: 'No se pudo verificar la sesión. Reintentá en unos momentos.' }, { status: 503 });
    }
    if (authError || !user) {
      return NextResponse.json({ error: 'La sesión venció. Volvé a iniciar sesión.' }, { status: 401 });
    }
    if (user.id !== userId) {
      return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
    }

    if (searchParams.get('scope') === 'catalog') {
      const [seller, products] = await Promise.all([
        supabaseAdmin.from('sellers').select('seller_type').eq('id', userId).maybeSingle(),
        fetchAllProducts(),
      ]);
      if (seller.error) throw seller.error;
      return NextResponse.json({
        products: await priceOrderCatalog(products, seller.data?.seller_type || 'minorista'),
      });
    }

    const isAnabel = userId === '9876203c-8e16-48db-958e-37c54441fd9b';
    const clientsQuery = isAnabel
      ? supabaseAdmin.from('clients')
          .select('id, business_name, tax_id, phone_primary, phone_secondary, billing_address, is_wholesale')
          .eq('is_wholesale', true).eq('owner_seller_id', userId)
          .order('created_at', { ascending: false }).limit(50)
      : supabaseAdmin.from('clients')
          .select('id, business_name, tax_id, phone_primary, phone_secondary, billing_address, is_wholesale')
          .order('created_at', { ascending: false }).limit(50);

    const [
      sellerRes,
      productsRes,
      clientsRes,
      localitiesRes,
      dtRes,
      zonesRes,
      kitsRes,
      advRes,
      mediumRes,
      phoneLinesRes,
      payMethodsRes,
      recentOrdersRes,
      sellersRes
    ] = await Promise.all([
      supabaseAdmin
        .from('sellers')
        .select('id, full_name, email, role, seller_type, is_organic')
        .eq('id', userId)
        .maybeSingle(),
      fetchAllProducts(),
      clientsQuery,
      supabaseAdmin
        .from("localities")
        .select("id, name, zone_id, zones(name, delivery_schedule, delivery_time_id, delivery_times(name, description, delivery_days))")
        .eq("is_active", true)
        .order("name"),
      supabaseAdmin
        .from("delivery_times")
        .select("id, name, description, category, delivery_days")
        .eq("is_active", true)
        .order("name"),
      supabaseAdmin
        .from("zones")
        .select("id, name, delivery_schedule, delivery_time_id, delivery_times(name, description, delivery_days), is_active, color")
        .eq("is_active", true)
        .order("name"),
      supabaseAdmin
        .from("kits")
        .select("*, kit_items(*)"),
      supabaseAdmin
        .from('advertising_sources')
        .select('*')
        .eq('is_active', true)
        .order('name'),
      supabaseAdmin
        .from('order_mediums')
        .select('*')
        .eq('is_active', true)
        .order('name'),
      supabaseAdmin
        .from('phone_lines')
        .select('*, seller_phone_lines(seller_id)')
        .eq('is_active', true)
        .order('name'),
      supabaseAdmin
        .from('payment_methods')
        .select('*')
        .eq('is_active', true)
        .order('name'),
      supabaseAdmin
        .from('orders')
        .select('advertising_source_id, order_medium_id, received_phone_line_id')
        .order('created_at', { ascending: false })
        .limit(100),
      supabaseAdmin
        .from('sellers')
        .select('id, full_name, email, role, roles')
        .eq('is_active', true)
        .order('full_name')
    ]);

    if (sellerRes.error) throw sellerRes.error;

    if (clientsRes.error) throw clientsRes.error;
    if (localitiesRes.error) throw localitiesRes.error;
    if (dtRes.error) throw dtRes.error;
    if (zonesRes.error) throw zonesRes.error;
    if (kitsRes.error) throw kitsRes.error;
    if (advRes.error) throw advRes.error;
    if (mediumRes.error) throw mediumRes.error;
    if (phoneLinesRes.error) throw phoneLinesRes.error;
    if (payMethodsRes.error) throw payMethodsRes.error;
    if (recentOrdersRes.error) throw recentOrdersRes.error;

    const advertisingSources = advRes.data || [];

    const seller = sellerRes.data;
    const sellerType = seller?.seller_type || 'minorista';
    const isOrganic = seller?.is_organic || false;
    const role = (seller?.role === 'admin' || seller?.role === 'administracion') ? 'admin' : 'seller';

    // Calculate bulk dynamic prices on the server
    const rawProducts = productsRes || [];
    let productsWithPrices;
    try {
      productsWithPrices = await priceOrderCatalog(rawProducts, sellerType);
    } catch (e) {
      console.warn("Could not calculate dynamic prices server-side. Falling back to fixed prices.", e);
      productsWithPrices = inheritVariantPrices(rawProducts.map(product => ({
        ...product,
        stock_current: product.stock_current ?? 999,
      })));
    }

    // Localities mapping
    const mappedLocalities = (localitiesRes.data || []).map((item: any) => ({
      id: item.id,
      name: item.name,
      zone_id: item.zone_id,
      zones: Array.isArray(item.zones) ? item.zones[0] : item.zones
    }));

    // Kits mapping
    const productById = new Map<string, any>(productsWithPrices.map((p: any) => [p.id, p]));
    const rawKits = kitsRes.data || [];
    const mappedKits = rawKits.map((k: any) => {
      const items = (k.kit_items || []).map((ki: any) => {
        const prod = productById.get(ki.product_id);
        if (!prod) return null;
        return {
          ...prod,
          quantity: ki.quantity,
          customPrice: ki.custom_price !== null ? ki.custom_price : prod.price
        };
      }).filter(Boolean);

      return {
        id: k.id,
        name: k.name,
        detailText: k.detail_text || "",
        category: k.category || "",
        isGlobal: k.is_global,
        sellerId: k.seller_id,
        items
      };
    });

    return NextResponse.json({
      currentSeller: seller || null,
      sellerType,
      isOrganic,
      role,
      sellers: sellersRes.data || [],
      products: productsWithPrices,
      clients: clientsRes.data || [],
      localities: mappedLocalities,
      zones: zonesRes.data || [],
      deliveryTimes: dtRes.data || [],
      kits: mappedKits,
      advertisingSources,
      orderMediums: mediumRes.data || [],
      phoneLines: phoneLinesRes.data || [],
      paymentMethods: payMethodsRes.data || [],
      recentOrders: recentOrdersRes.data || []
    });

  } catch (error: any) {
    console.error('[API Pedidos Init] Error:', error);
    return NextResponse.json({ error: error.message || String(error) }, { status: 500 });
  }
}
