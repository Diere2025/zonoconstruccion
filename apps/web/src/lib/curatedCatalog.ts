import type { Product } from "@/types";
import { normalizeText } from "@/lib/utils";

export const WHATSAPP_NUMBER = "5491157694181";
export const WHATSAPP_DISPLAY = "11 5769-4181";
export const STORE_ADDRESS = "Quilmes 4541, Paso del Rey, Buenos Aires";

const STORAGE_BASE =
  "https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images";

export const CATALOG_PDF_URL = `${STORAGE_BASE}/web-catalog-2026/Catalogo_Zono_Construccion_y_Hogar_2026.pdf`;

export const IMG = {
  // Tanques AquaFort — Tricapa Beige (renders HD de estudio con perspectiva uniforme)
  tqBeige300: `${STORAGE_BASE}/web-catalog-2026/tq-beige-300-hd.jpg`,
  tqBeige: `${STORAGE_BASE}/web-catalog-2026/tq-beige-500-hd.jpg`,
  tqBeigeSlim: `${STORAGE_BASE}/web-catalog-2026/tq-beige-slim-hd.jpg`,
  tqBeige600: `${STORAGE_BASE}/web-catalog-2026/tq-beige-1000-hd.jpg`,
  tqBeige700Chato: `${STORAGE_BASE}/web-catalog-2026/tq-beige-chato-hd.jpg`,
  tqBeige750: `${STORAGE_BASE}/web-catalog-2026/tq-beige-750-hd.jpg`,
  tqBeige1000: `${STORAGE_BASE}/web-catalog-2026/tq-beige-1000-hd.jpg`,
  tqBeige1000Chato: `${STORAGE_BASE}/web-catalog-2026/tq-beige-chato-hd.jpg`,
  tqBeige2000: `${STORAGE_BASE}/web-catalog-2026/tq-tricapa-beige.jpg`,
  // Tanques AquaFort — Cuatricapa 4 Capas (Blanco)
  tqCuatricapa: `${STORAGE_BASE}/web-catalog-2026/tq-cuatri-500-hd.jpg`,
  tqCuatriSlim: `${STORAGE_BASE}/web-catalog-2026/tq-cuatri-slim-hd.jpg`,
  tqCuatri600: `${STORAGE_BASE}/web-catalog-2026/tq-cuatri-1000-hd.jpg`,
  tqCuatri750: `${STORAGE_BASE}/web-catalog-2026/tq-cuatri-750-hd.jpg`,
  tqCuatri1000: `${STORAGE_BASE}/web-catalog-2026/tq-cuatri-1000-hd.jpg`,
  tqCuatriChato: `${STORAGE_BASE}/web-catalog-2026/tq-cuatri-chato-hd.jpg`,
  tqCuatri3000: `${STORAGE_BASE}/web-catalog-2026/tq-cuatricapa.jpg`,
  // Tanques AquaFort — Bicapa Negro
  tqBicapa300: `${STORAGE_BASE}/web-catalog-2026/tq-bicapa-300-hd.jpg`,
  tqBicapa: `${STORAGE_BASE}/web-catalog-2026/tq-bicapa-500-hd.jpg`,
  tqBicapaSlim: `${STORAGE_BASE}/web-catalog-2026/tq-bicapa-slim-hd.jpg`,
  tqBicapa600: `${STORAGE_BASE}/web-catalog-2026/tq-bicapa-1000-hd.jpg`,
  tqBicapa750: `${STORAGE_BASE}/web-catalog-2026/tq-bicapa-750-hd.jpg`,
  tqBicapa1000: `${STORAGE_BASE}/web-catalog-2026/tq-bicapa-1000-hd.jpg`,
  tqBicapaChato: `${STORAGE_BASE}/web-catalog-2026/tq-bicapa-chato-hd.jpg`,
  // Tanques AquaFort — Cisternas (formato Cisterna HD uniforme en toda la línea)
  tqCisterna300: `${STORAGE_BASE}/web-catalog-2026/tq-cisterna.jpg`,
  tqCisterna500: `${STORAGE_BASE}/web-catalog-2026/tq-cisterna.jpg`,
  tqCisternaSlim: `${STORAGE_BASE}/web-catalog-2026/tq-cisterna-slim-hd.jpg`,
  tqCisterna600: `${STORAGE_BASE}/web-catalog-2026/tq-cisterna.jpg`,
  tqCisterna750: `${STORAGE_BASE}/web-catalog-2026/tq-cisterna.jpg`,
  tqCisterna1000: `${STORAGE_BASE}/web-catalog-2026/tq-cisterna.jpg`,
  tqCisterna: `${STORAGE_BASE}/web-catalog-2026/tq-cisterna.jpg`,
  // Bases y Accesorios de Tanques (todas reales y distintas)
  baseMallada: `${STORAGE_BASE}/products/base-hierro-reforzada-mallada.jpg`,
  baseSuper145: `${STORAGE_BASE}/web-catalog-2026/base-super-reforzada-145.jpg`,
  flotante: `${STORAGE_BASE}/web-catalog-2026/flotante-eco.jpg`,
  flotanteRao: `${STORAGE_BASE}/web-catalog-2026/flotante-rao-bronce.jpg`,
  automaticoMetaplast: `${STORAGE_BASE}/web-catalog-2026/automatico-metaplast.jpg`,
  filtroCompleto: `${STORAGE_BASE}/web-catalog-2026/filtro-completo-rotoplas.jpg`,
  cartucho: `${STORAGE_BASE}/products/0.8843741687262324.png`,
  tapaRosca: `${STORAGE_BASE}/web-catalog-2026/tapa-rosca-gavaplast.jpg`,
  // Combos Anti-Cortes (4 composiciones HD distintas sobre blanco puro)
  acCisterna500: `${STORAGE_BASE}/web-catalog-2026/combo-anticortes-500l-v2.jpg`,
  ac600Elevador: `${STORAGE_BASE}/web-catalog-2026/combo-anticortes-600l-elevador-v2.jpg`,
  ac600Presion: `${STORAGE_BASE}/web-catalog-2026/combo-anticortes-600l-presion-v2.jpg`,
  ac600Doble: `${STORAGE_BASE}/web-catalog-2026/combo-anticortes-600l-doble-v2.jpg`,
  // BioFort (Convencional vs Autolimpiable + Sépticas + Accesorios reales)
  bioCombo: `${STORAGE_BASE}/web-catalog-2026/combo-biofort-convencional.jpg`,
  bioComboConv: `${STORAGE_BASE}/web-catalog-2026/combo-biofort-convencional.jpg`,
  bioComboAuto: `${STORAGE_BASE}/visual-selector/1788903724636_sl0fa.jpg`,
  bio500: `${STORAGE_BASE}/0.4963342225093239.webp`,
  bio600: `${STORAGE_BASE}/0.20364036309260491.webp`,
  bio1000: `${STORAGE_BASE}/0.9768359467666892.webp`,
  bioAuto700: `${STORAGE_BASE}/0.6873880032407096.webp`,
  sep300: `${STORAGE_BASE}/web-catalog-2026/bio-septica-300.jpg`,
  sep500: `${STORAGE_BASE}/0.37471130641630745.webp`,
  sep600: `${STORAGE_BASE}/web-catalog-2026/bio-septica-600.jpg`,
  sep750: `${STORAGE_BASE}/web-catalog-2026/bio-septica-750.jpg`,
  sep1000: `${STORAGE_BASE}/0.5075262356611179.webp`,
  sep3000: `${STORAGE_BASE}/web-catalog-2026/bio-septica-3000.jpg`,
  desengWP: `${STORAGE_BASE}/web-catalog-2026/bio-deseng-wp.jpg`,
  deseng70: `${STORAGE_BASE}/products/0.21050207691305733.png`,
  lodos: `${STORAGE_BASE}/products/0.9509750112986566.png`,
  wpInspeccion: `${STORAGE_BASE}/web-catalog-2026/wp-camara-inspeccion.jpg`,
  biolam500: `${STORAGE_BASE}/web-catalog-2026/biolam-500g.jpg`,
  lusqtoffLub: `${STORAGE_BASE}/web-catalog-2026/lusqtoff-lubricante.jpg`,
  // Termotanques
  termoWill: `${STORAGE_BASE}/web-catalog-2026/termo-will.jpg`,
  termoUniv: `${STORAGE_BASE}/visual-selector/1788809564733_yw3ra_opt.jpg`,
  termoUniv40: `${STORAGE_BASE}/products/0.280408887649248.jpg`,
  termoUniv60: `${STORAGE_BASE}/products/0.06765547005408601.jpg`,
  termoUniv90: `${STORAGE_BASE}/products/0.9578997989598682.jpg`,
  termoGas: `${STORAGE_BASE}/web-catalog-2026/termo-universal-gas.jpg`,
  // Jardín — Miami
  miamiCover: `${STORAGE_BASE}/web-catalog-2026/miami-cover-white.jpg`,
  miamiNegro: `${STORAGE_BASE}/visual-selector/miami-gl/negro.webp`,
  miamiBlanco: `${STORAGE_BASE}/visual-selector/miami-gl/blanco.webp`,
  miamiPackNegro: `${STORAGE_BASE}/visual-selector/miami-gl/pack-negro.webp`,
  miamiPackBlanco: `${STORAGE_BASE}/visual-selector/miami-gl/pack-blanco.webp`,
  miamiPuketNegra: `${STORAGE_BASE}/visual-selector/miami-gl/combo-puket-negra.webp`,
  miamiPuketBlanca: `${STORAGE_BASE}/visual-selector/miami-gl/combo-puket-blanca.webp`,
  miamiMesaCountry: `${STORAGE_BASE}/visual-selector/miami-gl/combo-mesa-country.webp`,
  miamiPosapies: `${STORAGE_BASE}/visual-selector/miami-gl/combo-posapies.webp`,
  miamiDosPosapies: `${STORAGE_BASE}/visual-selector/miami-gl/dos-posapies.webp`,
  miamiFullCountry: `${STORAGE_BASE}/visual-selector/miami-gl/dos-posapies-mesa.webp`,
  puketNegra: `${STORAGE_BASE}/visual-selector/miami-gl/puket-negra.webp`,
  puketBlanca: `${STORAGE_BASE}/visual-selector/miami-gl/puket-blanca.webp`,
  mesaCountry: `${STORAGE_BASE}/visual-selector/miami-gl/mesa-country.webp`,
  posapiesCountry: `${STORAGE_BASE}/visual-selector/miami-gl/posapies.webp`,
  // Jardín — Tolix
  tolixNegro1: `${STORAGE_BASE}/visual-selector/tolix-gl/negro-x1.jpg`,
  tolixNegro2: `${STORAGE_BASE}/visual-selector/tolix-gl/negro-x2.jpg`,
  tolixNegro4: `${STORAGE_BASE}/visual-selector/tolix-gl/negro-x4.webp`,
  tolixNegro6: `${STORAGE_BASE}/visual-selector/tolix-gl/negro-x6.webp`,
  tolixBlanco1: `${STORAGE_BASE}/visual-selector/tolix-gl/blanco-x1.jpg`,
  tolixBlanco2: `${STORAGE_BASE}/visual-selector/tolix-gl/blanco-x2.jpg`,
  tolixBlanco4: `${STORAGE_BASE}/visual-selector/tolix-gl/blanco-x4.webp`,
  tolixBlanco6: `${STORAGE_BASE}/visual-selector/tolix-gl/blanco-x6.webp`,
  tolixRojo1: `${STORAGE_BASE}/visual-selector/tolix-gl/roja-x1.jpg`,
  tolixRojo2: `${STORAGE_BASE}/visual-selector/tolix-gl/roja-x2.jpg`,
  tolixRojo4: `${STORAGE_BASE}/visual-selector/tolix-gl/roja-x4.webp`,
  tolixRojo6: `${STORAGE_BASE}/visual-selector/tolix-gl/roja-x6.webp`,
  // Jardín — Skarpo
  skarpoNegro: `${STORAGE_BASE}/visual-selector/skarpo-gl/F790001E.webp`,
  skarpoBlanco: `${STORAGE_BASE}/visual-selector/skarpo-gl/F790000.webp`,
  sunsetNegro: `${STORAGE_BASE}/visual-selector/skarpo-gl/F430001E.webp`,
  sunsetBlanco: `${STORAGE_BASE}/visual-selector/skarpo-gl/F430000.webp`,
  skarpoNegroX2: `${STORAGE_BASE}/visual-selector/skarpo-gl/negro-x2.webp`,
  skarpoNegroMesa: `${STORAGE_BASE}/visual-selector/skarpo-gl/negro-x2-mesa.webp`,
  skarpoBlancoMesa: `${STORAGE_BASE}/visual-selector/skarpo-gl/blanco-x2-mesa.webp`,
  skarpoNegroX4Mesa: `${STORAGE_BASE}/visual-selector/skarpo-gl/negro-x4-mesa.webp`,
  // Hogar, Obra y Agua
  escaleraCover: `${STORAGE_BASE}/web-catalog-2026/escalera-cover-white.jpg`,
  escaleraPosiciones: `${STORAGE_BASE}/web-catalog-2026/escalera-posiciones.jpg`,
  bombaKld: `${STORAGE_BASE}/web-catalog-2026/bomba-kld.jpg`,
  bombaDaewoo: `${STORAGE_BASE}/web-catalog-2026/bomba-daewoo.jpg`,
  grifPulse: `${STORAGE_BASE}/products/0.9152612035306114.jpg`,
  // Pinturas e Impermeabilizantes (envases reales distintos)
  latex20: `${STORAGE_BASE}/web-catalog-2026/zono-latex-pro-20l.jpg`,
  latexX2: `${STORAGE_BASE}/visual-selector/latex-escalera-2026-09-30/latex-zono-x2.webp`,
  latexRenov: `${STORAGE_BASE}/visual-selector/latex-escalera-2026-09-30/latex-zono-renovacion.webp`,
  latexPintor: `${STORAGE_BASE}/visual-selector/latex-escalera-2026-09-30/latex-zono-pintor.webp`,
  eqLatex10: `${STORAGE_BASE}/web-catalog-2026/equilibrio-latex-10l.jpg`,
  membrana: `${STORAGE_BASE}/web-catalog-2026/equilibrio-membrana.jpg`,
  membranaFrentes: `${STORAGE_BASE}/web-catalog-2026/equilibrio-frentes-20kg.jpg`,
  eqSintetico: `${STORAGE_BASE}/web-catalog-2026/equilibrio-sintetico.jpg`,
  eqEnduido4: `${STORAGE_BASE}/products/0.17761294243923442.png`,
  eqEnduido20: `${STORAGE_BASE}/web-catalog-2026/equilibrio-enduido-20l.jpg`,
  eqFijador: `${STORAGE_BASE}/web-catalog-2026/equilibrio-fijador.jpg`,
  masillaTalento: `${STORAGE_BASE}/web-catalog-2026/masilla-talento-6kg.jpg`,
  venda10x25: `${STORAGE_BASE}/web-catalog-2026/venda-10x25.jpg`,
  venda20x25: `${STORAGE_BASE}/web-catalog-2026/venda-20x25.jpg`,
  venda1x25: `${STORAGE_BASE}/web-catalog-2026/venda-1x25.jpg`,
  venda1x50: `${STORAGE_BASE}/web-catalog-2026/venda-1x50.jpg`,
  selladorTornado: `${STORAGE_BASE}/products/0.0860051499572263.png`,
} as const;

export type CategoryId =
  | "tanques"
  | "biodigestores"
  | "termotanques"
  | "jardin"
  | "hogar"
  | "pinturas";

export interface CategoryMeta {
  id: CategoryId;
  shortTitle: string;
  title: string;
  subtitle: string;
  image: string;
  accent: "sky" | "emerald" | "red" | "teal" | "amber" | "indigo";
  fromLabel: string;
}

export interface ColorSwatch {
  name: string;
  hex: string;
}

export interface CatalogItem {
  id: string;
  dbId?: string;
  title: string;
  subtitle: string;
  category: CategoryId;
  group: string;
  brand?: string;
  dimensions?: string;
  price: number;
  image: string;
  gallery?: string[];
  badge?: string;
  badgeTone?: "amber" | "emerald" | "sky" | "red" | "slate";
  isCombo?: boolean;
  isLifestylePhoto?: boolean;
  freeShipping?: boolean;
  unitNote?: string;
  specs?: string[];
  includes?: string[];
  colors?: ColorSwatch[];
  keywords: string;
}

export interface TankVisualCombo {
  id: string;
  liters: "500 L" | "750 L" | "1000 L";
  title: string;
  subtitle: string;
  baseLabel: string;
  tankImage: string;
  badge?: string;
  price: number;
  includes: string[];
  item: CatalogItem;
}

export interface TolixMatrixRow {
  qty: number;
  label: string;
  badge?: string;
  negro: CatalogItem | null;
  blanco: CatalogItem | null;
  rojo: CatalogItem | null;
}

export interface CuratedCatalog {
  categories: CategoryMeta[];
  items: CatalogItem[];
  tankVisualCombos: TankVisualCombo[];
  antiCortesCombos: CatalogItem[];
  bioCombos: CatalogItem[];
  miamiShowcaseCombos: CatalogItem[];
  tolixMatrix: TolixMatrixRow[];
  escaleraHero: CatalogItem | null;
  pumps: CatalogItem[];
  griferia: CatalogItem | null;
  featuredCombos: CatalogItem[];
}

export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

export function catalogItemToCartProduct(item: CatalogItem): Product {
  return {
    id: item.id,
    name: item.title,
    description: item.subtitle,
    price: item.price,
    image_url: item.image,
    category: item.group,
    brand: item.brand,
    dimensions: item.dimensions,
    is_active: true,
  };
}

interface RawVisualTree {
  families?: Array<{
    id: string;
    subgroups?: Array<{
      id: string;
      items?: Array<{
        label?: string;
        isCombo?: boolean;
        price?: number;
        imageUrl?: string;
      }>;
    }>;
  }>;
}

function formatMoneyInline(n: number): string {
  return "$" + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function buildCuratedCatalog(
  dbProducts: Product[],
  rawVisualTree?: string | null
): CuratedCatalog {
  // Map active non-discontinued products by lowercase trimmed name
  const byName = new Map<string, Product>();
  for (const p of dbProducts) {
    if (p.is_active === false || p.is_discontinued) continue;
    const key = p.name.trim().toLowerCase();
    const existing = byName.get(key);
    if (!existing || (Number(p.price) > 0 && !(Number(existing.price) > 0))) {
      byName.set(key, p);
    }
  }

  // Extract live combos from visual_selector_tree if available
  const comboPrices = new Map<string, number>();
  if (rawVisualTree) {
    try {
      const tree = JSON.parse(rawVisualTree) as RawVisualTree;
      for (const fam of tree.families || []) {
        for (const sg of fam.subgroups || []) {
          for (const it of sg.items || []) {
            if (it.isCombo && it.label && Number(it.price) > 0) {
              comboPrices.set(it.label.trim().toLowerCase(), Number(it.price));
            }
          }
        }
      }
    } catch {
      // Ignore malformed JSON; fallbacks compute live from product rows
    }
  }

  const prod = (exactName: string): Product | undefined =>
    byName.get(exactName.trim().toLowerCase());

  const priceOf = (exactName: string, fallback = 0): number => {
    const found = prod(exactName);
    const val = Number(found?.price || 0);
    return val > 0 ? val : fallback;
  };

  const comboPrice = (label: string, computeFallback: () => number): number => {
    const live = comboPrices.get(label.trim().toLowerCase());
    if (live && live > 0) return live;
    return Math.max(0, Math.round(computeFallback()));
  };

  const items: CatalogItem[] = [];
  const push = (item: CatalogItem | null): CatalogItem | null => {
    if (!item || !(item.price > 0)) return null;
    items.push(item);
    return item;
  };

  const mkProductItem = (
    exactName: string,
    cfg: Omit<CatalogItem, "id" | "dbId" | "price" | "keywords"> & {
      id?: string;
      extraKeywords?: string;
      overridePrice?: number;
    }
  ): CatalogItem | null => {
    const p = prod(exactName);
    const price = cfg.overridePrice ?? Number(p?.price || 0);
    if (!(price > 0)) return null;
    return push({
      id: cfg.id || p?.id || normalizeText(cfg.title).replace(/\s+/g, "-"),
      dbId: p?.id,
      title: cfg.title,
      subtitle: cfg.subtitle,
      category: cfg.category,
      group: cfg.group,
      brand: cfg.brand,
      dimensions: cfg.dimensions,
      price,
      image: cfg.image,
      gallery: cfg.gallery,
      badge: cfg.badge,
      badgeTone: cfg.badgeTone,
      isCombo: cfg.isCombo,
      isLifestylePhoto: cfg.isLifestylePhoto,
      freeShipping: cfg.freeShipping,
      unitNote: cfg.unitNote,
      specs: cfg.specs,
      includes: cfg.includes,
      colors: cfg.colors,
      keywords: normalizeText(
        `${cfg.title} ${cfg.subtitle} ${cfg.group} ${cfg.brand || ""} ${cfg.dimensions || ""} ${exactName} ${cfg.extraKeywords || ""}`
      ),
    });
  };

  // =========================================================================
  // 1. TANQUES DE AGUA AQUAFORT (SIN GRIS, SIN BASE GRIS NO MALLADA)
  // =========================================================================
  const tb500 = priceOf("AquaFort - TRIC 500L Beige");
  const tb600 = priceOf("AquaFort - TRIC 600L Beige");
  const tb750 = priceOf("AquaFort - TRIC 750L Beige");
  const tb1000 = priceOf("AquaFort - TRIC 1000L Beige");
  const ci500 = priceOf("AQUAFORT - CISTERNA 500L");
  const baseMallada = priceOf("Base Hierro Reforzada Mallada 98 cms");
  const flotEco = priceOf('Flotante Eco Varilla Plástica 1/2"');
  const autoTq = priceOf("AUTOMATICO TANQUE/CISTERNA - MP (1,5m)");
  const kldBomba = priceOf("KLD - Bomba Periférica 1/2 HP (KLDBO120)");
  const daewooBomba = priceOf("Daewoo - Bomba Presurizadora 9M (DAEPRES100)");

  const ct500Price = tb500 && baseMallada && flotEco ? tb500 + baseMallada + flotEco : 0;
  const ct750Price = tb750 && baseMallada && flotEco ? tb750 + baseMallada + flotEco - 1000 : 0;
  const ct1000Price = comboPrice("Combo 1000L Beige", () => tb1000 + baseMallada + flotEco - 1300);

  const tankVisualCombos: TankVisualCombo[] = [];
  const addTankVisualCombo = (
    id: string,
    liters: "500 L" | "750 L" | "1000 L",
    title: string,
    subtitle: string,
    baseLabel: string,
    tankImage: string,
    price: number,
    includes: string[],
    badge?: string
  ) => {
    if (!(price > 0)) return;
    const item = push({
      id,
      title,
      subtitle,
      category: "tanques",
      group: "Combos Tanque + Base + Flotante",
      brand: "AquaFort",
      price,
      image: tankImage,
      gallery: [tankImage, IMG.baseMallada, IMG.flotante],
      badge,
      badgeTone: badge === "Más vendido" ? "amber" : "sky",
      isCombo: true,
      freeShipping: true,
      includes,
      specs: [
        "15 años de garantía escrita con base homologada",
        "Tapa rosca, brida de salida y aireador incluidos",
        "Envío gratis en CABA, GBA y La Plata",
      ],
      keywords: normalizeText(`combo tanque beige base mallada flotante ${liters} aquafort`),
    });
    if (item) {
      tankVisualCombos.push({ id, liters, title, subtitle, baseLabel, tankImage, badge, price, includes, item });
    }
  };

  addTankVisualCombo(
    "combo-tq-500-beige",
    "500 L",
    "Combo Tanque 500 L Beige + Base + Flotante",
    "Tricapa 500 L Beige + Base Hierro Mallada + Flotante Eco 1/2\"",
    "Base Mallada",
    IMG.tqBeige,
    ct500Price,
    ["1 × Tanque AquaFort Tricapa 500 L Beige", "1 × Base Hierro Reforzada Mallada", "1 × Flotante Eco Plástico 1/2\""],
    "Más vendido"
  );
  addTankVisualCombo(
    "combo-tq-750-beige",
    "750 L",
    "Combo Tanque 750 L Beige + Base + Flotante",
    "Tricapa 750 L Beige + Base Hierro Mallada + Flotante Eco 1/2\"",
    "Base Mallada",
    IMG.tqBeige750,
    ct750Price,
    ["1 × Tanque AquaFort Tricapa 750 L Beige", "1 × Base Hierro Reforzada Mallada", "1 × Flotante Eco Plástico 1/2\""]
  );
  addTankVisualCombo(
    "combo-tq-1000-beige",
    "1000 L",
    "Combo Tanque 1000 L Beige + Base + Flotante",
    "Tricapa 1000 L Beige + Base Mallada 113 cm + Flotante Eco 1/2\"",
    "Base 113 cm",
    IMG.tqBeige1000,
    ct1000Price,
    ["1 × Tanque AquaFort Tricapa 1000 L Beige", "1 × Base Hierro Mallada 113 cm", "1 × Flotante Eco Plástico 1/2\""],
    "Familiar"
  );

  // Combos Anti-Cortes (4 composiciones puras sobre blanco)
  const antiCortesCombos: CatalogItem[] = [];
  const addAntiCorte = (item: CatalogItem | null) => {
    if (item) antiCortesCombos.push(item);
  };

  addAntiCorte(
    push({
      id: "combo-anticortes-500",
      title: "Combo Anti-Cortes 500 L",
      subtitle: "Cisterna 500 L + Bomba Periférica KLD ½ HP + Automático 1,5 m",
      category: "tanques",
      group: "Combos Anti-Cortes",
      brand: "AquaFort + KLD",
      price: comboPrice("Combo Anti-Cortes 500L", () => ci500 + kldBomba + autoTq - 9500),
      image: IMG.acCisterna500,
      gallery: [IMG.acCisterna500, IMG.tqCisterna500, IMG.bombaKld, IMG.automaticoMetaplast],
      isCombo: true,
      freeShipping: true,
      badge: "Anti-Cortes",
      badgeTone: "emerald",
      includes: [
        "1 × Tanque Cisterna AquaFort 500 L",
        "1 × Bomba Periférica KLD ½ HP (KLDBO120)",
        "1 × Automático Eléctrico Metaplast 1,5 m",
      ],
      specs: ["Reserva contra cortes de agua y baja presión", "Envío gratis en cobertura"],
      keywords: "combo anti cortes anticortes cisterna 500 bomba kld automatico metaplast agua",
    })
  );

  addAntiCorte(
    push({
      id: "combo-anticortes-600-elevador",
      title: "Combo Anti-Cortes 600 L · Elevador",
      subtitle: "Tanque 600 L Beige + Bomba Periférica KLD ½ HP + Automático",
      category: "tanques",
      group: "Combos Anti-Cortes",
      brand: "AquaFort + KLD",
      price: comboPrice("Combo Anti-Cortes 600L · Elevador", () => tb600 + kldBomba + autoTq - 12000),
      image: IMG.ac600Elevador,
      gallery: [IMG.ac600Elevador, IMG.tqBeige600, IMG.bombaKld, IMG.automaticoMetaplast],
      isCombo: true,
      freeShipping: true,
      badge: "Elevación",
      badgeTone: "sky",
      includes: [
        "1 × Tanque AquaFort Tricapa 600 L Beige",
        "1 × Bomba Periférica KLD ½ HP (KLDBO120)",
        "1 × Automático Eléctrico Metaplast 1,5 m",
      ],
      specs: ["Sube agua al tanque elevado sin esfuerzo", "Envío gratis en cobertura"],
      keywords: "combo anti cortes anticortes 600 elevador beige bomba kld automatico metaplast",
    })
  );

  addAntiCorte(
    push({
      id: "combo-anticortes-600-presion",
      title: "Combo Anti-Cortes 600 L · Presión",
      subtitle: "Tanque 600 L Beige + Presurizadora Daewoo 9M + Automático",
      category: "tanques",
      group: "Combos Anti-Cortes",
      brand: "AquaFort + Daewoo",
      price: comboPrice("Combo Anti-Cortes 600L · Presión", () => tb600 + daewooBomba + autoTq - 14000),
      image: IMG.ac600Presion,
      gallery: [IMG.ac600Presion, IMG.tqBeige600, IMG.bombaDaewoo, IMG.automaticoMetaplast],
      isCombo: true,
      freeShipping: true,
      badge: "Presión",
      badgeTone: "emerald",
      includes: [
        "1 × Tanque AquaFort Tricapa 600 L Beige",
        "1 × Bomba Presurizadora Daewoo 9M (DAEPRES100)",
        "1 × Automático Eléctrico Metaplast 1,5 m",
      ],
      specs: ["Duchas con excelente presión en hasta 2 baños", "Automática y silenciosa"],
      keywords: "combo anti cortes anticortes 600 presion presurizadora daewoo automatico metaplast",
    })
  );

  addAntiCorte(
    push({
      id: "combo-anticortes-600-doble",
      title: "Combo Anti-Cortes 600 L · Doble Bomba",
      subtitle: "Tanque 600 L Beige + Periférica KLD + Presurizadora Daewoo + Automático",
      category: "tanques",
      group: "Combos Anti-Cortes",
      brand: "AquaFort Full",
      price: comboPrice("Combo Anti-Cortes 600L · Doble Bomba", () => tb600 + kldBomba + daewooBomba + autoTq - 27000),
      image: IMG.ac600Doble,
      gallery: [IMG.ac600Doble, IMG.tqBeige600, IMG.bombaKld, IMG.bombaDaewoo, IMG.automaticoMetaplast],
      isCombo: true,
      freeShipping: true,
      badge: "Full",
      badgeTone: "amber",
      includes: [
        "1 × Tanque AquaFort Tricapa 600 L Beige",
        "1 × Bomba Periférica KLD ½ HP",
        "1 × Bomba Presurizadora Daewoo 9M",
        "1 × Automático Eléctrico Metaplast 1,5 m",
      ],
      specs: ["Eleva al tanque y presuriza toda la casa", "Ahorro máximo en combo completo"],
      keywords: "combo anti cortes anticortes 600 doble bomba kld daewoo metaplast full",
    })
  );

  // Tricapa Beige (10 models — cada formato Slim / Chato / Capacidad con su foto real)
  const tricapaModels: Array<[string, string, string, string, string?]> = [
    ["AquaFort - TRIC 300L Beige", "Tanque Tricapa 300 L Beige", "Ø 71 × 86 cm", IMG.tqBeige300],
    ["AquaFort - TRIC 500L Beige", "Tanque Tricapa 500 L Beige", "Ø 82 × 100 cm", IMG.tqBeige, "Más vendido"],
    ["AquaFort - TRIC (Slim) 500L Beige", "Tanque Tricapa 500 L Slim Beige", "Ø 72 × 138 cm", IMG.tqBeigeSlim, "Angosto"],
    ["AquaFort - TRIC 600L Beige", "Tanque Tricapa 600 L Beige", "Ø 84 × 120 cm", IMG.tqBeige600],
    ["AquaFort - Chato TRIC 700L Beige", "Tanque Tricapa 700 L Chato Beige", "Ø 135 × 70 cm", IMG.tqBeige700Chato, "Bajo"],
    ["AquaFort - TRIC 750L Beige", "Tanque Tricapa 750 L Beige", "Ø 105 × 100 cm", IMG.tqBeige750],
    ["AquaFort - TRIC 1000L Beige", "Tanque Tricapa 1000 L Beige", "Ø 99 × 147 cm", IMG.tqBeige1000, "Más vendido"],
    ["AquaFort - Chato TRIC 1000L Beige", "Tanque Tricapa 1000 L Chato Beige", "Ø 145 × 75 cm", IMG.tqBeige1000Chato, "Patagónico"],
    ["AquaFort - TRIC 2000L Beige", "Tanque Tricapa 2000 L Beige", "Ø 130 × 180 cm", IMG.tqBeige2000],
    ["AquaFort - TRIC 3000L Beige", "Tanque Tricapa 3000 L Beige", "Ø 154 × 170 cm", IMG.tqBeige2000],
  ];
  for (const [exact, title, dims, image, badge] of tricapaModels) {
    mkProductItem(exact, {
      title,
      subtitle: `Capa interior antibacteriana · Protección UV · ${dims}`,
      category: "tanques",
      group: "Tricapa Beige",
      brand: "AquaFort",
      dimensions: dims,
      image,
      badge,
      badgeTone: badge === "Más vendido" ? "amber" : "sky",
      freeShipping: true,
      specs: ["15 años de garantía escrita", "Incluye tapa rosca, brida y aireador", "Polietileno 100% virgen tricapa"],
    });
  }

  // Cuatricapa (7 models — foto real por forma/capacidad)
  const cuatriModels: Array<[string, string, string, string, string?]> = [
    ["AquaFort - CUATR 500L", "Tanque Cuatricapa 500 L", "Ø 84 × 100 cm", IMG.tqCuatricapa],
    ["AquaFort - CUATR (Slim) 500L", "Tanque Cuatricapa 500 L Slim", "Ø 72 × 138 cm", IMG.tqCuatriSlim, "Angosto"],
    ["AquaFort - CUATR 600L", "Tanque Cuatricapa 600 L", "Ø 84 × 120 cm", IMG.tqCuatri600],
    ["AquaFort - CUATR 750L", "Tanque Cuatricapa 750 L", "Ø 105 × 100 cm", IMG.tqCuatri750],
    ["AquaFort - CUATR 1000L", "Tanque Cuatricapa 1000 L", "Ø 99 × 147 cm", IMG.tqCuatri1000, "Top"],
    ["AquaFort - Chato CUATR 1000L", "Tanque Cuatricapa 1000 L Chato", "Ø 145 × 75 cm", IMG.tqCuatriChato, "Patagónico"],
    ["AquaFort - CUATR 3000L", "Tanque Cuatricapa 3000 L", "Ø 154 × 170 cm", IMG.tqCuatri3000],
  ];
  for (const [exact, title, dims, image, badge] of cuatriModels) {
    mkProductItem(exact, {
      title,
      subtitle: `4 capas · Máxima aislación térmica · ${dims}`,
      category: "tanques",
      group: "Cuatricapa 4 Capas",
      brand: "AquaFort",
      dimensions: dims,
      image,
      badge,
      badgeTone: badge === "Top" ? "amber" : "sky",
      freeShipping: true,
      specs: ["15 años de garantía escrita", "4 capas protectoras de alta densidad", "Incluye tapa, brida y aireador"],
    });
  }

  // Bicapa Negro (7 models — Slim angosto, Chato bajo y formatos estándar)
  const bicapaModels: Array<[string, string, string, string, string?]> = [
    ["AquaFort - BIC 300L", "Tanque Bicapa 300 L Negro", "Ø 68 × 85 cm", IMG.tqBicapa300],
    ["AquaFort - BIC 500L", "Tanque Bicapa 500 L Negro", "Ø 82 × 100 cm", IMG.tqBicapa],
    ["AquaFort - BIC (Slim) 500L", "Tanque Bicapa 500 L Slim Negro", "Ø 72 × 138 cm", IMG.tqBicapaSlim, "Angosto"],
    ["AquaFort - BIC 600L", "Tanque Bicapa 600 L Negro", "Ø 84 × 120 cm", IMG.tqBicapa600],
    ["AquaFort - BIC 750L", "Tanque Bicapa 750 L Negro", "Ø 105 × 100 cm", IMG.tqBicapa750],
    ["AquaFort - BIC 1000L", "Tanque Bicapa 1000 L Negro", "Ø 99 × 147 cm", IMG.tqBicapa1000],
    ["AquaFort - Chato BIC 1000L", "Tanque Bicapa 1000 L Chato Negro", "Ø 145 × 75 cm", IMG.tqBicapaChato, "Patagónico"],
  ];
  for (const [exact, title, dims, image, badge] of bicapaModels) {
    mkProductItem(exact, {
      title,
      subtitle: `Línea económica resistente · 10 años de garantía · ${dims}`,
      category: "tanques",
      group: "Bicapa Negro",
      brand: "AquaFort",
      dimensions: dims,
      image,
      badge,
      badgeTone: "sky",
      freeShipping: true,
      specs: ["10 años de garantía oficial", "Opción económica de gran resistencia", "Incluye tapa rosca y brida"],
    });
  }

  // Cisterna (7 models — cada capacidad con su forma real)
  const cisternaModels: Array<[string, string, string, string, string?]> = [
    ["AQUAFORT - CISTERNA 300L", "Tanque Cisterna 300 L", "Ø 71 × 86 cm", IMG.tqCisterna300],
    ["AQUAFORT - CISTERNA 500L", "Tanque Cisterna 500 L", "Ø 84 × 100 cm", IMG.tqCisterna500, "Más vendido"],
    ["AquaFort - CISTERNA (Slim) 500L", "Tanque Cisterna 500 L Slim", "Ø 72 × 138 cm", IMG.tqCisternaSlim, "Angosto"],
    ["AQUAFORT - CISTERNA 600L", "Tanque Cisterna 600 L", "Ø 84 × 120 cm", IMG.tqCisterna600],
    ["AQUAFORT - CISTERNA 750L", "Tanque Cisterna 750 L", "Ø 105 × 100 cm", IMG.tqCisterna750],
    ["AQUAFORT - CISTERNA 1000L", "Tanque Cisterna 1000 L", "Ø 99 × 147 cm", IMG.tqCisterna1000, "Top"],
    ["AQUAFORT - CISTERNA 3000L", "Tanque Cisterna 3000 L", "Ø 154 × 170 cm", IMG.tqCisterna],
  ];
  for (const [exact, title, dims, image, badge] of cisternaModels) {
    mkProductItem(exact, {
      title,
      subtitle: `Instalación a nivel o enterrada · Reserva contra cortes · ${dims}`,
      category: "tanques",
      group: "Cisternas",
      brand: "AquaFort",
      dimensions: dims,
      image,
      badge,
      badgeTone: badge === "Más vendido" ? "amber" : "sky",
      freeShipping: true,
      specs: ["Estructura reforzada para nivel o enterrado", "Ideal con bomba elevadora o presurizadora"],
    });
  }

  // Bases Malladas & Accesorios (8 fotos reales y distintas — sin base gris no mallada)
  mkProductItem("Base Hierro Reforzada Mallada 98 cms", {
    title: "Base Hierro Mallada Homologada",
    subtitle: "Medidas 70 / 72 / 98 / 113 cm · Para tanques de 300 a 1000 L",
    category: "tanques",
    group: "Bases y Accesorios",
    brand: "Zono",
    dimensions: "70 a 113 cm",
    image: IMG.baseMallada,
    badge: "Homologada",
    badgeTone: "emerald",
    specs: ["Apoyo 100% plano para mantener la garantía de fábrica", "Disponible en 70, 72, 98 y 113 cm"],
    extraKeywords: "base hierro mallada 70 72 98 113 soporte tanque",
  });
  mkProductItem("Base Hierro Super Reforzada 145 cms", {
    title: "Base Súper Reforzada 145 cm",
    subtitle: "Para tanques Chatos 700 L y 1000 L",
    category: "tanques",
    group: "Bases y Accesorios",
    brand: "Zono",
    dimensions: "Ø 145 cm",
    image: IMG.baseSuper145,
    specs: ["Especial para tanques patagónicos / chatos de gran diámetro"],
  });
  mkProductItem('Flotante Eco Varilla Plástica 1/2"', {
    title: 'Flotante Eco Plástico 1/2"',
    subtitle: "Válvula de llenado económica para tanque o cisterna",
    category: "tanques",
    group: "Bases y Accesorios",
    image: IMG.flotante,
  });
  mkProductItem("Flotante Completo Varilla Bronce Rao 1/2", {
    title: "Flotante Bronce RAO (1/2\" o 3/4\")",
    subtitle: "Boya roja + varilla de bronce · Alta durabilidad y cierre firme",
    category: "tanques",
    group: "Bases y Accesorios",
    brand: "RAO",
    image: IMG.flotanteRao,
  });
  mkProductItem("AUTOMATICO TANQUE/CISTERNA - MP (1,5m)", {
    title: "Automático Eléctrico Metaplast (1,5 m)",
    subtitle: "Cable de 1,5 m · Corte automático por nivel para tanque o cisterna",
    category: "tanques",
    group: "Bases y Accesorios",
    brand: "Metaplast",
    image: IMG.automaticoMetaplast,
    extraKeywords: "automatico metaplast electrico flotante nivel tanque cisterna",
  });
  mkProductItem("Filtro completo Standard para Tanque Rotoplas (131033)", {
    title: "Filtro Completo Rotoplas para Tanque",
    subtitle: "Carcasa + cartucho · Retiene sedimentos y sarro · Estándar / F95",
    category: "tanques",
    group: "Bases y Accesorios",
    brand: "Rotoplas",
    image: IMG.filtroCompleto,
  });
  mkProductItem("CARTUCHO REPUESTO PARA FILTRO (F95) UNIVERSAL", {
    title: "Cartucho Repuesto Filtro F95 Universal",
    subtitle: 'Medida universal 10" · Retención de 20 micrones',
    category: "tanques",
    group: "Bases y Accesorios",
    image: IMG.cartucho,
  });
  mkProductItem("Tapa Rosca C/ARO", {
    title: "Tapa Rosca con Aro para Tanque",
    subtitle: "Repuesto original Gavaplast con aro roscado hermético",
    category: "tanques",
    group: "Bases y Accesorios",
    brand: "Gavaplast",
    image: IMG.tapaRosca,
    extraKeywords: "tapa rosca aro gavaplast repuesto tanque",
  });

  // =========================================================================
  // 2. BIODIGESTORES Y CÁMARAS BIOFORT (COMBOS 15% OFF INCLUYENDO 750L!)
  // =========================================================================
  const bio500 = priceOf("BioFort - Biodigestor 500L");
  const bio600 = priceOf("BioFort - Biodigestor 600L");
  const bio750 = priceOf("BioFort - Biodigestor 750L");
  const bio1000 = priceOf("BioFort - Biodigestor 1000L");
  const bioAuto700 = priceOf("BioFort - Autolimpiable 700L");
  const sep500 = priceOf("BioFort - Séptica 500L");
  const sep600 = priceOf("BioFort - Séptica 600L");
  const sep750 = priceOf("BioFort - Séptica 750L");
  const sep1000 = priceOf("BioFort - Séptica 1000L");
  const lodos = priceOf("BioFort - Registro Lodos");
  const cii = priceOf("WP Kit cámara de inspección CII");
  const biolam = priceOf("Biolam - Concentrado Enzimático 500g");
  const desWP = priceOf("WP - Camara Desengrasadora C/canasto");

  const bioCombos: CatalogItem[] = [];
  const addBioCombo = (
    id: string,
    title: string,
    subtitle: string,
    price: number,
    includes: string[],
    image: string,
    badge?: string,
    badgeTone: CatalogItem["badgeTone"] = "emerald"
  ) => {
    const it = push({
      id,
      title,
      subtitle,
      category: "biodigestores",
      group: "Combos BioFort 15% OFF",
      brand: "BioFort",
      price,
      image,
      isCombo: true,
      freeShipping: true,
      badge: badge || "15% OFF",
      badgeTone,
      includes,
      specs: [
        "15% OFF ya aplicado en contado / transferencia",
        "5 años de garantía directa de fábrica",
        desWP > 0
          ? `Opcional cocina: sumá Desengrasadora WP c/ canasto por ${formatMoneyInline(Math.round(desWP * 0.85))} (15% OFF)`
          : "Solución definitiva sin cloacas",
      ],
      keywords: normalizeText(`combo biofort biodigestor septica inspeccion biolam 15 off ${title} ${subtitle}`),
    });
    if (it) bioCombos.push(it);
  };

  addBioCombo(
    "combo-bio-500",
    "Combo BioFort 500 L (15% OFF)",
    "1.000 L totales · Hasta 6 personas · Listo para instalar",
    comboPrice("Combo Bio 500L", () => (bio500 + sep500 + cii + biolam) * 0.85),
    ["1 × Biodigestor Convencional BioFort 500 L", "1 × Cámara Séptica BioFort 500 L", "1 × Cámara de Inspección WP", "1 × Biolam Enzimático 500 g"],
    IMG.bioComboConv,
    "15% OFF"
  );
  addBioCombo(
    "combo-bio-600",
    "Combo BioFort 600 L (15% OFF)",
    "1.200 L totales · Hasta 8 personas · El más elegido",
    comboPrice("Combo Bio 600L", () => (bio600 + sep600 + cii + biolam) * 0.85),
    ["1 × Biodigestor Convencional BioFort 600 L", "1 × Cámara Séptica BioFort 600 L", "1 × Cámara de Inspección WP", "1 × Biolam Enzimático 500 g"],
    IMG.bioComboConv,
    "Más elegido",
    "amber"
  );
  addBioCombo(
    "combo-bio-750",
    "Combo BioFort 750 L (15% OFF)",
    "1.500 L totales · Hasta 10 personas · Listo para instalar",
    Math.round((bio750 + sep750 + cii + biolam) * 0.85),
    ["1 × Biodigestor Convencional BioFort 750 L", "1 × Cámara Séptica BioFort 750 L", "1 × Cámara de Inspección WP", "1 × Biolam Enzimático 500 g"],
    IMG.bioComboConv,
    "15% OFF"
  );
  addBioCombo(
    "combo-bio-1000",
    "Combo BioFort 1000 L (15% OFF)",
    "2.000 L totales · Hasta 13 personas · Uso familiar intensivo",
    Math.round((bio1000 + sep1000 + cii + biolam) * 0.85),
    ["1 × Biodigestor Convencional BioFort 1000 L", "1 × Cámara Séptica BioFort 1000 L", "1 × Cámara de Inspección WP", "1 × Biolam Enzimático 500 g"],
    IMG.bioComboConv,
    "Familiar",
    "sky"
  );
  addBioCombo(
    "combo-bio-auto-700",
    "Combo Autolimpiable 700 L (15% OFF)",
    "Purga fácil por válvula · Sin camión atmosférico",
    comboPrice("Combo Autolimpiante", () => (bioAuto700 + lodos + cii + biolam) * 0.85),
    ["1 × Biodigestor Autolimpiable 700 L", "1 × Registro de Lodos BioFort", "1 × Cámara de Inspección WP", "1 × Biolam Enzimático 500 g"],
    IMG.bioComboAuto,
    "Sin atmosférico",
    "emerald"
  );

  // Biodigestores individuales
  const bioIndiv: Array<[string, string, string, string, string?]> = [
    ["BioFort - Biodigestor 500L", "Biodigestor BioFort 500 L", "Ø 84 × 105 cm", IMG.bio500],
    ["BioFort - Biodigestor 600L", "Biodigestor BioFort 600 L", "Ø 84 × 120 cm", IMG.bio600],
    ["BioFort - Biodigestor 750L", "Biodigestor BioFort 750 L", "Ø 105 × 100 cm", IMG.bio1000],
    ["BioFort - Biodigestor 1000L", "Biodigestor BioFort 1000 L", "Ø 99 × 147 cm", IMG.bio1000],
    ["BioFort - Biodigestor 3000L", "Biodigestor BioFort 3000 L", "Ø 154 × 170 cm", IMG.bio1000],
    ["BioFort - Autolimpiable 700L", "Biodigestor Autolimpiable 700 L", "Base cónica c/ válvula purga", IMG.bioAuto700, "Sin atmosférico"],
  ];
  for (const [exact, title, dims, image, badge] of bioIndiv) {
    mkProductItem(exact, {
      title,
      subtitle: `Polietileno de alta densidad · ${dims}`,
      category: "biodigestores",
      group: "Biodigestores Individuales",
      brand: "BioFort",
      dimensions: dims,
      image,
      badge,
      badgeTone: "emerald",
      freeShipping: true,
      specs: ["5 años de garantía de fábrica", "Llevándolo en combo completo tenés 15% OFF"],
    });
  }

  // Cámaras Sépticas (capacidades con foto BioFort)
  const septicas: Array<[string, string, string, string, string?]> = [
    ["BioFort - Séptica 300L", "Cámara Séptica BioFort 300 L", "Ø 71 × 86 cm", IMG.sep500],
    ["BioFort - Séptica 500L", "Cámara Séptica BioFort 500 L", "Ø 84 × 100 cm", IMG.sep500, "Top"],
    ["BioFort - Séptica 600L", "Cámara Séptica BioFort 600 L", "Ø 84 × 120 cm", IMG.sep600],
    ["BioFort - Séptica 750L", "Cámara Séptica BioFort 750 L", "Ø 105 × 100 cm", IMG.sep750],
    ["BioFort - Séptica 1000L", "Cámara Séptica BioFort 1000 L", "Ø 99 × 147 cm", IMG.sep1000],
    ["BioFort - Séptica 3000L", "Cámara Séptica BioFort 3000 L", "Ø 154 × 170 cm", IMG.sep3000],
  ];
  for (const [exact, title, dims, image, badge] of septicas) {
    mkProductItem(exact, {
      title,
      subtitle: `Decantación primaria · Hermética y liviana · ${dims}`,
      category: "biodigestores",
      group: "Cámaras Sépticas",
      brand: "BioFort",
      dimensions: dims,
      image,
      badge,
      badgeTone: "amber",
      freeShipping: true,
    });
  }

  // Desengrasadoras & Accesorios sanitarios (todos con su foto real)
  mkProductItem("WP - Camara Desengrasadora C/canasto", {
    title: "Cámara Desengrasadora WP con Canasto",
    subtitle: "Canasto extraíble para fácil limpieza de grasas de cocina",
    category: "biodigestores",
    group: "Desengrasadoras y Mantenimiento",
    brand: "WP",
    image: IMG.desengWP,
    badge: "Top",
    badgeTone: "amber",
  });
  mkProductItem("BioFort - Desengrasadora 70L (C110)", {
    title: "Cámara Desengrasadora BioFort 70 L",
    subtitle: "Ø 53 × 67 cm · Conexión caño 110 o 50 mm",
    category: "biodigestores",
    group: "Desengrasadoras y Mantenimiento",
    brand: "BioFort",
    dimensions: "Ø 53 × 67 cm",
    image: IMG.deseng70,
  });
  mkProductItem("BioFort - Registro Lodos", {
    title: "Registro de Lodos BioFort",
    subtitle: "Complemento de purga para Biodigestor Autolimpiable",
    category: "biodigestores",
    group: "Desengrasadoras y Mantenimiento",
    brand: "BioFort",
    image: IMG.lodos,
  });
  mkProductItem("WP Kit cámara de inspección CII", {
    title: "Kit Cámara de Inspección WP (CII)",
    subtitle: "Acceso rápido a cañerías de desagüe 110 mm",
    category: "biodigestores",
    group: "Desengrasadoras y Mantenimiento",
    brand: "WP",
    image: IMG.wpInspeccion,
  });
  mkProductItem("Biolam - Concentrado Enzimático 500g", {
    title: "Biolam Concentrado Enzimático 500 g",
    subtitle: "Bacterias activas · Degrada sólidos y elimina olores",
    category: "biodigestores",
    group: "Desengrasadoras y Mantenimiento",
    brand: "Biolam",
    image: IMG.biolam500,
  });
  mkProductItem("Lusqtoff - Aerosol lubricante", {
    title: "Aerosol Lubricante Lusqtoff",
    subtitle: "Facilita el acople de uniones de caños Awaduct 110 mm",
    category: "biodigestores",
    group: "Desengrasadoras y Mantenimiento",
    brand: "Lusqtoff",
    image: IMG.lusqtoffLub,
  });

  // =========================================================================
  // 3. TERMOTANQUES WILL Y UNIVERSAL (SIN COOPER NI SIRENA)
  // =========================================================================
  const willModels: Array<[string, string, string, string, string?]> = [
    ["Will - Termotanque ELÉCTRICO 25L (TCE25) Sup/Inf", "Termotanque Eléctrico Will 25 L", "Ø 37 × 45 cm", "1–2 pers."],
    ["Will - Termotanque ELÉCTRICO 50L (TCE50) Sup/Inf", "Termotanque Eléctrico Will 50 L", "Ø 37 × 73 cm", "2–3 pers.", "Top"],
    ["Will - Termotanque ELÉCTRICO 80L (TCE80) Sup/Inf", "Termotanque Eléctrico Will 80 L", "Ø 37 × 105 cm", "3–4 pers.", "Más vendido"],
    ["Will - Termotanque ELÉCTRICO 100L (TCE100) Sup/Inf", "Termotanque Eléctrico Will 100 L", "Ø 37 × 120 cm", "4–5 pers."],
  ];
  for (const [exact, title, dims, usage, badge] of willModels) {
    mkProductItem(exact, {
      title,
      subtitle: `220 V · 1500 W · Doble conexión (Sup./Inf.) · ${dims} · Ideal ${usage}`,
      category: "termotanques",
      group: "Will Eléctricos",
      brand: "Will",
      dimensions: dims,
      image: IMG.termoWill,
      badge,
      badgeTone: "amber",
      freeShipping: true,
      specs: ["12 meses de garantía oficial", "Se enchufa a tomacorriente estándar de 220 V", "Apto para colgar o apoyar"],
    });
  }

  const univElecModels: Array<[string, string, string, string, string, string?]> = [
    ["Universal - Termotanque ELÉCTRICO 40L (TUE40) S. Superior", "Termotanque Eléctrico Universal 40 L", "Ø 43 × 42 cm", "1500 W", IMG.termoUniv40],
    ["Universal - Termotanque ELÉCTRICO 60L (TUE60) S. Superior", "Termotanque Eléctrico Universal 60 L", "Ø 43 × 60 cm", "2000 W", IMG.termoUniv60],
    ["Universal - Termotanque ELÉCTRICO 90L (TUE90) S. Superior", "Termotanque Eléctrico Universal 90 L", "Ø 43 × 84 cm", "2000 W", IMG.termoUniv90, "Top"],
    ["Universal - Termotanque ELÉCTRICO 130L (TUE130) S. Superior", "Termotanque Eléctrico Universal 130 L", "Ø 43 × 110 cm", "2000 W", IMG.termoUniv90],
  ];
  for (const [exact, title, dims, power, image, badge] of univElecModels) {
    mkProductItem(exact, {
      title,
      subtitle: `Smart Power · Salida Superior · ${power} · ${dims}`,
      category: "termotanques",
      group: "Universal Eléctricos",
      brand: "Universal",
      dimensions: dims,
      image,
      badge,
      badgeTone: "sky",
      freeShipping: true,
      specs: ["Tanque interior de acero enlozado", "Garantía oficial Universal", "Envío gratis en cobertura"],
    });
  }

  const univGasModels: Array<[string, string, string, string, string?]> = [
    ["UNIVERSAL - TERMOTANQUE BIGAS 55L (TU55) S. SUPERIOR", "Termotanque a Gas Universal Bigas 55 L", "Ø 43 × 82 cm", "4650 kcal", "Bigas GN/GE"],
    ["Universal - Termotanque BIGAS 80L (TU80) S. Superior", "Termotanque a Gas Universal Bigas 80 L", "Ø 43 × 110 cm", "6000 kcal", "Bigas GN/GE"],
  ];
  for (const [exact, title, dims, kcal, badge] of univGasModels) {
    mkProductItem(exact, {
      title,
      subtitle: `Gas Natural o Envasado · ${kcal} · Salida Superior · ${dims}`,
      category: "termotanques",
      group: "Universal a Gas Bigas",
      brand: "Universal",
      dimensions: dims,
      image: IMG.termoGas,
      badge,
      badgeTone: "red",
      freeShipping: true,
      specs: ["Apto Gas Natural y Gas Envasado (Bigas)", "Triple sistema de seguridad", "Garantía oficial Universal"],
    });
  }

  // =========================================================================
  // 4. JARDÍN Y EXTERIOR GARDEN LIFE (MIAMI, TOLIX, SKARPO — NUNCA "COLOMBRARO")
  // =========================================================================
  const miN = priceOf("GardenLife - Sillón Miami Negro (F785001E)");
  const miB = priceOf("GardenLife - Sillón Miami Blanco (F785000)");
  const puN = priceOf("GardenLife - Mesa Puket Negra (F435001E)");
  const puB = priceOf("GardenLife - Mesa Puket Blanca (F435000)");
  const mesaC = priceOf("Colombraro - Mesa Country Rectangular Negra (4316)");
  const posapiesC = priceOf("Colombraro - Posapies Country Negro (4409)");

  const miamiShowcaseCombos: CatalogItem[] = [];
  const addMiamiCombo = (
    id: string,
    title: string,
    subtitle: string,
    price: number,
    image: string,
    includes: string[],
    badge: string,
    badgeTone: CatalogItem["badgeTone"] = "emerald"
  ) => {
    const it = push({
      id,
      title,
      subtitle,
      category: "jardin",
      group: "Combos Miami + Puket y Country",
      brand: "Garden Life",
      price,
      image,
      isCombo: true,
      isLifestylePhoto: true,
      freeShipping: true,
      badge,
      badgeTone,
      includes,
      specs: ["Polipropileno de alta resistencia con protección UV", "Envío gratis en cobertura · Pagás al recibir"],
      keywords: normalizeText(`miami sillon jardin exterior pileta combo puket mesa country posapies ${title} ${subtitle}`),
    });
    if (it) miamiShowcaseCombos.push(it);
  };

  addMiamiCombo(
    "combo-miami-negro-puket",
    "2 Sillones Miami Negros + Mesa Puket",
    "Juego clásico para galería, balcón o pileta · Envío gratis",
    comboPrice("Combo Miami Negro x2 + Puket Negra", () => miN * 2 + puN),
    IMG.miamiPuketNegra,
    ["2 × Sillón Miami Negro Garden Life", "1 × Mesa Puket Negra Garden Life"],
    "Más vendido",
    "amber"
  );
  addMiamiCombo(
    "combo-miami-blanco-puket",
    "2 Sillones Miami Blancos + Mesa Puket",
    "Juego luminoso para exterior y pileta · Envío gratis",
    comboPrice("Combo Miami Blanco x2 + Puket Blanca", () => miB * 2 + puB),
    IMG.miamiPuketBlanca,
    ["2 × Sillón Miami Blanco Garden Life", "1 × Mesa Puket Blanca Garden Life"],
    "Blanco Exterior",
    "sky"
  );
  addMiamiCombo(
    "combo-miami-posapies",
    "Sillón Miami + Posapiés Country",
    "Relax individual: 1 sillón Miami + 1 posapiés blancos",
    comboPrice("Combo Miami Blanco + Posapiés Country Blanco", () => miB + posapiesC - 4500),
    IMG.miamiPosapies,
    ["1 × Sillón Miami Blanco", "1 × Posapiés Country Blanco"],
    "Relax Individual",
    "sky"
  );
  addMiamiCombo(
    "combo-miami-mesa-country",
    "2 Sillones Miami + Mesa Country",
    "2 sillones Miami + mesa rectangular Country blanca",
    comboPrice("Combo Miami Blanco x2 + Mesa Country Blanca", () => miB * 2 + mesaC - 47400),
    IMG.miamiMesaCountry,
    ["2 × Sillón Miami Blancos", "1 × Mesa Country Rectangular Blanca"],
    "Juego de Mesa",
    "emerald"
  );
  addMiamiCombo(
    "combo-miami-2-posapies",
    "2 Sillones Miami + 2 Posapiés Country",
    "Doble relax para jardín o pileta · Envío gratis",
    comboPrice("Combo Miami Blanco x2 + 2 Posapiés Country Blancos", () => miB * 2 + posapiesC * 2 - 48900),
    IMG.miamiDosPosapies,
    ["2 × Sillón Miami Blancos", "2 × Posapiés Country Blancos"],
    "Doble Relax",
    "emerald"
  );
  addMiamiCombo(
    "combo-miami-country-completo",
    "Combo Country Completo (5 piezas)",
    "2 Sillones Miami + 2 Posapiés + Mesa Country Blanca",
    comboPrice("Combo Miami Blanco x2 + 2 Posapiés + Mesa Country Blanca", () => miB * 2 + posapiesC * 2 + mesaC - 56400),
    IMG.miamiFullCountry,
    ["2 × Sillón Miami Blancos", "2 × Posapiés Country Blancos", "1 × Mesa Country Rectangular Blanca"],
    "Combo Completo ★",
    "amber"
  );

  // Miami packs & unitarios (NEVER print "Colombraro"!)
  mkProductItem("GardenLife - Sillón Miami Negro (F785001E)", {
    title: "Sillón Miami Negro (x1)",
    subtitle: "Apilable, liviano y resistente para exterior · Envío gratis",
    category: "jardin",
    group: "Sillones y Mesas Miami",
    brand: "Garden Life",
    image: IMG.miamiNegro,
    isLifestylePhoto: true,
    freeShipping: true,
  });
  mkProductItem("GardenLife - Sillón Miami Blanco (F785000)", {
    title: "Sillón Miami Blanco (x1)",
    subtitle: "Apilable, liviano y resistente para exterior · Envío gratis",
    category: "jardin",
    group: "Sillones y Mesas Miami",
    brand: "Garden Life",
    image: IMG.miamiBlanco,
    isLifestylePhoto: true,
    freeShipping: true,
  });
  push({
    id: "pack-miami-negro-x2",
    title: "Pack x2 Sillones Miami Negros",
    subtitle: "Ahorro llevando el par · Envío gratis",
    category: "jardin",
    group: "Sillones y Mesas Miami",
    brand: "Garden Life",
    price: comboPrice("Pack Miami Negro x2", () => miN * 2),
    image: IMG.miamiPackNegro,
    isCombo: true,
    isLifestylePhoto: true,
    freeShipping: true,
    badge: "Ahorro",
    badgeTone: "emerald",
    includes: ["2 × Sillón Miami Negro Garden Life"],
    keywords: "pack x2 sillones miami negro jardin exterior",
  });
  push({
    id: "pack-miami-blanco-x2",
    title: "Pack x2 Sillones Miami Blancos",
    subtitle: "Ahorro llevando el par · Envío gratis",
    category: "jardin",
    group: "Sillones y Mesas Miami",
    brand: "Garden Life",
    price: comboPrice("Pack Miami Blanco x2", () => miB * 2),
    image: IMG.miamiPackBlanco,
    isCombo: true,
    isLifestylePhoto: true,
    freeShipping: true,
    badge: "Ahorro",
    badgeTone: "emerald",
    includes: ["2 × Sillón Miami Blanco Garden Life"],
    keywords: "pack x2 sillones miami blanco jardin exterior",
  });
  mkProductItem("GardenLife - Mesa Puket Negra (F435001E)", {
    title: "Mesa Puket Negra",
    subtitle: "Mesa auxiliar redonda para jardín y galería",
    category: "jardin",
    group: "Sillones y Mesas Miami",
    brand: "Garden Life",
    image: IMG.puketNegra,
    isLifestylePhoto: true,
  });
  mkProductItem("GardenLife - Mesa Puket Blanca (F435000)", {
    title: "Mesa Puket Blanca",
    subtitle: "Mesa auxiliar redonda para jardín y galería",
    category: "jardin",
    group: "Sillones y Mesas Miami",
    brand: "Garden Life",
    image: IMG.puketBlanca,
    isLifestylePhoto: true,
  });
  mkProductItem("Colombraro - Mesa Country Rectangular Negra (4316)", {
    title: "Mesa Country Rectangular (Negra o Blanca)",
    subtitle: "Mesa baja rectangular para exterior · Disponible en Negro y Blanco",
    category: "jardin",
    group: "Sillones y Mesas Miami",
    brand: "Línea Country",
    image: IMG.mesaCountry,
    isLifestylePhoto: true,
    colors: [
      { name: "Blanco", hex: "#FFFFFF" },
      { name: "Negro", hex: "#111827" },
    ],
    extraKeywords: "mesa country rectangular blanca negra jardin",
  });
  mkProductItem("Colombraro - Posapies Country Negro (4409)", {
    title: "Posapiés Country (Negro o Blanco)",
    subtitle: "Apilable · Compañero ideal del Sillón Miami",
    category: "jardin",
    group: "Sillones y Mesas Miami",
    brand: "Línea Country",
    image: IMG.posapiesCountry,
    isLifestylePhoto: true,
    colors: [
      { name: "Blanco", hex: "#FFFFFF" },
      { name: "Negro", hex: "#111827" },
    ],
    extraKeywords: "posapies apoyapies country blanco negro jardin",
  });

  // Sillas Tolix 100% Plásticas (Matrix Negro/Blanco/Rojo x1, x2, x4, x6, x8)
  const txN1 = priceOf("GardenLife - Silla Tolix Plástica Negra");
  const txB1 = priceOf("GardenLife - Silla Tolix Plástica Blanca");
  const txR1 = priceOf("GardenLife - Silla Tolix Plástica Roja");

  const mkTolix = (
    color: "Negra" | "Blanca" | "Roja",
    qty: number,
    price: number,
    image: string,
    badge?: string
  ): CatalogItem | null => {
    if (!(price > 0)) return null;
    const isPack = qty > 1;
    const title = isPack ? `Pack x${qty} Sillas Tolix ${color}s` : `Silla Tolix Plástica ${color} (x1)`;
    return push({
      id: `tolix-${color.toLowerCase()}-x${qty}`,
      title,
      subtitle: "100% polipropileno reforzado (NO se oxida) · 85 × 46 × 44 cm · Soporta 140 kg",
      category: "jardin",
      group: "Sillas Tolix Plásticas",
      brand: "Garden Life",
      dimensions: "85 × 46 × 44 cm",
      price,
      image,
      isCombo: isPack,
      isLifestylePhoto: isPack,
      freeShipping: isPack,
      badge: badge || (qty === 1 ? "Nuevo" : undefined),
      badgeTone: qty === 4 ? "amber" : qty === 6 ? "emerald" : "sky",
      unitNote: isPack ? `${formatMoneyInline(Math.floor(price / qty))} c/u` : undefined,
      includes: isPack ? [`${qty} × Silla Tolix Plástica ${color} Garden Life`] : undefined,
      specs: [
        "100% polipropileno reforzado (NO es chapa)",
        "Apilables · Interior y exterior · 3,9 kg c/u",
        "Podés combinar colores en tu pack · 10+ u. precio especial",
      ],
      keywords: normalizeText(`silla tolix plastica ${color} pack x${qty} jardin comedor quincho bar`),
    });
  };

  const tolixSpecs: Array<{
    qty: number;
    label: string;
    badge?: string;
    nPrice: number;
    bPrice: number;
    rPrice: number;
    nImg: string;
    bImg: string;
    rImg: string;
  }> = [
    { qty: 1, label: "1 Silla (Unitaria)", nPrice: txN1, bPrice: txB1, rPrice: txR1, nImg: IMG.tolixNegro1, bImg: IMG.tolixBlanco1, rImg: IMG.tolixRojo1 },
    { qty: 2, label: "Pack x2 Sillas", nPrice: comboPrice("Pack Tolix Negra x2", () => txN1 * 2 - 5100), bPrice: comboPrice("Pack Tolix Blanca x2", () => txB1 * 2 - 5100), rPrice: comboPrice("Pack Tolix Roja x2", () => txR1 * 2 - 5100), nImg: IMG.tolixNegro2, bImg: IMG.tolixBlanco2, rImg: IMG.tolixRojo2 },
    { qty: 4, label: "Pack x4 Sillas", badge: "Más elegido", nPrice: comboPrice("Pack Tolix Negra x4", () => txN1 * 4 - 45100), bPrice: comboPrice("Pack Tolix Blanca x4", () => txB1 * 4 - 45100), rPrice: comboPrice("Pack Tolix Roja x4", () => txR1 * 4 - 45100), nImg: IMG.tolixNegro4, bImg: IMG.tolixBlanco4, rImg: IMG.tolixRojo4 },
    { qty: 6, label: "Pack x6 Sillas", badge: "Mejor valor", nPrice: comboPrice("Pack Tolix Negra x6", () => txN1 * 6 - 90100), bPrice: comboPrice("Pack Tolix Blanca x6", () => txB1 * 6 - 90100), rPrice: comboPrice("Pack Tolix Roja x6", () => txR1 * 6 - 90100), nImg: IMG.tolixNegro6, bImg: IMG.tolixBlanco6, rImg: IMG.tolixRojo6 },
    { qty: 8, label: "Pack x8 Sillas", badge: "Bar / Quincho", nPrice: comboPrice("Pack Tolix Negra x8", () => txN1 * 8 - 135100), bPrice: comboPrice("Pack Tolix Blanca x8", () => txB1 * 8 - 135100), rPrice: comboPrice("Pack Tolix Roja x8", () => txR1 * 8 - 135100), nImg: IMG.tolixNegro6, bImg: IMG.tolixBlanco6, rImg: IMG.tolixRojo6 },
  ];

  const tolixMatrix: TolixMatrixRow[] = tolixSpecs.map((row) => ({
    qty: row.qty,
    label: row.label,
    badge: row.badge,
    negro: mkTolix("Negra", row.qty, row.nPrice, row.nImg, row.badge),
    blanco: mkTolix("Blanca", row.qty, row.bPrice, row.bImg, row.badge),
    rojo: mkTolix("Roja", row.qty, row.rPrice, row.rImg, row.badge),
  }));

  // Skarpo & Sunset
  const skN = priceOf("GardenLife - Sillón Skarpo Negro (F790001E)");
  const skB = priceOf("GardenLife - Sillón Skarpo Blanco (F790000)");
  const suN = priceOf("GardenLife - Mesa Sunset Negra (F430001E)");
  const suB = priceOf("GardenLife - Mesa Sunset Blanca (F430000)");

  push({
    id: "combo-skarpo-negro-x2-sunset",
    title: "Combo x2 Skarpo Negros + Mesa Sunset",
    subtitle: "Diseño envolvente para galería y jardín · Envío gratis",
    category: "jardin",
    group: "Skarpo y Mesas Sunset",
    brand: "Garden Life",
    price: comboPrice("Combo Skarpo Negro x2 + Sunset Negra", () => skN * 2 + suN - 21800),
    image: IMG.skarpoNegroMesa,
    isCombo: true,
    isLifestylePhoto: true,
    freeShipping: true,
    badge: "Ahorro",
    badgeTone: "emerald",
    includes: ["2 × Sillón Skarpo Negro", "1 × Mesa Sunset Negra"],
    keywords: "skarpo sunset combo negro jardin exterior sillones mesa",
  });
  push({
    id: "combo-skarpo-blanco-x2-sunset",
    title: "Combo x2 Skarpo Blancos + Mesa Sunset",
    subtitle: "Diseño envolvente blanco para exterior · Envío gratis",
    category: "jardin",
    group: "Skarpo y Mesas Sunset",
    brand: "Garden Life",
    price: comboPrice("Combo Skarpo Blanco x2 + Sunset Blanca", () => skB * 2 + suB - 26800),
    image: IMG.skarpoBlancoMesa,
    isCombo: true,
    isLifestylePhoto: true,
    freeShipping: true,
    badge: "Ahorro",
    badgeTone: "emerald",
    includes: ["2 × Sillón Skarpo Blanco", "1 × Mesa Sunset Blanca"],
    keywords: "skarpo sunset combo blanco jardin exterior sillones mesa",
  });
  push({
    id: "combo-skarpo-negro-x4-sunset",
    title: "Combo x4 Skarpo Negros + Mesa Sunset",
    subtitle: "Juego grande para 4 personas · Envío gratis",
    category: "jardin",
    group: "Skarpo y Mesas Sunset",
    brand: "Garden Life",
    price: comboPrice("Combo Skarpo Negro x4 + Sunset Negra", () => skN * 4 + suN - 44600),
    image: IMG.skarpoNegroX4Mesa,
    isCombo: true,
    isLifestylePhoto: true,
    freeShipping: true,
    badge: "Familiar",
    badgeTone: "sky",
    includes: ["4 × Sillón Skarpo Negro", "1 × Mesa Sunset Negra"],
    keywords: "skarpo sunset x4 combo negro jardin exterior",
  });
  push({
    id: "pack-skarpo-negro-x2",
    title: "Pack x2 Sillones Skarpo Negros",
    subtitle: "El par con precio promocional · Envío gratis",
    category: "jardin",
    group: "Skarpo y Mesas Sunset",
    brand: "Garden Life",
    price: comboPrice("Pack Skarpo Negro x2", () => skN * 2 - 14900),
    image: IMG.skarpoNegroX2,
    isCombo: true,
    isLifestylePhoto: true,
    freeShipping: true,
    includes: ["2 × Sillón Skarpo Negro"],
    keywords: "pack x2 skarpo negro jardin",
  });
  mkProductItem("GardenLife - Sillón Skarpo Negro (F790001E)", {
    title: "Sillón Skarpo Negro (x1)",
    subtitle: "Diseño ergonómico envolvente para interior y exterior",
    category: "jardin",
    group: "Skarpo y Mesas Sunset",
    brand: "Garden Life",
    image: IMG.skarpoNegro,
    isLifestylePhoto: true,
  });
  mkProductItem("GardenLife - Sillón Skarpo Blanco (F790000)", {
    title: "Sillón Skarpo Blanco (x1)",
    subtitle: "Diseño ergonómico envolvente para interior y exterior",
    category: "jardin",
    group: "Skarpo y Mesas Sunset",
    brand: "Garden Life",
    image: IMG.skarpoBlanco,
    isLifestylePhoto: true,
  });
  mkProductItem("GardenLife - Mesa Sunset Negra (F430001E)", {
    title: "Mesa Sunset Negra",
    subtitle: "Mesa auxiliar exterior Garden Life",
    category: "jardin",
    group: "Skarpo y Mesas Sunset",
    brand: "Garden Life",
    image: IMG.sunsetNegro,
    isLifestylePhoto: true,
  });
  mkProductItem("GardenLife - Mesa Sunset Blanca (F430000)", {
    title: "Mesa Sunset Blanca",
    subtitle: "Mesa auxiliar exterior Garden Life",
    category: "jardin",
    group: "Skarpo y Mesas Sunset",
    brand: "Garden Life",
    image: IMG.sunsetBlanco,
    isLifestylePhoto: true,
  });

  // =========================================================================
  // 5. HOGAR, OBRA Y AGUA: ESCALERA 16 ESC., BOMBAS (SOLO KLD + DAEWOO), GRIFERÍA
  // =========================================================================
  const escaleraHero = mkProductItem(
    "GardenLife - Escalera Multifunción Alum 16 escalones (TE1700)",
    {
      title: "Escalera Multifunción Aluminio 16 Escalones (TE1700)",
      subtitle: "4×4 tramos · Hasta 4,24 m extensible · Modo tijera, andamio y plegada en 1,04 m",
      category: "hogar",
      group: "Escalera Multifunción",
      brand: "Garden Life",
      dimensions: "4,24 m ext. / 1,04 m pleg.",
      image: IMG.escaleraCover,
      gallery: [IMG.escaleraCover, IMG.escaleraPosiciones],
      badge: "Top Ventas",
      badgeTone: "amber",
      freeShipping: true,
      specs: [
        "Altura extensible: 4,24 m · Modo tijera: 2,08 m",
        "Plegada ocupa solo 1,04 m (entra en cualquier baúl)",
        "Aluminio liviano con trabas automáticas · Soporta 150 kg",
        "Envío gratis en cobertura · Pagás al recibir",
      ],
      extraKeywords: "escalera aluminio articulada multifuncion 16 escalones 4x4 andamio tijera extensible",
    }
  );

  const pumps: CatalogItem[] = [];
  const kldItem = mkProductItem("KLD - Bomba Periférica 1/2 HP (KLDBO120)", {
    title: "Bomba Periférica KLD ½ HP (KLDBO120)",
    subtitle: "Elevadora 220 V · 370 W · Turbina de bronce · Hasta 36 m / 36 L/min",
    category: "hogar",
    group: "Bombas de Agua",
    brand: "KLD",
    dimensions: "370 W · 36 m",
    image: IMG.bombaKld,
    badge: "Elevadora",
    badgeTone: "sky",
    specs: [
      "Turbina de bronce y bobinado de alto rendimiento",
      "Ideal para subir agua al tanque elevado",
      "Caudal máximo: 36 L/min · Altura manométrica: 36 m",
    ],
  });
  if (kldItem) pumps.push(kldItem);

  const daewooItem = mkProductItem("Daewoo - Bomba Presurizadora 9M (DAEPRES100)", {
    title: "Bomba Presurizadora Daewoo 9M (DAEPRES100)",
    subtitle: "Automática y silenciosa · Ideal para dar presión en hasta 2 baños",
    category: "hogar",
    group: "Bombas de Agua",
    brand: "Daewoo",
    dimensions: "9 m · Hasta 2 baños",
    image: IMG.bombaDaewoo,
    badge: "Presurizadora",
    badgeTone: "emerald",
    specs: [
      "Encendido automático por sensor de flujo al abrir la canilla",
      "Funcionamiento silencioso de bajo consumo",
      "Mejora notablemente la presión en duchas y calefones",
    ],
  });
  if (daewooItem) pumps.push(daewooItem);

  const griferia = mkProductItem("FW - 3367 GRIFERIA PULSE NEGRO MATE", {
    title: "Grifería Monocomando Flowater Pulse Negro Mate",
    subtitle: "Modelo FW 3367 · Cuerpo 100% bronce sólido · Diseño minimalista",
    category: "hogar",
    group: "Grifería de Cocina",
    brand: "Flowater",
    dimensions: "FW 3367",
    image: IMG.grifPulse,
    badge: "Bronce Sólido",
    badgeTone: "slate",
    specs: [
      "Cuerpo 100% bronce macizo con terminación Negro Mate",
      "Cartucho cerámico de cierre suave",
      "Incluye flexibles de conexión y fijación",
    ],
  });

  // =========================================================================
  // 6. PINTURAS E IMPERMEABILIZANTES (ZONO LÁTEX PRO + EQUILIBRIO)
  // =========================================================================
  const latex20Price = priceOf("Zono Látex Pro Lavable (20L)");
  const end4Price = priceOf("Equilibrio Enduído Int /Ext (4L)");
  const fij4Price = priceOf("Equilibrio Fijador Sellador (4L)");

  mkProductItem("Zono Látex Pro Lavable (20L)", {
    title: "Zono Látex Pro Lavable 20 L",
    subtitle: "Blanco Mate · Interior / Exterior · Alto poder cubritivo",
    category: "pinturas",
    group: "Látex y Combos Pintor",
    brand: "Zono",
    dimensions: "20 Litros",
    image: IMG.latex20,
    badge: "Más vendido",
    badgeTone: "amber",
    freeShipping: true,
    specs: ["Pintura látex acrílica lavable para interior y exterior", "Excelente blancura y rendimiento"],
  });
  push({
    id: "combo-latex-x2",
    title: "Combo x2 Baldes Zono Látex Pro 20 L",
    subtitle: `40 Litros totales (${formatMoneyInline(Math.round((latex20Price * 2 - 8000) / 2))} c/balde)`,
    category: "pinturas",
    group: "Látex y Combos Pintor",
    brand: "Zono",
    dimensions: "40 Litros",
    price: comboPrice("Combo 2 baldes de Látex Zono 20L", () => latex20Price * 2 - 8000),
    image: IMG.latexX2,
    isCombo: true,
    freeShipping: true,
    badge: "Ahorro",
    badgeTone: "emerald",
    unitNote: `${formatMoneyInline(Math.round((latex20Price * 2 - 8000) / 2))} c/balde`,
    includes: ["2 × Zono Látex Pro Lavable 20 L (Blanco Mate)"],
    keywords: "combo 2 baldes latex zono 20l 40l pintura blanca oferta",
  });
  push({
    id: "combo-latex-renovacion",
    title: "Combo Renovación (Látex + Enduído + Fijador)",
    subtitle: "Zono Látex 20 L + Enduído 4 L + Fijador Sellador 4 L",
    category: "pinturas",
    group: "Látex y Combos Pintor",
    brand: "Zono + Equilibrio",
    price: comboPrice("Combo renovación", () => latex20Price + end4Price + fij4Price - 17000),
    image: IMG.latexRenov,
    isCombo: true,
    freeShipping: true,
    badge: "Combo Obra",
    badgeTone: "emerald",
    includes: ["1 × Zono Látex Pro 20 L", "1 × Equilibrio Enduído Int/Ext 4 L", "1 × Equilibrio Fijador Sellador 4 L"],
    keywords: "combo renovacion latex 20l enduido fijador pintura",
  });
  push({
    id: "combo-pintor-completo",
    title: "Combo Pintor Completo",
    subtitle: "Látex 20 L + Enduído 4 L + Fijador 4 L + Rodillo + Guantes",
    category: "pinturas",
    group: "Látex y Combos Pintor",
    brand: "Zono + Equilibrio",
    price: comboPrice("Combo pintor completo", () => 107000),
    image: IMG.latexPintor,
    isCombo: true,
    freeShipping: true,
    badge: "Listo para pintar",
    badgeTone: "sky",
    includes: ["1 × Zono Látex Pro 20 L", "1 × Enduído 4 L", "1 × Fijador 4 L", "1 × Rodillo + Par de Guantes"],
    keywords: "combo pintor completo latex rodillo guantes enduido fijador",
  });
  mkProductItem("Equilibrio Latex LAVABLE (10L)", {
    title: "Equilibrio Látex Lavable 10 L",
    subtitle: "Blanco Mate Lavable · Interior / Exterior",
    category: "pinturas",
    group: "Látex y Combos Pintor",
    brand: "Equilibrio",
    dimensions: "10 Litros",
    image: IMG.eqLatex10,
  });

  // Membranas Equilibrio
  const techosColors: ColorSwatch[] = [
    { name: "Rojo", hex: "#B91C1C" },
    { name: "Gris", hex: "#64748B" },
    { name: "Verde", hex: "#15803D" },
    { name: "Beige", hex: "#E7D3B7" },
    { name: "Blanco", hex: "#FFFFFF" },
  ];
  const frentesColors: ColorSwatch[] = [
    { name: "Blanco", hex: "#FFFFFF" },
    { name: "Beige", hex: "#E7D3B7" },
    { name: "Gris", hex: "#64748B" },
    { name: "Rojo", hex: "#B91C1C" },
  ];

  mkProductItem("Equilibrio Membrana Techos Rojo (20Kg)", {
    title: "Equilibrio Membrana Techos 20 Kg",
    subtitle: "100% elastomérica y transitable · 5 colores disponibles",
    category: "pinturas",
    group: "Membranas Equilibrio",
    brand: "Equilibrio",
    dimensions: "20 Kg",
    image: IMG.membrana,
    badge: "Top Techos",
    badgeTone: "sky",
    freeShipping: true,
    colors: techosColors,
    specs: ["Impermeabilizante acrílico elastomérico transitable", "Colores: Rojo, Gris, Verde, Beige y Blanco"],
    extraKeywords: "membrana liquida techos 20kg rojo gris verde beige blanco impermeabilizante",
  });
  mkProductItem("Equilibrio Membrana Techos Gris (10Kg)", {
    title: "Equilibrio Membrana Techos 10 Kg",
    subtitle: "100% elastomérica · Colores Rojo, Gris, Verde, Beige y Blanco",
    category: "pinturas",
    group: "Membranas Equilibrio",
    brand: "Equilibrio",
    dimensions: "10 Kg",
    image: IMG.membrana,
    colors: techosColors,
    extraKeywords: "membrana liquida techos 10kg impermeabilizante",
  });
  mkProductItem("Equilibrio Membrana FRENTES Blanco (20Kg)", {
    title: "Equilibrio Membrana Frentes 20 Kg",
    subtitle: "Impermeabilizante elástico para paredes exteriores y medianeras",
    category: "pinturas",
    group: "Membranas Equilibrio",
    brand: "Equilibrio",
    dimensions: "20 Kg",
    image: IMG.membranaFrentes,
    freeShipping: true,
    colors: frentesColors,
    extraKeywords: "membrana frentes paredes exteriores 20kg blanco beige gris rojo",
  });

  // Sintéticos, Preparación y Vendas (envases y rollos reales distintos)
  mkProductItem("Equilibrio Sintético (3 en 1) Blanco 4L", {
    title: "Esmalte Sintético 3 en 1 — 4 L (Blanco / Negro)",
    subtitle: "Antióxido + Convertidor + Esmalte brillante en un solo producto",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Equilibrio",
    dimensions: "4 Litros",
    image: IMG.eqSintetico,
  });
  mkProductItem("Equilibrio Sintético (3 en 1) Blanco 1L", {
    title: "Esmalte Sintético 3 en 1 — 1 L (Blanco / Negro)",
    subtitle: "Para rejas, aberturas, hierro y madera",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Equilibrio",
    dimensions: "1 Litro",
    image: IMG.eqSintetico,
  });
  mkProductItem("Equilibrio Enduído Int /Ext (4L)", {
    title: "Enduído Interior / Exterior Equilibrio 4 L",
    subtitle: "Alisado fino de paredes y cielorrasos",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Equilibrio",
    dimensions: "4 Litros",
    image: IMG.eqEnduido4,
  });
  mkProductItem("Equilibrio Enduído Int /Ext (10L)", {
    title: "Enduído Interior / Exterior Equilibrio 10 L",
    subtitle: "Presentación mediana de gran rendimiento",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Equilibrio",
    dimensions: "10 Litros",
    image: IMG.eqEnduido4,
  });
  mkProductItem("Equilibrio Enduído Int /Ext (20L)", {
    title: "Enduído Interior / Exterior Equilibrio 20 L",
    subtitle: "Balde grande ideal para obra completa",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Equilibrio",
    dimensions: "20 Litros",
    image: IMG.eqEnduido20,
  });
  mkProductItem("Equilibrio Fijador Sellador (4L)", {
    title: "Fijador Sellador Equilibrio 4 L",
    subtitle: "Prepara y consolida paredes nuevas o entizadas",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Equilibrio",
    dimensions: "4 Litros",
    image: IMG.eqFijador,
  });
  mkProductItem("Equilibrio Fijador Sellador (10L)", {
    title: "Fijador Sellador Equilibrio 10 L",
    subtitle: "Concentrado de alto rendimiento para obra",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Equilibrio",
    dimensions: "10 Litros",
    image: IMG.eqFijador,
  });
  mkProductItem("TALENTO MASILLA P/PLACA DE YESO (6Kg)", {
    title: "Masilla para Placa de Yeso Talento 6 Kg",
    subtitle: "Lista para usar · Durlock y juntas",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Talento",
    dimensions: "6 Kg",
    image: IMG.masillaTalento,
  });
  mkProductItem("Venda Premium 10CMx25M", {
    title: "Venda Premium para Membrana 10 cm × 25 m",
    subtitle: "Refuerzo elástico para grietas y encuentros en techos",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    dimensions: "10 cm × 25 m",
    image: IMG.venda10x25,
  });
  mkProductItem("Venda Premium 20CMx25M", {
    title: "Venda Premium para Membrana 20 cm × 25 m",
    subtitle: "Refuerzo de gran cobertura para babetas y juntas",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    dimensions: "20 cm × 25 m",
    image: IMG.venda20x25,
  });
  mkProductItem("Venda Premium 1Mx25M", {
    title: "Manta Venda Premium 1 m × 25 m",
    subtitle: "Rollo entero para impermeabilización reforzada de losas",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    dimensions: "1 m × 25 m",
    image: IMG.venda1x25,
  });
  mkProductItem("Venda Premium 1Mx50M", {
    title: "Manta Venda Premium 1 m × 50 m",
    subtitle: "Rollo profesional 50 m² para grandes superficies",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    dimensions: "1 m × 50 m",
    image: IMG.venda1x50,
  });
  mkProductItem("Tornado - Sellador de Grietas y Fisuras 300cc", {
    title: "Sellador de Grietas y Fisuras Tornado 300 cc",
    subtitle: "Cartucho acrílico pintable · Interior / Exterior",
    category: "pinturas",
    group: "Sintéticos, Preparación y Vendas",
    brand: "Tornado",
    dimensions: "300 cc",
    image: IMG.selladorTornado,
  });

  // Compute lowest live price per category for category cards
  const minIn = (
    cat: CategoryId,
    fallback: string,
    predicate: (item: CatalogItem) => boolean = () => true
  ) => {
    const prices = items
      .filter((i) => i.category === cat && i.price > 0 && predicate(i))
      .map((i) => i.price);
    return prices.length > 0 ? `Desde ${formatMoneyInline(Math.min(...prices))}` : fallback;
  };

  const bioMinCombo = bioCombos.length > 0 ? Math.min(...bioCombos.map((c) => c.price)) : 0;
  const miamiMinCombo = miamiShowcaseCombos.length > 0 ? Math.min(...miamiShowcaseCombos.map((c) => c.price)) : 0;

  const categories: CategoryMeta[] = [
    {
      id: "tanques",
      shortTitle: "Tanques de Agua",
      title: "Tanques de Agua AquaFort",
      subtitle: "Tricapa Beige, Cuatricapa, Bicapa, Cisternas, Combos con Base y Anti-Cortes.",
      image: IMG.tqBeige,
      accent: "sky",
      fromLabel: minIn("tanques", "Ver precios", (i) => i.group !== "Bases y Accesorios"),
    },
    {
      id: "biodigestores",
      shortTitle: "Biodigestores",
      title: "Biodigestores y Cámaras BioFort",
      subtitle: "Combos 500 a 1000 L y Autolimpiable 700 L con 15% OFF, Sépticas y Desengrasadoras.",
      image: IMG.bioComboConv,
      accent: "emerald",
      fromLabel: bioMinCombo > 0 ? `Combos desde ${formatMoneyInline(bioMinCombo)}` : minIn("biodigestores", "Ver precios"),
    },
    {
      id: "termotanques",
      shortTitle: "Termotanques",
      title: "Termotanques Will y Universal",
      subtitle: "Eléctricos de 25 a 130 L (doble conexión y salida superior) y a Gas Bigas 55 y 80 L.",
      image: IMG.termoWill,
      accent: "red",
      fromLabel: minIn("termotanques", "Ver precios"),
    },
    {
      id: "jardin",
      shortTitle: "Jardín y Exterior",
      title: "Sillones Miami, Tolix y Skarpo",
      subtitle: "Combos Miami + Puket y Country, Sillas Tolix 100% Plásticas y línea Skarpo.",
      image: IMG.miamiCover,
      accent: "teal",
      fromLabel: miamiMinCombo > 0 ? `Combos desde ${formatMoneyInline(miamiMinCombo)}` : minIn("jardin", "Ver precios"),
    },
    {
      id: "hogar",
      shortTitle: "Escalera y Bombas",
      title: "Escalera 16 Esc., Bombas y Grifería",
      subtitle: "Escalera Multifunción Aluminio 4,24 m, Bombas KLD y Daewoo, Grifería Pulse.",
      image: IMG.escaleraCover,
      accent: "amber",
      fromLabel: escaleraHero ? `Escalera ${formatMoneyInline(escaleraHero.price)}` : minIn("hogar", "Ver precios"),
    },
    {
      id: "pinturas",
      shortTitle: "Pinturas",
      title: "Pinturas e Impermeabilizantes",
      subtitle: "Zono Látex Pro 20 L, Membranas Techos y Frentes en colores, Enduído y Fijador.",
      image: IMG.latex20,
      accent: "indigo",
      fromLabel: latex20Price > 0 ? `Látex 20L ${formatMoneyInline(latex20Price)}` : minIn("pinturas", "Ver precios"),
    },
  ];

  const featuredCombos: CatalogItem[] = [
    tankVisualCombos[0]?.item,
    bioCombos.find((c) => c.id === "combo-bio-600") || bioCombos[0],
    miamiShowcaseCombos[0],
    escaleraHero,
    items.find((i) => i.id === "tolix-negra-x4"),
    items.find((i) => i.id === "combo-latex-x2"),
  ].filter((x): x is CatalogItem => Boolean(x));

  return {
    categories,
    items,
    tankVisualCombos,
    antiCortesCombos,
    bioCombos,
    miamiShowcaseCombos,
    tolixMatrix,
    escaleraHero,
    pumps,
    griferia,
    featuredCombos,
  };
}
