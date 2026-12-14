const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function compile(path) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText,
    { exports }
  );
  return exports;
}

const {
  BEIGE_TANK_IMAGE_URL,
  LEGACY_GRAY_TANK_IMAGE_URL,
  TANK_COMBOS_SUBGROUP_ID,
  generateDefaultVisualConfig,
  organizeTankVisualCatalog,
  isTankFamily,
  isTankLineSubgroup,
  isTankCombosSubgroup
} = compile('src/lib/visualSelectorConfig.ts');

test('organizeTankVisualCatalog separates tank combos, fixes beige tank images, and disables per-size tank thumbnails', () => {
  const saved = {
    version: 2,
    updatedAt: '2026-12-14T00:00:00.000Z',
    families: [
      {
        id: 'tanques',
        name: 'Tanques de Agua',
        isActive: true,
        subgroups: [
          {
            id: 'tricapa_beige',
            name: 'TRIC BEIGE',
            imageUrl: BEIGE_TANK_IMAGE_URL,
            isActive: true,
            items: [
              {
                id: 'combo_1000l_beige_mallada',
                label: 'Combo 1000L Beige',
                isActive: true,
                isCombo: true,
                price: 279600,
                imageUrl: 'https://example.com/combo-beige.jpg',
                comboItems: [{ productId: 't1000', quantity: 1, customPrice: 219900 }]
              },
              {
                id: 'item_500',
                label: '500L',
                isActive: true,
                productId: 't500',
                imageUrl: LEGACY_GRAY_TANK_IMAGE_URL
              }
            ]
          },
          {
            id: 'cisternas',
            name: 'CISTERNAS',
            imageUrl: 'https://example.com/cisterna.jpg',
            isActive: true,
            items: [
              {
                id: 'combo_cisterna_500l',
                label: 'Combo Anti-Cortes 500L',
                isActive: true,
                isCombo: true,
                price: 190900,
                comboItems: [{ productId: 'c500', quantity: 1, customPrice: 131400 }]
              },
              {
                id: 'cisterna_500l',
                label: '500L',
                isActive: true,
                productId: 'c500'
              }
            ]
          }
        ]
      }
    ]
  };

  const organized = organizeTankVisualCatalog(saved);
  const tanques = organized.families[0];
  assert.equal(isTankFamily(tanques), true);

  const beige = tanques.subgroups.find(sg => sg.id === 'tricapa_beige');
  const cisternas = tanques.subgroups.find(sg => sg.id === 'cisternas');
  const combos = tanques.subgroups.find(sg => sg.id === TANK_COMBOS_SUBGROUP_ID);

  assert.equal(isTankLineSubgroup(tanques, beige), true);
  assert.equal(isTankCombosSubgroup(combos), true);
  assert.equal(isTankLineSubgroup(tanques, combos), false);

  assert.equal(beige.showItemImages, false);
  assert.equal(beige.items.length, 1);
  assert.equal(beige.items[0].id, 'item_500');
  assert.equal(beige.items[0].imageUrl, BEIGE_TANK_IMAGE_URL);

  assert.equal(cisternas.showItemImages, false);
  assert.equal(cisternas.items.length, 1);
  assert.equal(cisternas.items[0].id, 'cisterna_500l');

  assert.ok(combos);
  assert.equal(combos.showItemImages, true);
  assert.deepEqual(
    Array.from(combos.items, item => item.id),
    ['combo_1000l_beige_mallada', 'combo_cisterna_500l']
  );

  // Idempotent when applied twice
  const twice = organizeTankVisualCatalog(organized);
  const combosTwice = twice.families[0].subgroups.find(sg => sg.id === TANK_COMBOS_SUBGROUP_ID);
  assert.equal(combosTwice.items.length, 2);
  assert.equal(twice.families[0].subgroups.filter(sg => sg.id === TANK_COMBOS_SUBGROUP_ID).length, 1);
});

test('generateDefaultVisualConfig uses real beige tank image and disables per-size tank thumbnails', () => {
  const products = [
    { id: 'b500', name: 'AquaFort - TRIC 500L Beige', price: 123900, is_active: true },
    { id: 'b1000', name: 'AquaFort - TRIC 1000L Beige', price: 219900, is_active: true },
    { id: 'g500', name: 'AquaFort - TRIC 500L Gris', price: 123900, is_active: true }
  ];

  const cfg = generateDefaultVisualConfig(products);
  const tanques = cfg.families.find(f => f.id === 'tanques');
  const beige = tanques.subgroups.find(sg => sg.id === 'tricapa_beige');
  const gris = tanques.subgroups.find(sg => sg.id === 'tricapa_gris');

  assert.equal(beige.imageUrl, BEIGE_TANK_IMAGE_URL);
  assert.notEqual(beige.imageUrl, LEGACY_GRAY_TANK_IMAGE_URL);
  assert.equal(beige.showItemImages, false);
  assert.equal(gris.showItemImages, false);
  assert.equal(beige.items.every(it => it.imageUrl === BEIGE_TANK_IMAGE_URL), true);
});

test('Modal, inline selector, and admin settings all apply organizeTankVisualCatalog and tank views', () => {
  const modal = fs.readFileSync('src/components/vendedores/VisualProductSelectorModal.tsx', 'utf8');
  const inline = fs.readFileSync('src/components/vendedores/InlineVisualProductSelector.tsx', 'utf8');
  const settings = fs.readFileSync('src/components/admin/VisualSelectorSettings.tsx', 'utf8');

  for (const source of [modal, inline, settings]) {
    assert.match(source, /organizeTankVisualCatalog/);
  }
  for (const source of [modal, inline]) {
    assert.match(source, /TankFamilyOverview/);
    assert.match(source, /TankLineCapacityView/);
  }
});
