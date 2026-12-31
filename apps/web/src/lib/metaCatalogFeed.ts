import {
  IMG,
  STORE_ADDRESS,
  type CatalogItem,
  type CategoryId,
  type CuratedCatalog,
} from "./curatedCatalog";

const SITE_ORIGIN = "https://zono.com.ar";
const META_IMAGE_BASE =
  "https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/meta-catalog-2026";

/**
 * Meta Commerce Manager / WhatsApp Catalog strictly requires JPEG or PNG images
 * of at least 500x500 px (WebP and sub-500px assets are rejected).
 * These 39 entries map every WebP or sub-500px catalog asset to its verified
 * high-resolution JPEG counterpart stored under product-images/meta-catalog-2026/.
 */
export const META_IMAGE_OVERRIDES: Record<string, string> = {
  [IMG.bio500]: `${META_IMAGE_BASE}/bio500.jpg`,
  [IMG.bio600]: `${META_IMAGE_BASE}/bio600.jpg`,
  [IMG.bio1000]: `${META_IMAGE_BASE}/bio1000.jpg`,
  [IMG.bioAuto700]: `${META_IMAGE_BASE}/bioAuto700.jpg`,
  [IMG.sep500]: `${META_IMAGE_BASE}/sep500.jpg`,
  [IMG.sep1000]: `${META_IMAGE_BASE}/sep1000.jpg`,
  [IMG.desengWP]: `${META_IMAGE_BASE}/desengWP.jpg`,
  [IMG.termoGas]: `${META_IMAGE_BASE}/termoGas.jpg`,
  [IMG.miamiNegro]: `${META_IMAGE_BASE}/miamiNegro.jpg`,
  [IMG.miamiBlanco]: `${META_IMAGE_BASE}/miamiBlanco.jpg`,
  [IMG.miamiPackNegro]: `${META_IMAGE_BASE}/miamiPackNegro.jpg`,
  [IMG.miamiPackBlanco]: `${META_IMAGE_BASE}/miamiPackBlanco.jpg`,
  [IMG.miamiPuketNegra]: `${META_IMAGE_BASE}/miamiPuketNegra.jpg`,
  [IMG.miamiPuketBlanca]: `${META_IMAGE_BASE}/miamiPuketBlanca.jpg`,
  [IMG.miamiMesaCountry]: `${META_IMAGE_BASE}/miamiMesaCountry.jpg`,
  [IMG.miamiPosapies]: `${META_IMAGE_BASE}/miamiPosapies.jpg`,
  [IMG.miamiDosPosapies]: `${META_IMAGE_BASE}/miamiDosPosapies.jpg`,
  [IMG.miamiFullCountry]: `${META_IMAGE_BASE}/miamiFullCountry.jpg`,
  [IMG.puketNegra]: `${META_IMAGE_BASE}/puketNegra.jpg`,
  [IMG.puketBlanca]: `${META_IMAGE_BASE}/puketBlanca.jpg`,
  [IMG.mesaCountry]: `${META_IMAGE_BASE}/mesaCountry.jpg`,
  [IMG.posapiesCountry]: `${META_IMAGE_BASE}/posapiesCountry.jpg`,
  [IMG.tolixNegro4]: `${META_IMAGE_BASE}/tolixNegro4.jpg`,
  [IMG.tolixNegro6]: `${META_IMAGE_BASE}/tolixNegro6.jpg`,
  [IMG.tolixBlanco4]: `${META_IMAGE_BASE}/tolixBlanco4.jpg`,
  [IMG.tolixBlanco6]: `${META_IMAGE_BASE}/tolixBlanco6.jpg`,
  [IMG.tolixRojo4]: `${META_IMAGE_BASE}/tolixRojo4.jpg`,
  [IMG.tolixRojo6]: `${META_IMAGE_BASE}/tolixRojo6.jpg`,
  [IMG.skarpoNegro]: `${META_IMAGE_BASE}/skarpoNegro.jpg`,
  [IMG.skarpoBlanco]: `${META_IMAGE_BASE}/skarpoBlanco.jpg`,
  [IMG.sunsetNegro]: `${META_IMAGE_BASE}/sunsetNegro.jpg`,
  [IMG.sunsetBlanco]: `${META_IMAGE_BASE}/sunsetBlanco.jpg`,
  [IMG.skarpoNegroX2]: `${META_IMAGE_BASE}/skarpoNegroX2.jpg`,
  [IMG.skarpoNegroMesa]: `${META_IMAGE_BASE}/skarpoNegroMesa.jpg`,
  [IMG.skarpoBlancoMesa]: `${META_IMAGE_BASE}/skarpoBlancoMesa.jpg`,
  [IMG.skarpoNegroX4Mesa]: `${META_IMAGE_BASE}/skarpoNegroX4Mesa.jpg`,
  [IMG.latexX2]: `${META_IMAGE_BASE}/latexX2.jpg`,
  [IMG.latexRenov]: `${META_IMAGE_BASE}/latexRenov.jpg`,
  [IMG.latexPintor]: `${META_IMAGE_BASE}/latexPintor.jpg`,
};

export const CATEGORY_COLLECTION_LABELS: Record<CategoryId, string> = {
  tanques: "Tanques de Agua",
  biodigestores: "Biodigestores y Cámaras",
  termotanques: "Termotanques",
  jardin: "Jardín y Exterior",
  hogar: "Escalera, Bombas y Grifería",
  pinturas: "Pinturas e Impermeabilizantes",
};

export const META_CATALOG_CSV_HEADERS = [
  "id",
  "title",
  "description",
  "availability",
  "condition",
  "price",
  "link",
  "image_link",
  "additional_image_link",
  "brand",
  "google_product_category",
  "product_type",
  "custom_label_0",
  "custom_label_1",
  "custom_label_2",
] as const;

export type MetaCatalogHeader = (typeof META_CATALOG_CSV_HEADERS)[number];

export type MetaCatalogRow = Record<MetaCatalogHeader, string>;

export function resolveMetaImageUrl(url: string): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  return META_IMAGE_OVERRIDES[trimmed] || trimmed;
}

function isSupportedMetaImageUrl(url: string): boolean {
  return /^https:\/\/.+\.(?:jpe?g|png)(?:\?.*)?$/i.test(url);
}

function sanitizeInlineText(text: string): string {
  return text.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

function resolveGoogleProductCategory(item: CatalogItem): string {
  switch (item.category) {
    case "tanques":
    case "biodigestores":
      return "Hardware > Plumbing";
    case "termotanques":
      return "Home & Garden > Household Appliances > Water Heaters";
    case "jardin":
      return "Furniture > Outdoor Furniture";
    case "hogar":
      return item.group.toLowerCase().includes("escalera")
        ? "Hardware > Tools > Ladders & Scaffolding"
        : "Hardware > Plumbing";
    case "pinturas":
      return "Hardware > Building Consumables > Painting Consumables > Paint";
    default:
      return "Hardware";
  }
}

export function formatMetaPriceArs(price: number): string {
  const rounded = Math.round(Number(price) || 0);
  return `${rounded}.00 ARS`;
}

export function buildMetaDescription(item: CatalogItem): string {
  const parts: string[] = [];
  const subtitle = sanitizeInlineText(item.subtitle || "");
  if (subtitle) {
    parts.push(subtitle.endsWith(".") ? subtitle : `${subtitle}.`);
  }

  if (
    item.dimensions &&
    !subtitle.toLowerCase().includes(item.dimensions.toLowerCase())
  ) {
    parts.push(`Medidas / presentación: ${sanitizeInlineText(item.dimensions)}.`);
  }

  if (item.includes && item.includes.length > 0) {
    parts.push(
      `Incluye: ${item.includes.map(sanitizeInlineText).join(" + ")}.`
    );
  }

  if (item.specs && item.specs.length > 0) {
    parts.push(
      `Características: ${item.specs.map(sanitizeInlineText).join(" · ")}.`
    );
  }

  if (item.colors && item.colors.length > 0) {
    parts.push(
      `Colores disponibles: ${item.colors.map((c) => sanitizeInlineText(c.name)).join(", ")}.`
    );
  }

  if (item.unitNote) {
    parts.push(`${sanitizeInlineText(item.unitNote)}.`);
  }

  if (item.freeShipping) {
    parts.push(
      `Envío gratis con logística propia en CABA y GBA. Pagás al recibir en efectivo o transferencia (también tarjetas en cuotas). Retiro en depósito: ${STORE_ADDRESS}.`
    );
  } else {
    parts.push(
      `Envío con logística propia en CABA y GBA o retiro en depósito en ${STORE_ADDRESS}. Pagás al recibir en efectivo o transferencia.`
    );
  }

  return sanitizeInlineText(parts.join(" ")).slice(0, 5000);
}

export function buildMetaCatalogRows(catalog: CuratedCatalog): MetaCatalogRow[] {
  const seenIds = new Set<string>();
  const rows: MetaCatalogRow[] = [];

  for (const item of catalog.items) {
    if (!item.id || !(item.price > 0) || seenIds.has(item.id)) continue;

    const mainImage = resolveMetaImageUrl(item.image);
    if (!isSupportedMetaImageUrl(mainImage)) continue;

    const additionalImages = (item.gallery || [])
      .map(resolveMetaImageUrl)
      .filter((img) => img && img !== mainImage && isSupportedMetaImageUrl(img))
      .filter((img, idx, arr) => arr.indexOf(img) === idx)
      .slice(0, 10);

    const collectionLabel =
      CATEGORY_COLLECTION_LABELS[item.category] || "Catálogo Zono";

    seenIds.add(item.id);
    rows.push({
      id: sanitizeInlineText(item.id).slice(0, 100),
      title: sanitizeInlineText(item.title).slice(0, 150),
      description: buildMetaDescription(item),
      availability: "in stock",
      condition: "new",
      price: formatMetaPriceArs(item.price),
      link: `${SITE_ORIGIN}/?producto=${encodeURIComponent(item.id)}`,
      image_link: mainImage,
      additional_image_link: additionalImages.join(","),
      brand: sanitizeInlineText(item.brand || "Zono Construcción").slice(0, 100),
      google_product_category: resolveGoogleProductCategory(item),
      product_type: sanitizeInlineText(`${collectionLabel} > ${item.group}`),
      custom_label_0: collectionLabel,
      custom_label_1: item.isCombo ? "Combo" : "Individual",
      custom_label_2: item.freeShipping ? "Envio Gratis" : "Consultar Envio",
    });
  }

  return rows;
}

export function escapeCsvCell(value: string): string {
  const normalized = sanitizeInlineText(value ?? "");
  if (/[",\r\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function serializeMetaCatalogCsv(rows: MetaCatalogRow[]): string {
  const lines: string[] = [META_CATALOG_CSV_HEADERS.join(",")];
  for (const row of rows) {
    const cells = META_CATALOG_CSV_HEADERS.map((header) =>
      escapeCsvCell(row[header] || "")
    );
    lines.push(cells.join(","));
  }
  return `${lines.join("\n")}\n`;
}
