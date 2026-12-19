export const runtime = 'edge';
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fetchSpreadsheetCsv } from '@/lib/googleSheets';

export const dynamic = "force-dynamic";
export const revalidate = 0;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.dummy';
const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

const SPREADSHEET_COSTS_ID = "1q5m7T0pqlYBj9imWyTkJf5fus2eVyPtTLc74cp0Nul0";
const GID_BD_COSTO = "39870918";
const SPREADSHEET_WHOLESALE_HISTORY_ID = "1lTPAMSEhGv7k0QD-N-N3FNdW59V1k31v0GknH0hEskw";
const WHOLESALE_HISTORY_SHEET = "LISTAS";

// La hoja LISTAS identifica cada snapshot con un ordinal en su segunda fila.
// La Lista Mayorista 12 publicada históricamente corresponde al snapshot 105.
const HISTORY_REFERENCE_BY_LIST_NUMBER: Record<string, string> = {
  '12': '105'
};

// Base benchmarks de rotomoldeo de Planta (Agosto 2026)
// Base 500L (Score 1.00): Gas = $7.957, MDO = $5.148, Luz+Opex = $3.610
const BASE_GAS = 7957;
const BASE_MDO = 5148;
const BASE_FIJO = 3610;

type SavedWholesaleListConfig = {
  listNumber?: string | number;
  listDate?: string;
  globalDiscountCorralonPct?: number;
  globalDiscountDistributorPct?: number;
  items?: unknown[];
};

type WholesaleListRecord = {
  id: string;
  list_number: string;
  valid_text: string | null;
  is_active: boolean;
  global_discount_corralon_pct: number | null;
  global_discount_dist_pct: number | null;
};

function parseCsvLine(text: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  result.push(cur.trim());
  return result;
}

function parseSpanishNumber(val: unknown): number {
  if (!val) return 0;
  let clean = String(val).trim().replace(/[^0-9.,-]/g, '');
  if (!clean) return 0;
  const hasComma = clean.includes(',');
  const hasDot = clean.includes('.');
  if (hasComma && hasDot) {
    clean = clean.replace(/\./g, '').replace(/,/g, '.');
  } else if (hasComma) {
    clean = clean.replace(/,/g, '.');
  } else if (hasDot) {
    clean = clean.replace(/\./g, '');
  }
  const parsed = parseFloat(clean);
  return isNaN(parsed) ? 0 : parsed;
}

function slugifyProductId(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function inferProductMetadata(name: string) {
  const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let category = 'Otros';
  if (normalized.includes('registro lodo') || normalized.includes('camara r lodo') || normalized.includes('cr lodo')) category = 'Registro Lodos';
  else if (normalized.includes('desengras')) category = 'Cámaras Desengrasadoras';
  else if (normalized.includes('sept')) category = 'Cámaras Sépticas';
  else if (normalized.includes('biodigest') || normalized.includes('autolimp')) category = 'Biodigestores';
  else if (normalized.includes('cisterna')) category = 'Cisternas';
  else if (normalized.includes('cuatr')) category = 'Cuatricapa';
  else if (normalized.includes('tric') && normalized.includes('beige')) category = 'Tricapa Beige';
  else if (normalized.includes('tric')) category = 'Tricapa Gris';
  else if (normalized.includes('bic')) category = 'Bicapa';

  const litersMatch = name.match(/(\d+(?:[.,]\d+)?)\s*l\b/i);
  return {
    category,
    family: category,
    liters: litersMatch ? `${litersMatch[1].replace(',', '.')}L` : '',
    isManufactured: false
  };
}

function buildHistoricalListItems(csvText: string, listNumber: string) {
  const reference = HISTORY_REFERENCE_BY_LIST_NUMBER[listNumber];
  if (!reference) return [];

  const rows = csvText.split(/\r?\n/).filter(Boolean).map(parseCsvLine);
  const referenceRow = rows[1] || [];
  const priceColumnIndex = referenceRow.findIndex((value) => value.trim() === reference);
  if (priceColumnIndex < 1) return [];

  return rows.slice(3).flatMap((row) => {
    const name = row[0]?.trim();
    const priceList = parseSpanishNumber(row[priceColumnIndex]);
    if (!name || priceList <= 0) return [];
    const metadata = inferProductMetadata(name);
    return [{
      id: slugifyProductId(name),
      name,
      sku: name,
      ...metadata,
      originType: 'Histórico hoja LISTAS',
      rawInsumosColE: 0,
      plantCost: 0,
      costGas: 0,
      costMdo: 0,
      costFijo: 0,
      costBaseReal: 0,
      isFeatured: false,
      defaultCommercialized: true,
      suggestedListPrice: priceList,
      priceList,
      priceCorralon: Math.round(priceList * 0.95),
      priceDistributor: Math.round(priceList * 0.90),
      isCommercialized: true,
      isConfirmed: true,
      mode: 'fixed_price',
      customFixedListPrice: priceList
    }];
  });
}

export async function GET(request: Request) {
  try {
    const requestedListNumber = new URL(request.url).searchParams.get('listNumber')?.trim();
    // 1. Descargar Google Sheets y configuraciones de DB en paralelo
    const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_COSTS_ID}/gviz/tq?tqx=out:csv&gid=${GID_BD_COSTO}`;
    const historyUrl = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_WHOLESALE_HISTORY_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(WHOLESALE_HISTORY_SHEET)}`;
    const [
      csvText,
      wholesaleHistoryCsv,
      listSettingsRes,
      activeDbRes,
      relationalRes,
    ] = await Promise.all([
      fetchSpreadsheetCsv(url),
      fetchSpreadsheetCsv(historyUrl),
      Promise.resolve(
        supabaseAdmin
          .from('site_settings')
          .select('id, value')
          .like('id', 'wholesale_price_list_%')
      ).catch((e) => {
        console.warn('[API Lista Mayorista Data] Warning fetching saved config from DB:', e);
        return { data: null, error: e };
      }),
      Promise.resolve(
        supabaseAdmin
          .from('site_settings')
          .select('value')
          .eq('id', 'active_wholesale_price_list')
          .maybeSingle()
      ).catch((e) => {
        console.warn('[API Lista Mayorista Data] Warning fetching active config from DB:', e);
        return { data: null, error: e };
      }),
      Promise.resolve(
        supabaseAdmin
          .from('wholesale_price_lists')
          .select('id, list_number, valid_text, is_active, global_discount_corralon_pct, global_discount_dist_pct')
      ).catch((e) => {
        console.warn('[API Lista Mayorista Data] Warning fetching relational lists:', e);
        return { data: null, error: e };
      }),
    ]);
    const lines = csvText.split('\n');

    // Mapeo de Columna E por producto
    const colEMap: Record<string, number> = {};
    lines.forEach((line) => {
      if (!line.trim()) return;
      const cols = parseCsvLine(line);
      const prodName = cols[0]?.trim();
      if (!prodName) return;
      const costColE = parseSpanishNumber(cols[4]);
      if (costColE > 0) {
        colEMap[prodName.toLowerCase()] = costColE;
      }
    });

    const getColE = (name: string, fallback: number): number => {
      const norm = name.toLowerCase();
      if (colEMap[norm]) return colEMap[norm];
      const match = Object.keys(colEMap).find(k => k.includes(norm) || norm.includes(k));
      if (match) return colEMap[match];
      return fallback;
    };

    // 2. Definición del Catálogo Completo
    const catalogDefinition = [
      // TRICAPA GRIS
      { id: 'tric-300-gris', name: 'AquaFort - TRIC 300L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '300L', isManufactured: true, score: 1.20, fallbackColE: 35907.98 },
      { id: 'tric-500-gris', name: 'AquaFort - TRIC 500L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '500L', isManufactured: true, score: 1.00, fallbackColE: 49386.24, isFeatured: true },
      { id: 'tric-600-gris', name: 'AquaFort - TRIC 600L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '600L', isManufactured: true, score: 1.09, fallbackColE: 61401.83 },
      { id: 'tric-750-gris', name: 'AquaFort - TRIC 750L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '750L', isManufactured: true, score: 1.20, fallbackColE: 73417.43 },
      { id: 'tric-1000-gris', name: 'AquaFort - TRIC 1000L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '1000L', isManufactured: false, score: 0, fallbackColE: 109544.40, isFeatured: true },
      { id: 'tric-1100-gris', name: 'AquaFort - TRIC 1100L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '1100L', isManufactured: false, score: 0, fallbackColE: 153500.00, defaultCommercialized: false },
      { id: 'tric-1200-gris', name: 'AquaFort - TRIC 1200L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '1200L', isManufactured: false, score: 0, fallbackColE: 153362.16 },
      { id: 'tric-3000-gris', name: 'AquaFort - TRIC 3000L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '3000L', isManufactured: false, score: 0, fallbackColE: 314800.00 },
      { id: 'tric-slim-500-gris', name: 'AquaFort - TRIC (Slim) 500L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '500L Slim', isManufactured: false, score: 0, fallbackColE: 92851.92 },
      { id: 'tric-chato-1000-gris', name: 'AquaFort - Chato TRIC 1000L Gris', family: 'Tricapa Gris', category: 'Tricapa Gris', liters: '1000L Chato', isManufactured: false, score: 0, fallbackColE: 163794.96 },

      // TRICAPA BEIGE
      { id: 'tric-300-beige', name: 'AquaFort - TRIC 300L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '300L', isManufactured: true, score: 1.20, fallbackColE: 37745.37 },
      { id: 'tric-500-beige', name: 'AquaFort - TRIC 500L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '500L', isManufactured: true, score: 1.00, fallbackColE: 51836.10, isFeatured: true },
      { id: 'tric-600-beige', name: 'AquaFort - TRIC 600L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '600L', isManufactured: true, score: 1.09, fallbackColE: 64770.39 },
      { id: 'tric-750-beige', name: 'AquaFort - TRIC 750L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '750L', isManufactured: true, score: 1.20, fallbackColE: 77704.68 },
      { id: 'tric-1000-beige', name: 'AquaFort - TRIC 1000L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '1000L', isManufactured: false, score: 0, fallbackColE: 125193.60, isFeatured: true },
      { id: 'tric-1100-beige', name: 'AquaFort - TRIC 1100L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '1100L', isManufactured: false, score: 0, fallbackColE: 161000.00, defaultCommercialized: false },
      { id: 'tric-1200-beige', name: 'AquaFort - TRIC 1200L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '1200L', isManufactured: false, score: 0, fallbackColE: 174227.76 },
      { id: 'tric-2000-beige', name: 'AquaFort - TRIC 2000L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '2000L', isManufactured: false, score: 0, fallbackColE: 297500.00 },
      { id: 'tric-3000-beige', name: 'AquaFort - TRIC 3000L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '3000L', isManufactured: false, score: 0, fallbackColE: 314800.00 },
      { id: 'tric-slim-500-beige', name: 'AquaFort - TRIC (Slim) 500L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '500L Slim', isManufactured: false, score: 0, fallbackColE: 98068.32 },
      { id: 'tric-chato-1000-beige', name: 'AquaFort - Chato TRIC 1000L Beige', family: 'Tricapa Beige', category: 'Tricapa Beige', liters: '1000L Chato', isManufactured: false, score: 0, fallbackColE: 185703.84 },

      // CUATRICAPA
      { id: 'cuatr-500', name: 'AquaFort - CUATR 500L', family: 'Cuatricapa', category: 'Cuatricapa', liters: '500L', isManufactured: true, score: 1.00, fallbackColE: 66818.23, isFeatured: true },
      { id: 'cuatr-600', name: 'AquaFort - CUATR 600L', family: 'Cuatricapa', category: 'Cuatricapa', liters: '600L', isManufactured: true, score: 1.09, fallbackColE: 79607.47 },
      { id: 'cuatr-750', name: 'AquaFort - CUATR 750L', family: 'Cuatricapa', category: 'Cuatricapa', liters: '750L', isManufactured: true, score: 1.20, fallbackColE: 91768.12 },
      { id: 'cuatr-1000', name: 'AquaFort - CUATR 1000L', family: 'Cuatricapa', category: 'Cuatricapa', liters: '1000L', isManufactured: false, score: 0, fallbackColE: 147102.48, isFeatured: true },
      { id: 'cuatr-1200', name: 'AquaFort - CUATR 1200L', family: 'Cuatricapa', category: 'Cuatricapa', liters: '1200L', isManufactured: false, score: 0, fallbackColE: 185703.84 },
      { id: 'cuatr-3000', name: 'AquaFort - CUATR 3000L', family: 'Cuatricapa', category: 'Cuatricapa', liters: '3000L', isManufactured: false, score: 0, fallbackColE: 434000.00 },
      { id: 'cuatr-slim-500', name: 'AquaFort - CUATR (Slim) 500L', family: 'Cuatricapa', category: 'Cuatricapa', liters: '500L Slim', isManufactured: false, score: 0, fallbackColE: 125193.60 },
      { id: 'cuatr-chato-1000', name: 'AquaFort - Chato CUATR 1000L', family: 'Cuatricapa', category: 'Cuatricapa', liters: '1000L Chato', isManufactured: false, score: 0, fallbackColE: 196136.64 },

      // BICAPA
      { id: 'bic-300', name: 'AquaFort - BIC 300L', family: 'Bicapa', category: 'Bicapa', liters: '300L', isManufactured: true, score: 1.00, fallbackColE: 30932.00 },
      { id: 'bic-500', name: 'AquaFort - BIC 500L', family: 'Bicapa', category: 'Bicapa', liters: '500L', isManufactured: true, score: 1.00, fallbackColE: 42176.00, isFeatured: true },
      { id: 'bic-600', name: 'AquaFort - BIC 600L', family: 'Bicapa', category: 'Bicapa', liters: '600L', isManufactured: true, score: 1.09, fallbackColE: 52548.00 },
      { id: 'bic-750', name: 'AquaFort - BIC 750L', family: 'Bicapa', category: 'Bicapa', liters: '750L', isManufactured: true, score: 1.20, fallbackColE: 64218.00 },
      { id: 'bic-1000', name: 'AquaFort - BIC 1000L', family: 'Bicapa', category: 'Bicapa', liters: '1000L', isManufactured: false, score: 0, fallbackColE: 88500.00 },
      { id: 'bic-1200', name: 'AquaFort - BIC 1200L', family: 'Bicapa', category: 'Bicapa', liters: '1200L', isManufactured: false, score: 0, fallbackColE: 132000.00 },
      { id: 'bic-slim-500', name: 'AquaFort - BIC (Slim) 500L', family: 'Bicapa', category: 'Bicapa', liters: '500L Slim', isManufactured: false, score: 0, fallbackColE: 77202.72 },
      { id: 'bic-chato-1000', name: 'AquaFort - Chato BIC 1000L', family: 'Bicapa', category: 'Bicapa', liters: '1000L Chato', isManufactured: false, score: 0, fallbackColE: 141886.08 },

      // CISTERNAS
      { id: 'cisterna-300', name: 'AquaFort - CISTERNA 300L', family: 'Cisternas', category: 'Cisternas', liters: '300L', isManufactured: true, score: 1.20, fallbackColE: 31160.76 },
      { id: 'cisterna-500', name: 'AquaFort - CISTERNA 500L', family: 'Cisternas', category: 'Cisternas', liters: '500L', isManufactured: true, score: 1.00, fallbackColE: 45158.80, isFeatured: true },
      { id: 'cisterna-600', name: 'AquaFort - CISTERNA 600L', family: 'Cisternas', category: 'Cisternas', liters: '600L', isManufactured: true, score: 1.09, fallbackColE: 57303.34 },
      { id: 'cisterna-750', name: 'AquaFort - CISTERNA 750L', family: 'Cisternas', category: 'Cisternas', liters: '750L', isManufactured: true, score: 1.20, fallbackColE: 74790.83 },
      { id: 'cisterna-1000', name: 'AquaFort - CISTERNA 1000L', family: 'Cisternas', category: 'Cisternas', liters: '1000L', isManufactured: false, score: 0, fallbackColE: 119977.20, isFeatured: true },
      { id: 'cisterna-3000', name: 'AquaFort - CISTERNA 3000L', family: 'Cisternas', category: 'Cisternas', liters: '3000L', isManufactured: false, score: 0, fallbackColE: 314800.00 },
      { id: 'cisterna-slim-500', name: 'AquaFort - CISTERNA (Slim) 500L', family: 'Cisternas', category: 'Cisternas', liters: '500L Slim', isManufactured: false, score: 0, fallbackColE: 80240.00 },

      // BIODIGESTORES
      { id: 'bio-500', name: 'BioFort - Biodigestor 500L', family: 'Biodigestores', category: 'Biodigestores', liters: '500L', isManufactured: true, score: 1.20, fallbackColE: 77952.45 },
      { id: 'bio-600', name: 'BioFort - Biodigestor 600L', family: 'Biodigestores', category: 'Biodigestores', liters: '600L', isManufactured: true, score: 1.30, fallbackColE: 90359.48 },
      { id: 'bio-750', name: 'BioFort - Biodigestor 750L', family: 'Biodigestores', category: 'Biodigestores', liters: '750L', isManufactured: true, score: 1.45, fallbackColE: 108371.97 },
      { id: 'bio-1000', name: 'BioFort - Biodigestor 1000L', family: 'Biodigestores', category: 'Biodigestores', liters: '1000L', isManufactured: false, score: 0, fallbackColE: 160997.29 },
      { id: 'bio-3000', name: 'BioFort - Biodigestor 3000L', family: 'Biodigestores', category: 'Biodigestores', liters: '3000L', isManufactured: false, score: 0, fallbackColE: 365823.73, isFeatured: true },
      { id: 'bio-700-autolimp', name: 'BioFort - Autolimpiable 700L', family: 'Biodigestores', category: 'Biodigestores', liters: '700L', isManufactured: true, score: 1.45, fallbackColE: 125341.05, isFeatured: true },

      // CÁMARAS SÉPTICAS
      { id: 'sept-300', name: 'BioFort - Séptica 300L', family: 'Cámaras Sépticas', category: 'Cámaras Sépticas', liters: '300L', isManufactured: true, score: 1.20, fallbackColE: 46158.94 },
      { id: 'sept-500', name: 'BioFort - Séptica 500L', family: 'Cámaras Sépticas', category: 'Cámaras Sépticas', liters: '500L', isManufactured: true, score: 1.20, fallbackColE: 60550.74 },
      { id: 'sept-600', name: 'BioFort - Séptica 600L', family: 'Cámaras Sépticas', category: 'Cámaras Sépticas', liters: '600L', isManufactured: true, score: 1.30, fallbackColE: 72564.02 },
      { id: 'sept-750', name: 'BioFort - Séptica 750L', family: 'Cámaras Sépticas', category: 'Cámaras Sépticas', liters: '750L', isManufactured: true, score: 1.45, fallbackColE: 90707.76 },
      { id: 'sept-1000', name: 'BioFort - Séptica 1000L', family: 'Cámaras Sépticas', category: 'Cámaras Sépticas', liters: '1000L', isManufactured: false, score: 0, fallbackColE: 143333.08 },
      { id: 'sept-3000', name: 'BioFort - Séptica 3000L', family: 'Cámaras Sépticas', category: 'Cámaras Sépticas', liters: '3000L', isManufactured: false, score: 0, fallbackColE: 349472.02 },

      // CÁMARAS DESENGRASADORAS
      { id: 'deseng-70-c50', name: 'BioFort - Desengrasadora 70L (C50)', family: 'Cámaras Desengrasadoras', category: 'Cámaras Desengrasadoras', liters: '70L', isManufactured: false, score: 0, fallbackColE: 20356.09 },
      { id: 'deseng-70-c110', name: 'BioFort - Desengrasadora 70L (C110)', family: 'Cámaras Desengrasadoras', category: 'Cámaras Desengrasadoras', liters: '70L', isManufactured: false, score: 0, fallbackColE: 25476.88 },
      { id: 'deseng-300', name: 'BioFort - Desengrasadora 300L', family: 'Cámaras Desengrasadoras', category: 'Cámaras Desengrasadoras', liters: '300L', isManufactured: true, score: 1.20, fallbackColE: 47340.19 },
      { id: 'deseng-500', name: 'BioFort - Desengrasadora 500L', family: 'Cámaras Desengrasadoras', category: 'Cámaras Desengrasadoras', liters: '500L', isManufactured: true, score: 1.20, fallbackColE: 62125.74 },
      { id: 'deseng-600', name: 'BioFort - Desengrasadora 600L', family: 'Cámaras Desengrasadoras', category: 'Cámaras Desengrasadoras', liters: '600L', isManufactured: true, score: 1.30, fallbackColE: 74664.02 },
      { id: 'deseng-750', name: 'BioFort - Desengrasadora 750L', family: 'Cámaras Desengrasadoras', category: 'Cámaras Desengrasadoras', liters: '750L', isManufactured: true, score: 1.45, fallbackColE: 92151.51 },
      { id: 'deseng-1000', name: 'BioFort - Desengrasadora 1000L', family: 'Cámaras Desengrasadoras', category: 'Cámaras Desengrasadoras', liters: '1000L', isManufactured: false, score: 0, fallbackColE: 145826.83 },
      { id: 'deseng-3000', name: 'BioFort - Desengrasadora 3000L', family: 'Cámaras Desengrasadoras', category: 'Cámaras Desengrasadoras', liters: '3000L', isManufactured: false, score: 0, fallbackColE: 351965.77 },

      // COMPLEMENTOS PARA TANQUES
      { id: '5fdf20d6-fb4a-42ee-89cb-c8e0c07a4419', name: 'Flotante Eco Varilla Plástica 1/2"', family: 'Flotantes', category: 'Flotantes', liters: '', isManufactured: false, score: 0, fallbackColE: 10000 },
      { id: 'ac1936af-24b3-436d-85a9-c426e5f16149', name: 'Flotante Completo Varilla Bronce Rao 1/2', family: 'Flotantes', category: 'Flotantes', liters: '', isManufactured: false, score: 0, fallbackColE: 16500 },
      { id: 'a9a39b8d-8454-4fb6-a06f-204b02cb6cfb', name: 'Flotante Completo Varilla Bronce Rao 3/4', family: 'Flotantes', category: 'Flotantes', liters: '', isManufactured: false, score: 0, fallbackColE: 16500 },
      { id: 'f172be80-ba4e-4b89-b5c0-60315d742804', name: 'Base Hierro Reforzada Mallada 70 cms', family: 'Bases', category: 'Bases', liters: '70 cm', isManufactured: false, score: 0, fallbackColE: 49700 },
      { id: 'c1300840-e96e-44db-a329-bcf426b951a8', name: 'Base Hierro Reforzada Mallada 98 cms', family: 'Bases', category: 'Bases', liters: '98 cm', isManufactured: false, score: 0, fallbackColE: 49700 },
      { id: '17c0cdca-c14d-4ec3-9491-8a928e20e060', name: 'Base Hierro Reforzada Mallada 113 cms', family: 'Bases', category: 'Bases', liters: '113 cm', isManufactured: false, score: 0, fallbackColE: 49700 },
      { id: 'cfc521fe-d091-48f9-949f-6ab98579cbcf', name: 'Base Hierro Reforzada 145 cms', family: 'Bases', category: 'Bases', liters: '145 cm', isManufactured: false, score: 0, fallbackColE: 133200 },
      { id: '8d25dc58-b7f7-467f-917a-3434890dc634', name: 'AUTOMATICO TANQUE/CISTERNA - MP (1,5m)', family: 'Automáticos', category: 'Automáticos', liters: '1,5 m', isManufactured: false, score: 0, fallbackColE: 11000 },

    ];

    const products = catalogDefinition.map(item => {
      const rawInsumos = getColE(item.name, item.fallbackColE);
      
      let costBaseReal = rawInsumos;
      let costGas = 0;
      let costMdo = 0;
      let costFijo = 0;
      let plantCost = 0;

      if (item.isManufactured) {
        costGas = Math.round(BASE_GAS * item.score);
        costMdo = Math.round(BASE_MDO * item.score);
        costFijo = Math.round(BASE_FIJO * item.score);
        plantCost = costGas + costMdo + costFijo;
        costBaseReal = Math.round(rawInsumos + plantCost);
      }

      return {
        id: item.id,
        name: item.name,
        family: item.family,
        category: item.category,
        liters: item.liters,
        isManufactured: item.isManufactured,
        originType: item.isManufactured ? 'Planta Zono (300-750L)' : 'Terminado / Reventa (Col E)',
        rawInsumosColE: rawInsumos,
        plantCost,
        costGas,
        costMdo,
        costFijo,
        costBaseReal,
        isFeatured: !!item.isFeatured,
        defaultCommercialized: item.defaultCommercialized !== false
      };
    });

    const categories = [
      'Tricapa Gris',
      'Tricapa Beige',
      'Cuatricapa',
      'Bicapa',
      'Cisternas',
      'Biodigestores',
      'Cámaras Sépticas',
      'Cámaras Desengrasadoras',
      'Flotantes',
      'Bases',
      'Automáticos'
    ];

    // Lista 12 se reconstruye desde la fuente histórica completa, no desde un
    // subconjunto manual. De esta forma incluye también Registro de Lodos y
    // cualquier otro producto que haya tenido precio en ese snapshot.
    const list12Items = buildHistoricalListItems(wholesaleHistoryCsv, '12');
    const list12Fallback: SavedWholesaleListConfig = {
      listNumber: '12',
      listDate: 'Junio 2026',
      globalDiscountCorralonPct: 5,
      globalDiscountDistributorPct: 10,
      items: list12Items
    };

    // Las listas publicadas se guardan completas en site_settings. Leerlas por
    // número permite cotizar con una versión anterior sin recalcular sus precios.
    const savedConfigs = new Map<string, SavedWholesaleListConfig>();
    const relationalLists = new Map<string, WholesaleListRecord>();
    let activeDbConfig: SavedWholesaleListConfig | null = null;
    try {
      const listSettings = listSettingsRes.data;
      listSettings?.forEach((setting: { id: string; value: string }) => {
        try {
          const config = JSON.parse(setting.value) as SavedWholesaleListConfig;
          const number = String(config.listNumber || setting.id.replace('wholesale_price_list_', ''));
          savedConfigs.set(number, config);
        } catch {
          console.warn('[API Lista Mayorista Data] Invalid saved list:', setting.id);
        }
      });

      const activeDbData = activeDbRes.data;
      if (activeDbData?.value) {
        activeDbConfig = JSON.parse(activeDbData.value) as SavedWholesaleListConfig;
        if (activeDbConfig?.listNumber) {
          savedConfigs.set(String(activeDbConfig.listNumber), activeDbConfig);
        }
      }
    } catch (e) {
      console.warn('[API Lista Mayorista Data] Warning parsing saved config from DB:', e);
    }

    // Lista 12 siempre conserva la membresía completa proveniente de LISTAS.
    // Los ajustes guardados se aplican encima por nombre/id sin eliminar filas.
    const savedList12 = savedConfigs.get('12');
    if (savedList12 && Array.isArray(savedList12.items)) {
      const savedByName = new Map(
        (savedList12.items as Array<Record<string, unknown>>).map((item) => [String(item.name || '').trim().toLowerCase(), item])
      );
      list12Fallback.items = list12Items.map((sheetItem) => ({
        ...sheetItem,
        ...(savedByName.get(sheetItem.name.toLowerCase()) || {})
      }));
    }
    savedConfigs.set('12', { ...list12Fallback, ...savedList12, items: list12Fallback.items });

    // Las instalaciones más antiguas pueden tener listas sólo en las tablas
    // relacionales; incluirlas también mantiene disponible, por ejemplo, Lista 12.
    if (!relationalRes.error) {
      (relationalRes.data as WholesaleListRecord[] | null)?.forEach((list) => {
        relationalLists.set(String(list.list_number), list);
      });
    }

    const activeListNumber = String(activeDbConfig?.listNumber || '');
    const listNumbers = new Set([...savedConfigs.keys(), ...relationalLists.keys()]);
    const availableLists = Array.from(listNumbers)
      .map((number) => {
        const config = savedConfigs.get(number);
        const relationalList = relationalLists.get(number);
        return {
        listNumber: number,
        listDate: config?.listDate || relationalList?.valid_text || 'Sin vigencia informada',
        isActive: activeListNumber === number || (!activeListNumber && relationalList?.is_active === true),
        hasSavedPrices: (Array.isArray(config?.items) && config.items.length > 0) || Boolean(relationalList)
      };
      })
      .sort((a, b) => Number(b.listNumber) - Number(a.listNumber));

    const requestedRelationalList = requestedListNumber ? relationalLists.get(requestedListNumber) : undefined;
    const fallbackRelationalList = Array.from(relationalLists.values()).find((list) => list.is_active) || relationalLists.values().next().value;
    const selectedRelationalList = requestedRelationalList || fallbackRelationalList;
    const relationalConfig: SavedWholesaleListConfig | null = selectedRelationalList ? {
      listNumber: selectedRelationalList.list_number,
      listDate: selectedRelationalList.valid_text || undefined,
      globalDiscountCorralonPct: selectedRelationalList.global_discount_corralon_pct || undefined,
      globalDiscountDistributorPct: selectedRelationalList.global_discount_dist_pct || undefined
    } : null;
    const fallbackConfig = activeDbConfig || savedConfigs.values().next().value || relationalConfig;
    const savedDbConfig = (requestedListNumber && savedConfigs.get(requestedListNumber)) || (requestedListNumber && relationalConfig) || fallbackConfig;
    let savedItems = Array.isArray(savedDbConfig?.items) ? savedDbConfig.items : [];

    if (savedItems.length === 0 && selectedRelationalList && String(savedDbConfig?.listNumber || '') === selectedRelationalList.list_number) {
      try {
        const { data: itemRows, error: itemsError } = await supabaseAdmin
          .from('wholesale_price_list_items')
          .select('product_id, product_name, category, family, liters, is_manufactured, price_list, price_corralon, price_distributor, is_commercialized')
          .eq('price_list_id', selectedRelationalList.id);
        if (!itemsError && itemRows) {
          savedItems = itemRows.map((item: Record<string, unknown>) => ({
            ...item,
            id: item.product_id,
            name: item.product_name,
            isManufactured: item.is_manufactured,
            isCommercialized: item.is_commercialized
          }));
        }
      } catch (e) {
        console.warn('[API Lista Mayorista Data] Warning fetching relational list items:', e);
      }
    }
    const productsForSelectedList = savedItems.length > 0 ? savedItems : products;
    const productCategories = productsForSelectedList.map((item) => {
      const category = (item as { category?: unknown }).category;
      return typeof category === 'string' ? category : '';
    }).filter(Boolean);
    const responseCategories = Array.from(new Set([
      ...categories,
      ...productCategories
    ]));

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      baseBenchmarks: {
        baseGas: BASE_GAS,
        baseMdo: BASE_MDO,
        baseFijo: BASE_FIJO
      },
      categories: responseCategories,
      products: productsForSelectedList,
      savedDbConfig,
      resolvedListNumber: savedDbConfig?.listNumber ? String(savedDbConfig.listNumber) : null,
      availableLists,
      isPersistedList: savedItems.length > 0
    });

  } catch (error: unknown) {
    console.error('[API Lista Mayorista Data] Error:', error);
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Error al procesar datos para la lista mayorista'
    }, { status: 500 });
  }
}
