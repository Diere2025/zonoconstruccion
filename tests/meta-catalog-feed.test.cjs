const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function compileTs(file, modules = {}) {
  const exports = {};
  const src = fs.readFileSync(file, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  vm.runInNewContext(transpiled, {
    exports,
    require: (name) => {
      if (name in modules) return modules[name];
      throw new Error(`Unexpected require: ${name}`);
    },
  });
  return exports;
}

const utils = {
  normalizeText(text) {
    if (!text) return "";
    return text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  },
};

const curated = compileTs("apps/web/src/lib/curatedCatalog.ts", {
  "@/lib/utils": utils,
});

const feed = compileTs("apps/web/src/lib/metaCatalogFeed.ts", {
  "./curatedCatalog": curated,
});

function parseCsv(csvText) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

test("Every IMG entry in curatedCatalog resolves to a JPEG or PNG URL (zero WebP)", () => {
  for (const [key, origUrl] of Object.entries(curated.IMG)) {
    const resolved = feed.resolveMetaImageUrl(origUrl);
    assert.match(
      resolved,
      /^https:\/\/.+\.(?:jpe?g|png)$/i,
      `IMG.${key} resolved to unsupported format: ${resolved}`
    );
    assert.ok(
      !resolved.toLowerCase().includes(".webp"),
      `IMG.${key} still contains .webp: ${resolved}`
    );
  }
});

test("buildMetaCatalogRows + serializeMetaCatalogCsv produces valid Meta Commerce CSV", () => {
  const mockProducts = [
    { id: "p-tq-500", name: "AquaFort - TRIC 500L Beige", price: 123900, is_active: true },
    { id: "p-base", name: "Base Hierro Reforzada Mallada 98 cms", price: 54000, is_active: true },
    { id: "p-flot", name: 'Flotante Eco Varilla Plástica 1/2"', price: 7000, is_active: true },
    { id: "p-bio-500", name: "BioFort - Biodigestor 500L", price: 258600, is_active: true },
    { id: "p-will-50", name: "Will - Termotanque Eléctrico 50L", price: 249900, is_active: true },
    { id: "p-gas-55", name: "Universal - Termotanque Gas Bigas 55L", price: 315000, is_active: true },
    { id: "p-latex", name: "Zono Latex Pro Lavable 20L", price: 70000, is_active: true },
    { id: "p-venda", name: "Venda Premium 10CMx25M", price: 5500, is_active: true },
  ];

  const catalog = curated.buildCuratedCatalog(mockProducts, null);
  const rows = feed.buildMetaCatalogRows(catalog);
  assert.ok(rows.length >= 6, `Expected >= 6 rows, got ${rows.length}`);

  const csv = feed.serializeMetaCatalogCsv(rows);
  assert.ok(!csv.startsWith("\uFEFF"), "CSV must not start with UTF-8 BOM");

  const parsed = parseCsv(csv);
  assert.equal(parsed.length, rows.length + 1);
  assert.deepEqual(parsed[0], Array.from(feed.META_CATALOG_CSV_HEADERS));

  const seenIds = new Set();
  for (let i = 1; i < parsed.length; i++) {
    const r = Object.fromEntries(parsed[0].map((h, idx) => [h, parsed[i][idx]]));
    assert.ok(r.id && !seenIds.has(r.id), `Invalid/duplicate id: ${r.id}`);
    seenIds.add(r.id);
    assert.ok(r.title.length > 3 && r.title.length <= 150, `Invalid title: ${r.title}`);
    assert.ok(r.description.length > 30, `Description too short for ${r.id}`);
    assert.equal(r.availability, "in stock");
    assert.equal(r.condition, "new");
    assert.match(r.price, /^\d+\.00 ARS$/, `Invalid Meta ARS price: ${r.price}`);
    assert.match(r.link, /^https:\/\/zono\.com\.ar\/\?producto=/, `Invalid link: ${r.link}`);
    assert.match(r.image_link, /^https:\/\/.+\.(?:jpe?g|png)$/i, `Invalid image: ${r.image_link}`);
    assert.ok(r.brand.length > 0, `Empty brand for ${r.id}`);
    assert.ok(r.custom_label_0.length > 0, `Empty custom_label_0 for ${r.id}`);
  }
});

test("Edge route GET() returns 200 text/csv and fails safe with 503 on empty/error upstream", async () => {
  const compileRoute = (fakeFetch, fakeEnv) => {
    const exports = {};
    const src = fs.readFileSync(
      "apps/web/src/app/api/meta-catalog-feed.csv/route.ts",
      "utf8"
    );
    const transpiled = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;

    vm.runInNewContext(transpiled, {
      exports,
      Response,
      fetch: fakeFetch,
      process: { env: fakeEnv },
      require: (name) => {
        if (name === "@/lib/curatedCatalog") return curated;
        if (name === "@/lib/metaCatalogFeed") return feed;
        throw new Error(`Unexpected require: ${name}`);
      },
    });
    return exports;
  };

  const mockProducts = [
    { id: "p-tq-500", name: "AquaFort - TRIC 500L Beige", price: 123900, is_active: true },
  ];
  const okRoute = compileRoute(
    async (url) => {
      if (String(url).includes("offset=0")) {
        return new Response(JSON.stringify(mockProducts), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    },
    {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    }
  );
  assert.equal(okRoute.runtime, "edge");
  assert.equal(okRoute.dynamic, "force-dynamic");

  const okRes = await okRoute.GET();
  assert.equal(okRes.status, 200);
  assert.match(okRes.headers.get("content-type"), /^text\/csv/i);
  const body = await okRes.text();
  assert.ok(body.includes("123900.00 ARS"));
  assert.ok(body.includes("https://zono.com.ar/?producto=p-tq-500"));

  // Empty products -> must return 503 so Meta never wipes catalog
  const emptyRoute = compileRoute(
    async () => new Response(JSON.stringify([]), { status: 200 }),
    {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    }
  );
  const emptyRes = await emptyRoute.GET();
  assert.equal(emptyRes.status, 503);
});
