import { buildCuratedCatalog } from "@/lib/curatedCatalog";
import {
  buildMetaCatalogRows,
  serializeMetaCatalogCsv,
} from "@/lib/metaCatalogFeed";
import type { Product } from "@/types";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const DEFAULT_SUPABASE_URL = "https://ckvbyfgsbjbfaqotmeld.supabase.co";

async function fetchSupabaseJson<T>(
  baseUrl: string,
  anonKey: string,
  pathAndQuery: string
): Promise<T> {
  const res = await fetch(`${baseUrl}${pathAndQuery}`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Supabase fetch failed (${res.status}) for ${pathAndQuery}`);
  }
  return (await res.json()) as T;
}

export async function GET(): Promise<Response> {
  const supabaseUrl = (
    process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL
  ).replace(/\/+$/, "");
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (!supabaseAnonKey) {
    return new Response("Missing Supabase configuration", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  try {
    const selectFields =
      "id,name,description,price,image_url,category,sku,brand,dimensions,is_featured,is_on_sale,is_active,is_discontinued,parent_id,variant_type";

    const [p1, p2, settingsRows] = await Promise.all([
      fetchSupabaseJson<Product[]>(
        supabaseUrl,
        supabaseAnonKey,
        `/rest/v1/products?select=${selectFields}&is_active=eq.true&order=id&offset=0&limit=1000`
      ),
      fetchSupabaseJson<Product[]>(
        supabaseUrl,
        supabaseAnonKey,
        `/rest/v1/products?select=${selectFields}&is_active=eq.true&order=id&offset=1000&limit=1000`
      ),
      fetchSupabaseJson<Array<{ id: string; value?: string | null }>>(
        supabaseUrl,
        supabaseAnonKey,
        `/rest/v1/site_settings?select=id,value&id=eq.visual_selector_tree`
      ),
    ]);

    const products = [...(p1 || []), ...(p2 || [])];
    if (products.length === 0) {
      return new Response("Catalog feed temporarily unavailable (0 DB products)", {
        status: 503,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    const visualTreeRaw = settingsRows?.[0]?.value || null;
    const catalog = buildCuratedCatalog(products, visualTreeRaw);
    const rows = buildMetaCatalogRows(catalog);

    // Guardrail: never return an empty 200 CSV, which would cause Meta's
    // scheduled sync to archive/remove all products in Commerce Manager.
    if (rows.length === 0) {
      return new Response("Catalog feed temporarily unavailable (0 rows)", {
        status: 503,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    const csv = serializeMetaCatalogCsv(rows);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          'inline; filename="zono-meta-catalog-feed.csv"',
        "Cache-Control":
          "public, s-maxage=300, stale-while-revalidate=600",
        "X-Catalog-Items": String(rows.length),
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unexpected feed generation error";
    return new Response(`Catalog feed unavailable: ${message}`, {
      status: 503,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
}
