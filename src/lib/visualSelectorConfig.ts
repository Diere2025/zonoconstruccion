import { Product } from '@/types';

export interface VisualOptionAddon {
  id: string;
  name: string;
  productId: string;
  defaultSelected?: boolean;
}

export interface VisualComboItem {
  productId: string;
  quantity: number;
  customPrice?: number;
  basePrice?: number;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
}

export interface VisualItemOption {
  id: string;
  label: string;
  description?: string;
  badge?: string; // e.g. "Slim", "Chato", "Oferta", "Más Vendido", "Combo"
  imageUrl?: string;
  isActive: boolean;
  price?: number; // displayed price for combo or custom item

  // Single product link
  productId?: string;
  allowCiego?: boolean;
  ciegoProductId?: string;

  // Combo bundle (multiple products in 1 click)
  isCombo?: boolean;
  comboItems?: VisualComboItem[];

  // Base and accessory recommendations
  recommendedBaseCm?: number;
  addons?: VisualOptionAddon[];
}

export interface VisualSubGroup {
  id: string;
  name: string; // e.g. "Tricapa Gris", "Universal", "Combos BioFort"
  description?: string;
  badgeColor?: string;
  imageUrl?: string;
  isActive: boolean;
  itemsViewMode?: 'list' | 'grid';
  showItemImages?: boolean;
  items: VisualItemOption[];
  quickAddItems?: VisualItemOption[];
}

export interface VisualFamily {
  id: string;
  name: string; // e.g. "Tanques de Agua", "Termotanques", "Biodigestores"
  description?: string;
  icon?: string;
  imageUrl?: string;
  isActive: boolean;
  subgroups: VisualSubGroup[];
  directProductIds?: string[];
  /** A top-level card that opens its only subgroup's products immediately. */
  directLine?: boolean;
}

export interface VisualCatalogConfig {
  version: number;
  updatedAt: string;
  showItemImages?: boolean; // default false (show list without images for litrajes)
  itemsViewMode?: 'list' | 'grid'; // default 'list'
  families: VisualFamily[];
  directProductIds?: string[];
  directProductImages?: Record<string, string>;
}

/** Find the catalog step associated with a product shortcut. */
export function findVisualProductOption(config: VisualCatalogConfig | null, productId: string) {
  for (const family of config?.families || []) {
    if (family.isActive === false) continue;
    for (const subgroup of family.subgroups) {
      if (subgroup.isActive === false) continue;
      const item = subgroup.items.find(option =>
        option.isActive !== false && (option.productId === productId || option.ciegoProductId === productId)
      );
      if (item) return { family, subgroup, item, isCiego: item.ciegoProductId === productId };
    }
  }
  return null;
}

/** Move an existing subgroup to the first screen without rebuilding its products. */
export function moveSubgroupToTopLevel(config: VisualCatalogConfig, familyId: string, subgroupId: string): VisualCatalogConfig {
  const parent = config.families.find(family => family.id === familyId);
  const subgroup = parent?.subgroups.find(line => line.id === subgroupId);
  if (!parent || !subgroup) return config;
  const id = `line_${familyId}_${subgroupId}`;
  if (config.families.some(family => family.id === id)) return config;

  const directLine: VisualFamily = {
    id,
    name: subgroup.name,
    description: subgroup.description || `Productos de ${subgroup.name}`,
    imageUrl: subgroup.imageUrl || subgroup.items.find(item => item.imageUrl)?.imageUrl,
    isActive: parent.isActive !== false && subgroup.isActive !== false,
    directLine: true,
    subgroups: [subgroup]
  };
  const families = config.families.flatMap(family => {
    if (family.id !== familyId) return [family];
    const remaining = family.subgroups.filter(line => line.id !== subgroupId);
    return remaining.length ? [{ ...family, subgroups: remaining }, directLine] : [directLine];
  });
  return { ...config, families };
}

export function promoteTermotanqueLines(config: VisualCatalogConfig): VisualCatalogConfig {
  let result = config;
  for (const name of ['universal', 'will', 'cooper']) {
    const parent = result.families.find(family => family.id === 'termotanques' || family.name.trim().toLowerCase() === 'termotanques');
    const line = parent?.subgroups.find(subgroup => subgroup.id === name || subgroup.name.trim().toLowerCase() === name);
    if (parent && line) result = moveSubgroupToTopLevel(result, parent.id, line.id);
  }
  const willIndex = result.families.findIndex(family => family.directLine && ['will', 'cooper'].includes(family.name.trim().toLowerCase()));
  const universalIndex = result.families.findIndex(family => family.directLine && family.name.trim().toLowerCase() === 'universal');
  if (willIndex >= 0 && universalIndex >= 0 && willIndex > universalIndex) {
    const families = [...result.families];
    const [willLine] = families.splice(willIndex, 1);
    families.splice(universalIndex, 0, willLine);
    result = { ...result, families };
  }
  return result;
}

type WholesaleCatalogProduct = Pick<Product, 'name'> & Partial<Pick<Product, 'category' | 'sku'>>;

export type WholesaleCatalogKind = 'tank' | 'accessory' | 'sanitation';

/**
 * Classify known visual families. List membership is determined by the published list.
 */
export function getWholesaleCatalogKind(product: WholesaleCatalogProduct): WholesaleCatalogKind | null {
  const text = `${product.name || ''} ${product.sku || ''} ${product.category || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (text.includes('termotanque')) return null;

  const isAccessory =
    text.includes('flotante') ||
    (text.includes('base') && text.includes('hierro')) ||
    text.includes('automatico tanque') ||
    text.includes('automatico cisterna') ||
    /\b(flotantes|bases|automaticos|accesorios)\b/.test(text);
  if (isAccessory) return 'accessory';

  const isSanitation =
    text.includes('biodigest') ||
    text.includes('autolimp') ||
    text.includes('septica') ||
    text.includes('desengras') ||
    text.includes('registro lodos') ||
    text.includes('registro de lodos') ||
    text.includes('inspeccion');
  if (isSanitation) return 'sanitation';

  const isTank =
    text.includes('cisterna') ||
    text.includes('tricapa') ||
    /\btric\b/.test(text) ||
    text.includes('cuatricapa') ||
    /\bcuatr\b/.test(text) ||
    text.includes('bicapa') ||
    /\bbic\b/.test(text) ||
    text.includes('tanque de agua');

  return isTank ? 'tank' : null;
}

function normalizeProductMatchText(product: Pick<Product, 'name' | 'sku'>): string {
  return `${product.name || ''} ${product.sku || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function findActiveBiodigestorForKit(products: Product[], kitText: string): Product | undefined {
  const normalizedKit = kitText
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const isAuto = /autolimp/.test(normalizedKit);
  const liters = extractLitros(normalizedKit) || (isAuto ? 700 : 0);
  if (!liters) return undefined;

  return products.find(product => {
    if (product.is_active === false) return false;
    const text = normalizeProductMatchText(product);
    if (/kit (?:de )?instalaci|combo|adicional|descuento/.test(text)) return false;
    if (extractLitros(text) !== liters) return false;
    return isAuto
      ? /autolimp/.test(text)
      : text.includes('biodigestor') && !/autolimp/.test(text);
  });
}

/**
 * Complete installation kits charge only their first item (the kit itself).
 * Every following component is included at $0, without an item-level discount.
 * Also self-heals kits whose saved biodigestor ID points to an inactive/legacy product.
 */
export function includeInstallationKitCuplas(config: VisualCatalogConfig, products: Product[]): VisualCatalogConfig {
  const activeProductIds = new Set(
    products.filter(product => product.is_active !== false).map(product => product.id)
  );
  const cupla = products.find(product => {
    const name = product.name.toLowerCase();
    return product.is_active !== false && name.includes('awaduct') && name.includes('cupla') && name.includes('110');
  });

  return {
    ...config,
    families: config.families.map(family => ({
      ...family,
      subgroups: family.subgroups.map(subgroup => {
        if (subgroup.id !== 'kits_instalacion') return subgroup;

        return {
          ...subgroup,
          items: subgroup.items.map(item => {
            if (!item.isCombo) return item;

            const rawComboItems = item.comboItems || [];
            const primaryProductId = item.productId || rawComboItems[0]?.productId;
            const primaryProduct = products.find(product => product.id === primaryProductId);
            const kitText = `${primaryProduct?.name || ''} ${item.label || ''} ${item.description || ''}`;
            const expectedBio = findActiveBiodigestorForKit(products, kitText);

            let healedComboItems = rawComboItems;
            if (expectedBio && !rawComboItems.some(comboItem => comboItem.productId === expectedBio.id)) {
              const inactiveIndex = rawComboItems.findIndex(
                (comboItem, index) => index > 0 && !activeProductIds.has(comboItem.productId)
              );
              if (inactiveIndex >= 0) {
                healedComboItems = rawComboItems.map((comboItem, index) =>
                  index === inactiveIndex ? { ...comboItem, productId: expectedBio.id } : comboItem
                );
              } else if (rawComboItems.length > 0) {
                healedComboItems = [
                  rawComboItems[0],
                  { productId: expectedBio.id, quantity: 1, customPrice: 0 },
                  ...rawComboItems.slice(1)
                ];
              }
            }

            const itemsWithCupla = !cupla || healedComboItems.some(comboItem => comboItem.productId === cupla.id)
              ? healedComboItems
              : [...healedComboItems, { productId: cupla.id, quantity: 2, customPrice: 0 }];

            return {
              ...item,
              productId: primaryProductId,
              comboItems: itemsWithCupla.map((comboItem, index) => index === 0
                ? comboItem
                : {
                    ...comboItem,
                    customPrice: 0,
                    basePrice: 0,
                    discountType: undefined,
                    discountValue: undefined
                  })
            };
          })
        };
      })
    }))
  };
}

export const TANK_COMBOS_SUBGROUP_ID = 'combos_tanques';
export const BEIGE_TANK_IMAGE_URL = 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/visual-selector/1788809550467_pij3c_opt.jpg';
export const LEGACY_GRAY_TANK_IMAGE_URL = 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/products/0.31942131611064806.jpg';

export function isTankFamily(family?: Pick<VisualFamily, 'id' | 'name'> | null): boolean {
  if (!family) return false;
  return family.id === 'tanques' || family.name.trim().toLowerCase().includes('tanques');
}

export function isTankCombosSubgroup(subgroup?: Pick<VisualSubGroup, 'id' | 'name'> | null): boolean {
  return Boolean(subgroup && subgroup.id === TANK_COMBOS_SUBGROUP_ID);
}

export function isTankLineSubgroup(
  family?: Pick<VisualFamily, 'id' | 'name'> | null,
  subgroup?: Pick<VisualSubGroup, 'id' | 'name'> | null
): boolean {
  return isTankFamily(family) && Boolean(subgroup) && !isTankCombosSubgroup(subgroup);
}

/**
 * Keeps tank lines focused on capacities (without repeating per-size tank thumbnails),
 * replaces the stale gray image on Tricapa Beige, and moves all tank combos into a
 * dedicated subgroup directly inside the "Tanques de Agua" family.
 */
export function organizeTankVisualCatalog(config: VisualCatalogConfig): VisualCatalogConfig {
  const families = config.families.map(family => {
    if (!isTankFamily(family)) return family;

    const existingCombosGroup = family.subgroups.find(isTankCombosSubgroup);
    const seenComboIds = new Set<string>();
    const collectedCombos: VisualItemOption[] = [];

    const pushCombo = (item: VisualItemOption) => {
      if (seenComboIds.has(item.id)) return;
      seenComboIds.add(item.id);
      collectedCombos.push(item);
    };

    for (const item of existingCombosGroup?.items || []) {
      pushCombo(item);
    }

    const cleanedLines = family.subgroups
      .filter(subgroup => !isTankCombosSubgroup(subgroup))
      .map(subgroup => {
        const isBeigeLine =
          subgroup.id === 'tricapa_beige' ||
          subgroup.name.trim().toLowerCase().includes('beige');
        const resolvedSubgroupImage =
          isBeigeLine && (!subgroup.imageUrl || subgroup.imageUrl === LEGACY_GRAY_TANK_IMAGE_URL)
            ? BEIGE_TANK_IMAGE_URL
            : subgroup.imageUrl;

        const capacityItems: VisualItemOption[] = [];
        for (const item of subgroup.items || []) {
          const isComboItem = Boolean(item.isCombo || (item.comboItems && item.comboItems.length > 0));
          if (isComboItem) {
            pushCombo(item);
            continue;
          }
          const fixedImageUrl =
            isBeigeLine && item.imageUrl === LEGACY_GRAY_TANK_IMAGE_URL
              ? resolvedSubgroupImage
              : item.imageUrl;
          capacityItems.push(fixedImageUrl !== item.imageUrl ? { ...item, imageUrl: fixedImageUrl } : item);
        }

        return {
          ...subgroup,
          imageUrl: resolvedSubgroupImage,
          showItemImages: false,
          items: capacityItems
        };
      });

    if (!existingCombosGroup && collectedCombos.length === 0) {
      return { ...family, subgroups: cleanedLines };
    }

    const combosSubgroup: VisualSubGroup = {
      id: TANK_COMBOS_SUBGROUP_ID,
      name: existingCombosGroup?.name || 'Combos de Tanques',
      description:
        existingCombosGroup?.description ||
        'Combos promocionales con base, flotante o bombas listos en 1 clic',
      badgeColor: existingCombosGroup?.badgeColor || 'bg-amber-500 text-white',
      imageUrl:
        existingCombosGroup?.imageUrl ||
        collectedCombos.find(item => item.imageUrl)?.imageUrl ||
        BEIGE_TANK_IMAGE_URL,
      isActive: existingCombosGroup?.isActive ?? true,
      showItemImages: true,
      items: collectedCombos
    };

    return {
      ...family,
      subgroups: [...cleanedLines, combosSubgroup]
    };
  });

  return { ...config, families };
}

export const DEFAULT_FAMILY_IMAGES: Record<string, string> = {
  tanques: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.20177720182888725.jpg',
  termotanques: 'https://placehold.co/400x400/f59e0b/ffffff?text=Termotanques',
  biodigestores: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
  pinturas: 'https://placehold.co/400x400/10b981/ffffff?text=Pinturas',
  otros: 'https://placehold.co/400x400/64748b/ffffff?text=Otros+Productos'
};

/** Supply-only bundles: current catalog prices, with 15% off bios and chambers. */
export function includeCompleteBioCombos(config: VisualCatalogConfig, products: Product[]): VisualCatalogConfig {
  const text = (p: Product) => `${p.name} ${p.sku || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const active = products.filter(p => p.is_active !== false && !/kit (?:de )?instalaci|combo|adicional|descuento/.test(text(p)));
  const find = (match: (name: string) => boolean) => active.find(p => match(text(p)));
  const chamber = find(n => /\bwp\b/.test(n) && /desengrasadora|desgrasadora/.test(n) && n.includes('canasto'));
  const inspection = find(n => /\bwp\b/.test(n) && /inspeccion|\bcii\b/.test(n));
  const pipe = find(n => n.includes('awaduct') && n.includes('110') && /4\s*(?:mts|m\b|metros)/.test(n) && /cano/.test(n));
  const tee = find(n => n.includes('ramal t') && n.includes('110'));
  const elbow45 = find(n => n.includes('codo') && n.includes('110') && n.includes('45') && /\bmh\b/.test(n))
    || find(n => n.includes('codo') && n.includes('110') && n.includes('45'));
  const elbow90 = find(n => n.includes('codo') && n.includes('110') && n.includes('90') && /\bmh\b/.test(n))
    || find(n => n.includes('codo') && n.includes('110') && n.includes('90'));
  const coupling = find(n => n.includes('awaduct') && n.includes('cupla') && n.includes('110'));
  const cap = find(n => /sombrer/.test(n) && n.includes('110'));
  const lubricant = find(n => /lusqtoff|lustoff|lustqoff|lusqto[f]+/.test(n) && n.includes('lubricante'));
  const biolam = find(n => n.includes('biolam'));
  const specs = [
    { liters: 700, auto: true, pipes: 3 },
    { liters: 500, auto: false, pipes: 3 },
    { liters: 600, auto: false, pipes: 3 },
    { liters: 750, auto: false, pipes: 3 },
    { liters: 1000, auto: false, pipes: 4 },
    { liters: 3000, auto: false, pipes: 5 }
  ];
  const subgroup: VisualSubGroup = {
    id: 'combos_completos', name: 'Combos Completos',
    showItemImages: false,
    description: 'Sin instalación. 15% OFF en biodigestores y cámaras; accesorios a precio de lista.',
    imageUrl: DEFAULT_FAMILY_IMAGES.biodigestores,
    badgeColor: 'bg-blue-600 text-white', isActive: true,
    items: specs.map(spec => {
      const bio = find(n => extractLitros(n) === spec.liters && (spec.auto ? /autolimp/.test(n) : n.includes('biodigestor') && !/autolimp/.test(n)));
      const secondary = spec.auto ? find(n => n.includes('lodos')) : find(n => n.includes('septica') && extractLitros(n) === spec.liters);
      const components: [Product | undefined, number, boolean][] = [
        [bio, 1, true], [secondary, 1, true], [chamber, 1, true], [inspection, 1, true],
        [pipe, spec.pipes, false], [tee, 1, false], [elbow45, 2, false], [elbow90, 2, false],
        [coupling, 2, false],
        ...(!spec.auto ? [[cap, 1, false]] as [Product | undefined, number, boolean][] : []),
        [lubricant, 1, false], [biolam, 1, false]
      ];
      const complete = components.every(([product]) => product && product.price > 0);
      return {
        id: `combo_completo_${spec.auto ? 'autolimpiable' : 'convencional'}_${spec.liters}`,
        label: `${spec.liters}L · ${spec.auto ? 'Autolimpiable' : 'Convencional'}`,
        description: subgroupDescription(spec.auto),
        badge: '15% OFF bios y cámaras', imageUrl: bio?.image_url || DEFAULT_FAMILY_IMAGES.biodigestores,
        isActive: complete, isCombo: true,
        comboItems: complete ? components.map(([product, quantity, discounted]) => ({
          productId: product!.id, quantity,
          ...(discounted ? { basePrice: product!.price, customPrice: Math.round(product!.price * 0.85), discountType: 'percentage' as const, discountValue: 15 } : {})
        })) : []
      };
    })
  };
  const basicCombos: VisualSubGroup = {
    id: 'combos_biofort', name: 'COMBOS',
    description: 'Biodigestor + séptica o registro de lodos + inspección. Sin instalación, caños ni accesorios. 15% OFF.',
    imageUrl: DEFAULT_FAMILY_IMAGES.biodigestores,
    badgeColor: 'bg-blue-600 text-white', showItemImages: false, isActive: true,
    quickAddItems: chamber && chamber.price > 0 ? [{
      id: 'extra_wp_desengrasadora', label: 'WP - Camara Desengrasadora C/canasto',
      badge: '15% OFF', isActive: true, isCombo: true,
      comboItems: [{ productId: chamber.id, quantity: 1, basePrice: chamber.price,
        customPrice: Math.round(chamber.price * 0.85), discountType: 'percentage', discountValue: 15 }]
    }] : [],
    items: [...specs].sort((a, b) => Number(a.auto) - Number(b.auto) || a.liters - b.liters).map(spec => {
      const bio = find(n => extractLitros(n) === spec.liters && (spec.auto ? /autolimp/.test(n) : n.includes('biodigestor') && !/autolimp/.test(n)));
      const secondary = spec.auto ? find(n => n.includes('lodos')) : find(n => n.includes('septica') && extractLitros(n) === spec.liters);
      const components = [bio, secondary, inspection];
      const complete = components.every(product => product && product.price > 0);
      return {
        id: spec.auto ? 'combo_autolimpiante_completo' : `combo_bio_${spec.liters}_sin_desengrasante`,
        label: `${spec.liters}L · ${spec.auto ? 'Autolimpiable' : 'Convencional'}`,
        description: `${spec.auto ? 'Registro de lodos' : `Séptica ${spec.liters}L`} + cámara de inspección.`,
        badge: '15% OFF bios y cámaras', isActive: complete, isCombo: true,
        comboItems: complete ? components.map(product => ({
          productId: product!.id, quantity: 1, basePrice: product!.price,
          customPrice: Math.round(product!.price * 0.85), discountType: 'percentage' as const, discountValue: 15
        })) : []
      };
    })
  };
  const biolamCombos: VisualSubGroup = {
    ...basicCombos,
    id: 'combos_con_biolam', name: 'Combos con Biolam',
    description: 'Todos los modelos con Biolam incluido. 15% OFF en los cuatro productos, sin instalación ni cañería.',
    items: [...basicCombos.items].sort((a, b) => extractLitros(a.label) - extractLitros(b.label)).map(item => {
      const available = item.isActive && Boolean(biolam && biolam.price > 0);
      return {
        ...item, id: `${item.id}_con_biolam`,
        label: `${item.label} + Biolam`,
        description: item.description!.replace(/\.$/, ' + Biolam 500g.'),
        badge: '15% OFF en los 4 productos', isActive: available,
        comboItems: available ? [...item.comboItems!, {
          productId: biolam!.id, quantity: 1, basePrice: biolam!.price,
          customPrice: Math.round(biolam!.price * 0.85), discountType: 'percentage' as const, discountValue: 15
        }] : []
      };
    })
  };
  const families = config.families.map(family => {
    if (family.id !== 'biodigestores' && !family.name.toLowerCase().includes('biodigestores')) return family;
    const existing = family.subgroups.find(group => group.id === subgroup.id);
    const existingBasic = family.subgroups.find(group => group.id === basicCombos.id);
    const existingBiolam = family.subgroups.find(group => group.id === biolamCombos.id);
    const subgroups = family.subgroups.filter(group => group.id !== subgroup.id && group.id !== biolamCombos.id).map(group => group.id === basicCombos.id
      ? { ...basicCombos, isActive: group.isActive }
      : group.id === 'kits_instalacion' ? {
        ...group, showItemImages: false,
        items: group.items.map(item => ({
          ...item,
          description: item.isCombo ? 'Cámaras, cañería, accesorios y mano de obra incluidos.' : item.description
        }))
      } : group);
    if (!existingBasic) subgroups.push(basicCombos);
    return { ...family, subgroups: [...subgroups, { ...biolamCombos, isActive: existingBiolam?.isActive ?? true }, { ...subgroup, isActive: existing?.isActive ?? true }] };
  });
  return { ...config, families };
}

function subgroupDescription(auto: boolean): string {
  return `Sin instalación: biodigestor, ${auto ? 'cámara de lodos' : 'cámara séptica'}, desengrasadora, inspección, cañería y accesorios. Cada producto con su precio.`;
}

export function extractLitros(name: string): number {
  const match = name.match(/(\d+)\s*(?:l\b|litros?|lt)/i);
  if (match) return parseInt(match[1], 10);
  const numMatch = name.match(/\b(\d{3,4})\b/);
  if (numMatch) return parseInt(numMatch[1], 10);
  return 0;
}

export function getRecommendedBaseCm(litros: number, model = ''): number {
  if (!/chato|cisterna/i.test(model)) {
    const slim = /slim/i.test(model);
    if (litros === 500) return slim ? 70 : 98;
    if (!slim) {
      if (litros === 300) return 70;
      if (litros === 600) return 98;
      if ([750, 1000, 1200].includes(litros)) return 113;
    }
  }
  if (litros <= 300) return 74;
  if (litros <= 600) return 85;
  if (litros <= 1200) return 102;
  return 145;
}

/**
 * Finds the recommended Base de Hierro product for a given diameter in cm.
 */
export function findRecommendedBase(products: Product[], recommendedBaseCm?: number): Product | undefined {
  if (!recommendedBaseCm) return undefined;
  if ([70, 98, 113].includes(recommendedBaseCm)) {
    const name = `base hierro reforzada mallada ${recommendedBaseCm} cms`;
    return products.find(p => p.is_active !== false && p.name.trim().toLowerCase() === name);
  }
  const cmStr = `${recommendedBaseCm}`;

  const bases = products.filter(p => {
    if (p.is_active === false) return false;
    const text = `${p.name} ${p.sku || ''}`.toLowerCase();
    return text.includes('base') && text.includes('hierro') && text.includes(cmStr);
  });

  return bases[0];
}

/**
 * Finds the standard Flotante Eco 1/2" product.
 */
export function findFlotanteProduct(products: Product[]): Product | undefined {
  return products.find(p => {
    if (p.is_active === false) return false;
    const text = `${p.name} ${p.sku || ''}`.toLowerCase();
    return text.includes('flotante') && text.includes('eco');
  }) || products.find(p => {
    if (p.is_active === false) return false;
    const text = `${p.name} ${p.sku || ''}`.toLowerCase();
    return text.includes('flotante');
  });
}

/**
 * Generates an initial, fully-populated, dynamic visual catalog config
 * based on what actually exists in the active product database.
 * This guarantees zero "ghost" or non-existing options (e.g. no 3000L for Bicapa).
 */
export function generateDefaultVisualConfig(products: Product[]): VisualCatalogConfig {
  const activeProducts = products.filter(p => p.is_active !== false && p.category !== 'Interno');

  // --- TANQUES ---
  const tankColorDefs = [
    {
      id: 'tricapa_gris',
      name: 'Tricapa Gris',
      description: '3 Capas con Protección UV y Antibacterial',
      badgeColor: 'bg-slate-700 text-white',
      imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.20177720182888725.jpg',
      matchFn: (name: string) => name.includes('tric') && name.includes('gris')
    },
    {
      id: 'tricapa_beige',
      name: 'Tricapa Beige',
      description: '3 Capas Térmicas y Estéticas Arena',
      badgeColor: 'bg-amber-100 text-amber-900 border border-amber-300',
      imageUrl: BEIGE_TANK_IMAGE_URL,
      matchFn: (name: string) => name.includes('tric') && name.includes('beige')
    },
    {
      id: 'cuatricapa_blanco',
      name: 'Cuatricapa Blanco',
      description: '4 Capas de Máxima Durabilidad e Higiene',
      badgeColor: 'bg-slate-100 text-slate-800 border border-slate-300',
      imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.3675341311280603.jpg',
      matchFn: (name: string) => name.includes('cuatr')
    },
    {
      id: 'bicapa_negro',
      name: 'Bicapa Negro',
      description: '2 Capas Económicas de Gran Resistencia',
      badgeColor: 'bg-neutral-900 text-white',
      imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4898699852366949.jpg',
      matchFn: (name: string) => (name.includes('bic ') || name.includes('bicapa')) && !name.includes('tric') && !name.includes('cuatr')
    },
    {
      id: 'cisternas',
      name: 'Cisternas',
      description: 'Cisternas reforzadas para enterrar',
      badgeColor: 'bg-emerald-800 text-white',
      imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/visual-selector/1788809405398_cisterna_aquafort.jpg',
      matchFn: (name: string) => name.includes('cisterna')
    }
  ];

  const tanquesSubgroups: VisualSubGroup[] = tankColorDefs.map(colorDef => {
    // Find all products for this color
    const colorProducts = activeProducts.filter(p => {
      const text = `${p.name} ${p.sku || ''}`.toLowerCase();
      if (colorDef.id !== 'cisternas' && text.includes('cisterna')) return false;
      if (text.includes('base') || text.includes('flotante')) return false;
      return colorDef.matchFn(text);
    });

    const nonCiego = colorProducts.filter(p => !p.name.toLowerCase().includes('ciego'));
    const ciegoProds = colorProducts.filter(p => p.name.toLowerCase().includes('ciego'));

    const items: VisualItemOption[] = nonCiego.map(prod => {
      const litros = extractLitros(prod.name);
      const isSlim = prod.name.toLowerCase().includes('slim');
      const isChato = prod.name.toLowerCase().includes('chato');

      let label = `${litros}L`;
      let badge: string | undefined = undefined;
      if (isSlim) {
        label = `Slim ${litros}L`;
        badge = 'Slim';
      } else if (isChato) {
        label = `Chato ${litros}L`;
        badge = 'Chato';
      }

      // Find matching ciego variant without cross-matching Slim/Chato/color
      const prodNameLower = prod.name.toLowerCase().trim();
      const prodHasBeige = prodNameLower.includes('beige');
      const ciegoMatch =
        ciegoProds.find(cp => cp.parent_id === prod.id) ||
        ciegoProds.find(cp => cp.name.toLowerCase().trim() === `${prodNameLower} (ciego)`) ||
        ciegoProds.find(cp => {
          const cpLower = cp.name.toLowerCase();
          return (
            extractLitros(cp.name) === litros &&
            cpLower.includes('slim') === isSlim &&
            cpLower.includes('chato') === isChato &&
            cpLower.includes('beige') === prodHasBeige
          );
        });

      return {
        id: `item_${prod.id}`,
        label,
        description: prod.name,
        badge,
        imageUrl: prod.image_url || colorDef.imageUrl,
        isActive: true,
        productId: prod.id,
        allowCiego: Boolean(ciegoMatch),
        ciegoProductId: ciegoMatch?.id,
        recommendedBaseCm: getRecommendedBaseCm(litros, prod.name + " " + (prod.sku || ""))
      };
    }).sort((a, b) => {
      const litA = extractLitros(a.label);
      const litB = extractLitros(b.label);
      if (litA !== litB) return litA - litB;
      return a.label.localeCompare(b.label);
    });

    return {
      id: colorDef.id,
      name: colorDef.name,
      description: colorDef.description,
      badgeColor: colorDef.badgeColor,
      imageUrl: colorDef.imageUrl,
      showItemImages: false,
      isActive: true,
      items
    };
  });

  // --- TERMOTANQUES ---
  const termoBrandDefs = [
    {
      id: 'universal',
      name: 'Universal',
      description: 'Línea Universal de Alta Eficiencia',
      imageUrl: 'https://placehold.co/400x400/3b82f6/ffffff?text=Termotanque+Universal',
      matchFn: (name: string) => name.includes('universal') && (name.includes('termo') || name.includes('tue'))
    },
    {
      id: 'will',
      name: 'Will',
      description: 'Línea Will de Gran Rendimiento',
      imageUrl: 'https://placehold.co/400x400/0ea5e9/ffffff?text=Termotanque+Will',
      matchFn: (name: string) => (name.includes('will') || name.includes('cooper')) && (name.includes('termo') || name.includes('tce'))
    }
  ];

  const termoSubgroups: VisualSubGroup[] = termoBrandDefs.map(brandDef => {
    const brandProducts = activeProducts.filter(p => {
      const text = `${p.name} ${p.sku || ''}`.toLowerCase();
      return brandDef.matchFn(text);
    });

    const items: VisualItemOption[] = brandProducts.map(prod => {
      const litros = extractLitros(prod.name);
      return {
        id: `item_${prod.id}`,
        label: litros > 0 ? `${litros}L` : prod.name,
        description: prod.name,
        badge: litros > 0 ? `${litros}L` : undefined,
        imageUrl: prod.image_url || brandDef.imageUrl,
        isActive: true,
        productId: prod.id,
        allowCiego: false
      };
    }).sort((a, b) => {
      const litA = extractLitros(a.label);
      const litB = extractLitros(b.label);
      return litA - litB;
    });

    return {
      id: brandDef.id,
      name: brandDef.name,
      description: brandDef.description,
      imageUrl: brandDef.imageUrl,
      isActive: true,
      items
    };
  });

  const bioKitsInstalacion = activeProducts.filter(p => {
    const text = `${p.name} ${p.sku || ''}`.toLowerCase();
    return text.includes('kit instalaci') || text.includes('adicionales instalaci');
  });

  const bioCombos = activeProducts.filter(p => {
    const text = `${p.name} ${p.sku || ''}`.toLowerCase();
    const isBio = text.includes('biodigestor') || text.includes('séptic') || text.includes('septic') || text.includes('biofort');
    return isBio && text.includes('combo') && !text.includes('kit instalaci');
  });

  const bioIndividuales = activeProducts.filter(p => {
    const text = `${p.name} ${p.sku || ''}`.toLowerCase();
    const isBio = text.includes('biodigestor') || text.includes('séptic') || text.includes('septic') || text.includes('biofort') || text.includes('desengrasadora') || text.includes('lodos');
    return isBio && !text.includes('kit instalaci') && !text.includes('combo') && !text.includes('adicionales');
  });

  const bioComponentProducts = products.filter(p =>
    p.is_active !== false && !/kit (?:de )?instalaci|combo|adicional|descuento/.test(normalizeProductMatchText(p))
  );
  const findBioComponent = (match: (text: string) => boolean) =>
    bioComponentProducts.find(p => match(normalizeProductMatchText(p)));

  const pDesengrasadora =
    findBioComponent(n => /\bwp\b/.test(n) && /desengrasadora|desgrasadora/.test(n) && n.includes('canasto')) ||
    findBioComponent(n => !n.includes('biofort') && /desengrasadora|desgrasadora/.test(n)) ||
    findBioComponent(n => /desengrasadora|desgrasadora/.test(n));
  const pInspeccion =
    findBioComponent(n => /\bwp\b/.test(n) && /inspeccion|\bcii\b/.test(n)) ||
    findBioComponent(n => n.includes('camara de inspeccion') || /\bcii\b/.test(n));
  const pCano110 = findBioComponent(n => n.includes('awaduct') && n.includes('110') && /4\s*(?:mts|m\b|metros)/.test(n) && n.includes('cano'));
  const pRamalT = findBioComponent(n => n.includes('ramal t') && n.includes('110'));
  const pCodo90 =
    findBioComponent(n => n.includes('codo') && n.includes('110') && n.includes('90') && /\bmh\b/.test(n)) ||
    findBioComponent(n => n.includes('codo') && n.includes('110') && n.includes('90'));
  const pCodo45 =
    findBioComponent(n => n.includes('codo') && n.includes('110') && n.includes('45') && /\bmh\b/.test(n)) ||
    findBioComponent(n => n.includes('codo') && n.includes('110') && n.includes('45'));
  const pCupla110 = findBioComponent(n => n.includes('awaduct') && n.includes('cupla') && n.includes('110'));
  const pBiolam = findBioComponent(n => n.includes('biolam'));
  const pSombrero = findBioComponent(n => /sombrer/.test(n) && n.includes('110'));
  const pLusqtoff = findBioComponent(n => /lusqtoff|lustoff|lustqoff|lusqto[f]+/.test(n) && n.includes('lubricante'));
  const pDescuento = products.find(p => p.is_active !== false && p.name.toLowerCase().includes('descuento combo biodigestor'));

  const createDiscountedComboItem = (prod?: Product, defaultPrice?: number, discountPct: number = 15): VisualComboItem[] => {
    if (!prod) return [];
    const base = prod.price || defaultPrice || 0;
    const custom = Math.round(base * (1 - discountPct / 100));
    return [{
      productId: prod.id,
      quantity: 1,
      customPrice: custom,
      basePrice: base,
      discountType: 'percentage',
      discountValue: discountPct
    }];
  };

  const findBioByLiters = (liters: number) =>
    findBioComponent(n => extractLitros(n) === liters && n.includes('biodigestor') && !/autolimp/.test(n));
  const findSepticaByLiters = (liters: number) =>
    findBioComponent(n => extractLitros(n) === liters && n.includes('septica'));

  const pBio500 = findBioByLiters(500);
  const pSep500 = findSepticaByLiters(500);
  const pBio600 = findBioByLiters(600);
  const pSep600 = findSepticaByLiters(600);
  const pBio750 = findBioByLiters(750);
  const pSep750 = findSepticaByLiters(750);
  const pBio1000 = findBioByLiters(1000);
  const pSep1000 = findSepticaByLiters(1000);
  const pBio3000 = findBioByLiters(3000);
  const pSep3000 = findSepticaByLiters(3000);
  const pBioAuto700 = findBioComponent(n => extractLitros(n) === 700 && /autolimp/.test(n));
  const pRegLodos = findBioComponent(n => n.includes('lodos'));

  const buildKitComboItems = (kitProd: Product): VisualComboItem[] | undefined => {
    const name = kitProd.name.toLowerCase();
    if (name.includes('adicional')) return undefined;

    const items: VisualComboItem[] = [
      { productId: kitProd.id, quantity: 1, customPrice: kitProd.price }
    ];

    if (name.includes('autolimpiante') || name.includes('autolimpiable')) {
      if (pBioAuto700) items.push({ productId: pBioAuto700.id, quantity: 1, customPrice: 0 });
      if (pRegLodos) items.push({ productId: pRegLodos.id, quantity: 1, customPrice: 0 });
      if (pDesengrasadora) items.push({ productId: pDesengrasadora.id, quantity: 1, customPrice: 0 });
      if (pInspeccion) items.push({ productId: pInspeccion.id, quantity: 1, customPrice: 0 });
      if (pCano110) items.push({ productId: pCano110.id, quantity: 3, customPrice: 0 });
      if (pRamalT) items.push({ productId: pRamalT.id, quantity: 1, customPrice: 0 });
      if (pCodo90) items.push({ productId: pCodo90.id, quantity: 2, customPrice: 0 });
      if (pCodo45) items.push({ productId: pCodo45.id, quantity: 2, customPrice: 0 });
      if (pCupla110) items.push({ productId: pCupla110.id, quantity: 2, customPrice: 0 });
      if (pBiolam) items.push({ productId: pBiolam.id, quantity: 1, customPrice: 0 });
      if (pLusqtoff) items.push({ productId: pLusqtoff.id, quantity: 1, customPrice: 0 });
      return items;
    }

    let bProd = pBio500;
    let sProd = pSep500;
    let canoQty = 3;

    if (name.includes('600')) {
      bProd = pBio600;
      sProd = pSep600;
      canoQty = 3;
    } else if (name.includes('750')) {
      bProd = pBio750;
      sProd = pSep750;
      canoQty = 3;
    } else if (name.includes('1000')) {
      bProd = pBio1000;
      sProd = pSep1000;
      canoQty = 4;
    } else if (name.includes('3000')) {
      bProd = pBio3000;
      sProd = pSep3000;
      canoQty = 5;
    }

    if (bProd) items.push({ productId: bProd.id, quantity: 1, customPrice: 0 });
    if (sProd) items.push({ productId: sProd.id, quantity: 1, customPrice: 0 });
    if (pDesengrasadora) items.push({ productId: pDesengrasadora.id, quantity: 1, customPrice: 0 });
    if (pInspeccion) items.push({ productId: pInspeccion.id, quantity: 1, customPrice: 0 });
    if (pCano110) items.push({ productId: pCano110.id, quantity: canoQty, customPrice: 0 });
    if (pRamalT) items.push({ productId: pRamalT.id, quantity: 1, customPrice: 0 });
    if (pCodo90) items.push({ productId: pCodo90.id, quantity: 2, customPrice: 0 });
    if (pCodo45) items.push({ productId: pCodo45.id, quantity: 2, customPrice: 0 });
    if (pCupla110) items.push({ productId: pCupla110.id, quantity: 2, customPrice: 0 });
    if (pBiolam) items.push({ productId: pBiolam.id, quantity: 1, customPrice: 0 });
    if (pSombrero) items.push({ productId: pSombrero.id, quantity: 1, customPrice: 0 });
    if (pLusqtoff) items.push({ productId: pLusqtoff.id, quantity: 1, customPrice: 0 });

    return items;
  };

  const bioSubgroups: VisualSubGroup[] = [
    {
      id: 'kits_instalacion',
      name: 'Kits de Instalación Completa',
      description: 'Incluye Biodigestor, Cámaras, Cañería Awaduct, Accesorios e Instalación',
      badgeColor: 'bg-emerald-600 text-white',
      imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/products/0.9509750112986566.png',
      isActive: true,
      items: bioKitsInstalacion.map(prod => {
        const comboItems = buildKitComboItems(prod);
        return {
          id: `item_${prod.id}`,
          label: prod.name,
          description: prod.name,
          badge: comboItems ? 'Kit Completo' : 'Adicional',
          imageUrl: prod.image_url || 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/products/0.9509750112986566.png',
          isActive: true,
          productId: prod.id,
          price: prod.price,
          isCombo: Boolean(comboItems),
          comboItems
        };
      })
    },
    {
      id: 'combos_biofort',
      name: 'Combos Estándar',
      description: 'Sistemas sépticos completos BioFort sin desengrasadora (15% OFF)',
      badgeColor: 'bg-blue-600 text-white',
      imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
      isActive: true,
      items: [
        {
          id: 'combo_bio_500_sin_desengrasante',
          label: 'Combo Bio 500L (Sin desengrasante)',
          description: 'Biodigestor 500L + Séptica 500L + Kit Cámara Inspección + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 391850,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio500, 258600, 15),
            ...createDiscountedComboItem(pSep500, 129900, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15)
          ]
        },
        {
          id: 'combo_bio_600_sin_desengrasante',
          label: 'Combo Bio 600L (Sin desengrasante)',
          description: 'Biodigestor 600L + Séptica 600L + Kit Cámara Inspección + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 424405,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio600, 274900, 15),
            ...createDiscountedComboItem(pSep600, 151900, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15)
          ]
        },
        {
          id: 'combo_bio_750_sin_desengrasante',
          label: 'Combo Bio 750L (Sin desengrasante)',
          description: 'Biodigestor 750L + Séptica 750L + Kit Cámara Inspección + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 461550,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio750, 303800, 15),
            ...createDiscountedComboItem(pSep750, 166700, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15)
          ]
        },
        {
          id: 'combo_bio_1000_sin_desengrasante',
          label: 'Combo Bio 1000L (Sin desengrasante)',
          description: 'Biodigestor 1000L + Séptica 1000L + Kit Cámara Inspección + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 535330,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio1000, 336300, 15),
            ...createDiscountedComboItem(pSep1000, 221000, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15)
          ]
        },
        {
          id: 'combo_bio_3000_sin_desengrasante',
          label: 'Combo Bio 3000L (Sin desengrasante)',
          description: 'Biodigestor 3000L + Séptica 3000L + Kit Cámara Inspección + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 1291405,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio3000, 851800, 15),
            ...createDiscountedComboItem(pSep3000, 595000, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15)
          ]
        },
        {
          id: 'combo_autolimpiante_completo',
          label: 'Combo Autolimpiable 700L (Sin desengrasante)',
          description: 'Biodigestor Autolimpiante 700L + Reg. Lodos + Kit Cámara + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 525980,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBioAuto700, 489600, 15),
            ...createDiscountedComboItem(pRegLodos, 56700, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15)
          ]
        }
      ]
    },
    {
      id: 'combos_desengrasadora',
      name: 'Combos con Desengrasadora',
      description: 'Kits completos BioFort con Cámara Desengrasante c/ Canasto (15% OFF)',
      badgeColor: 'bg-emerald-600 text-white',
      imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
      isActive: true,
      items: [
        {
          id: 'combo_bio_500_con_desengrasante',
          label: 'Combo Bio 500L (Con desengrasadora)',
          description: 'Biodigestor 500L + Séptica 500L + Kit Cámara + Cám. Desengrasante c/canasto + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 481100,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio500, 258600, 15),
            ...createDiscountedComboItem(pSep500, 129900, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15),
            ...createDiscountedComboItem(pDesengrasadora, 105000, 15)
          ]
        },
        {
          id: 'combo_bio_600_con_desengrasante',
          label: 'Combo Bio 600L (Con desengrasadora)',
          description: 'Biodigestor 600L + Séptica 600L + Kit Cámara + Cám. Desengrasante c/canasto + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 513655,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio600, 274900, 15),
            ...createDiscountedComboItem(pSep600, 151900, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15),
            ...createDiscountedComboItem(pDesengrasadora, 105000, 15)
          ]
        },
        {
          id: 'combo_bio_750_con_desengrasante',
          label: 'Combo Bio 750L (Con desengrasadora)',
          description: 'Biodigestor 750L + Séptica 750L + Kit Cámara + Cám. Desengrasante c/canasto + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 550800,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio750, 303800, 15),
            ...createDiscountedComboItem(pSep750, 166700, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15),
            ...createDiscountedComboItem(pDesengrasadora, 105000, 15)
          ]
        },
        {
          id: 'combo_bio_1000_con_desengrasante',
          label: 'Combo Bio 1000L (Con desengrasadora)',
          description: 'Biodigestor 1000L + Séptica 1000L + Kit Cámara + Cám. Desengrasante c/canasto + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 624580,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio1000, 336300, 15),
            ...createDiscountedComboItem(pSep1000, 221000, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15),
            ...createDiscountedComboItem(pDesengrasadora, 105000, 15)
          ]
        },
        {
          id: 'combo_bio_3000_con_desengrasante',
          label: 'Combo Bio 3000L (Con desengrasadora)',
          description: 'Biodigestor 3000L + Séptica 3000L + Kit Cámara + Cám. Desengrasante c/canasto + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 1380655,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBio3000, 851800, 15),
            ...createDiscountedComboItem(pSep3000, 595000, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15),
            ...createDiscountedComboItem(pDesengrasadora, 105000, 15)
          ]
        },
        {
          id: 'combo_autolimpiable_700_con_desengrasante',
          label: 'Combo Autolimpiable 700L (Con desengrasadora)',
          description: 'Biodigestor Autolimpiante 700L + Reg. Lodos + Kit Cámara + Cám. Desengrasante c/canasto + Biolam (15% OFF)',
          badge: 'Combo 15% OFF',
          imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          price: 615230,
          isCombo: true,
          comboItems: [
            ...createDiscountedComboItem(pBioAuto700, 489600, 15),
            ...createDiscountedComboItem(pRegLodos, 56700, 15),
            ...createDiscountedComboItem(pInspeccion, 54000, 15),
            ...createDiscountedComboItem(pBiolam, 18500, 15),
            ...createDiscountedComboItem(pDesengrasadora, 105000, 15)
          ]
        }
      ]
    },
    {
      id: 'individuales',
      name: 'Biodigestores y Cámaras Individuales',
      description: 'Tanques Biodigestores, Cámaras Sépticas y Desengrasadoras unitarias',
      imageUrl: 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
      isActive: true,
      items: bioIndividuales.map(prod => {
        const litros = extractLitros(prod.name);
        return {
          id: `item_${prod.id}`,
          label: prod.name,
          description: prod.name,
          badge: litros > 0 ? `${litros}L` : undefined,
          imageUrl: prod.image_url || 'https://ckvbyfgsbjbfaqotmeld.supabase.co/storage/v1/object/public/product-images/0.4963342225093239.webp',
          isActive: true,
          productId: prod.id
        };
      })
    }
  ];

  return organizeTankVisualCatalog(promoteTermotanqueLines(includeCompleteBioCombos({
    version: 2,
    updatedAt: new Date().toISOString(),
    showItemImages: true,
    itemsViewMode: 'grid',
    families: [
      {
        id: 'tanques',
        name: 'Tanques de Agua',
        description: 'Tricapa Gris, Beige, Cuatricapa y Bicapa en todos los litrajes',
        imageUrl: DEFAULT_FAMILY_IMAGES.tanques,
        isActive: true,
        subgroups: tanquesSubgroups
      },
      {
        id: 'termotanques',
        name: 'Termotanques',
        description: 'Línea Universal de alto rendimiento',
        imageUrl: DEFAULT_FAMILY_IMAGES.termotanques,
        isActive: true,
        subgroups: termoSubgroups
      },
      {
        id: 'biodigestores',
        name: 'Biodigestores BioFort',
        description: 'Sistemas sépticos individuales y combos completos',
        imageUrl: DEFAULT_FAMILY_IMAGES.biodigestores,
        isActive: true,
        subgroups: bioSubgroups
      }
    ]
  }, products)));
}

export function generateWholesaleVisualConfig(products: Product[], retailConfig?: VisualCatalogConfig): VisualCatalogConfig {
  const allowedProducts = products;
  const defaultConfig = generateDefaultVisualConfig(allowedProducts);
  const tankFamily = defaultConfig.families.find(family => family.id === 'tanques');

  const accessoryProducts = allowedProducts.filter(product => getWholesaleCatalogKind(product) === 'accessory');
  const accessoryGroups = [
    {
      id: 'flotantes',
      name: 'Flotantes',
      description: 'Flotantes disponibles para tanques de agua',
      matches: (product: Product) => normalizeCatalogText(product).includes('flotante')
    },
    {
      id: 'bases',
      name: 'Bases para Tanques',
      description: 'Bases de hierro reforzadas por medida',
      matches: (product: Product) => {
        const text = normalizeCatalogText(product);
        return text.includes('base') && text.includes('hierro');
      }
    },
    {
      id: 'automaticos',
      name: 'Automáticos',
      description: 'Automáticos para tanque y cisterna',
      matches: (product: Product) => normalizeCatalogText(product).includes('automatico')
    }
  ];

  const accessorySubgroups: VisualSubGroup[] = accessoryGroups.flatMap(group => {
    const matches = accessoryProducts.filter(group.matches);
    if (matches.length === 0) return [];

    return [{
      id: `mayorista_${group.id}`,
      name: group.name,
      description: group.description,
      imageUrl: matches.find(product => product.image_url)?.image_url,
      isActive: true,
      itemsViewMode: 'grid' as const,
      showItemImages: true,
      items: matches.map(product => ({
        id: `item_${product.id}`,
        label: product.name,
        description: product.name,
        imageUrl: product.image_url,
        isActive: true,
        productId: product.id
      }))
    }];
  });

  const assignedAccessoryIds = new Set(
    accessorySubgroups.flatMap(subgroup => subgroup.items.map(item => item.productId).filter(Boolean))
  );
  const otherAccessories = accessoryProducts.filter(product => !assignedAccessoryIds.has(product.id));
  if (otherAccessories.length > 0) {
    accessorySubgroups.push({
      id: 'mayorista_accesorios',
      name: 'Otros Accesorios',
      description: 'Accesorios publicados en la lista mayorista',
      imageUrl: otherAccessories.find(product => product.image_url)?.image_url,
      isActive: true,
      itemsViewMode: 'grid',
      showItemImages: true,
      items: otherAccessories.map(product => ({
        id: `item_${product.id}`,
        label: product.name,
        description: product.name,
        imageUrl: product.image_url,
        isActive: true,
        productId: product.id
      }))
    });
  }

  const families: VisualFamily[] = [];
  const generatedKits = defaultConfig.families
    .find(family => family.id === 'biodigestores')?.subgroups
    .find(subgroup => subgroup.id === 'kits_instalacion');
  const configuredKits = retailConfig?.families.flatMap(family => family.subgroups)
    .find(subgroup => subgroup.id === 'kits_instalacion');
  const installationKits = generatedKits && {
    ...generatedKits,
    items: generatedKits.items.map(item => {
      const configured = configuredKits?.items.find(candidate =>
        (candidate.productId || candidate.comboItems?.[0]?.productId) === item.productId);
      if (!configured?.isCombo || !configured.comboItems?.length) return item;
      return {
        ...item,
        description: configured.description,
        comboItems: configured.comboItems.map((component, index) => ({
          ...component,
          customPrice: index === 0 ? item.price : 0,
          basePrice: index === 0 ? item.price : 0,
          discountType: undefined,
          discountValue: undefined
        }))
      };
    })
  };
  const installationKitIds = new Set(installationKits?.items.map(item => item.productId));
  if (installationKits?.items.length) {
    families.push({
      id: 'kits_instalacion_mayorista',
      name: 'Kits de Instalación Completa',
      description: installationKits.description,
      imageUrl: installationKits.imageUrl,
      isActive: true,
      subgroups: [installationKits]
    });
  }
  if (tankFamily) {
    const subgroups = tankFamily.subgroups
      .map(subgroup => ({
        ...subgroup,
        items: subgroup.items.filter(item => {
          const product = allowedProducts.find(candidate => candidate.id === item.productId);
          return product && getWholesaleCatalogKind(product) === 'tank';
        })
      }))
      .filter(subgroup => subgroup.items.length > 0);

    if (subgroups.length > 0) families.push({ ...tankFamily, subgroups });
  }

  const sanitationProducts = allowedProducts.filter(product =>
    !installationKitIds.has(product.id) && getWholesaleCatalogKind(product) === 'sanitation');
  const sanitationGroups = [
    { id: 'biodigestores', name: 'Biodigestores', matches: (text: string) => text.includes('biodigest') || text.includes('autolimp') },
    { id: 'septicas', name: 'Cámaras Sépticas', matches: (text: string) => text.includes('septica') },
    { id: 'desengrasadoras', name: 'Desengrasadoras', matches: (text: string) => text.includes('desengras') },
    { id: 'lodos', name: 'Lodos', matches: (text: string) => text.includes('registro lodos') || text.includes('registro de lodos') },
    { id: 'inspeccion', name: 'Inspección', matches: (text: string) => text.includes('inspeccion') }
  ];
  for (const group of sanitationGroups) {
    const matches = sanitationProducts.filter(product => group.matches(normalizeCatalogText(product)));
    if (matches.length === 0) continue;
    families.push({
      id: `mayorista_${group.id}`,
      name: group.name,
      description: 'Productos de la Lista Mayorista',
      imageUrl: matches.find(product => product.image_url)?.image_url,
      isActive: true,
      subgroups: [{
        id: `mayorista_${group.id}_productos`,
        name: group.name,
        isActive: true,
        itemsViewMode: 'list',
        items: matches.map(product => ({
          id: `item_${product.id}`,
          label: product.name,
          description: product.name,
          imageUrl: product.image_url,
          isActive: true,
          productId: product.id
        }))
      }]
    });
  }

  if (accessorySubgroups.length > 0) {
    families.push({
      id: 'accesorios_mayorista',
      name: 'Accesorios para Tanques',
      description: 'Bases, flotantes y automáticos de la lista mayorista',
      imageUrl: accessoryProducts.find(product => product.image_url)?.image_url,
      isActive: true,
      subgroups: accessorySubgroups
    });
  }

  const assignedProductIds = new Set(
    families.flatMap(family => family.subgroups.flatMap(subgroup => subgroup.items.map(item => item.productId)))
  );
  const otherProducts = allowedProducts.filter(product => !assignedProductIds.has(product.id));
  if (otherProducts.length > 0) {
    families.push({
      id: 'otros_mayorista',
      name: 'Otros Productos',
      description: 'Otros productos publicados en la lista mayorista',
      imageUrl: otherProducts.find(product => product.image_url)?.image_url,
      isActive: true,
      subgroups: [{
        id: 'otros_mayorista_productos',
        name: 'Otros Productos',
        isActive: true,
        itemsViewMode: 'list',
        items: otherProducts.map(product => ({
          id: `item_${product.id}`,
          label: product.name,
          description: product.name,
          imageUrl: product.image_url,
          isActive: true,
          productId: product.id
        }))
      }]
    });
  }

  return {
    ...defaultConfig,
    updatedAt: new Date().toISOString(),
    families
  };
}

function normalizeCatalogText(product: WholesaleCatalogProduct): string {
  return `${product.name || ''} ${product.sku || ''} ${product.category || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}
