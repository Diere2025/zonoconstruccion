export type AdvertisingSourceChannel = 'minorista' | 'mayorista' | 'ambos';
export const EMPLOYEE_WITHDRAWAL_SOURCE = 'Retiro de empleado';

export interface AdvertisingSource {
  id: string;
  name: string;
  is_active: boolean;
  channel?: AdvertisingSourceChannel;
  sort_order?: number;
}

const legacyWholesaleNames = ['Cliente', 'Página web', 'Reenviado de Minorista', 'Recomendado', 'Otro'];
const META_PREFIX_REGEX = /^meta\s*[-–—:]\s*/i;

export const LEGACY_ADVERTISING_SOURCE_ALIASES: Record<string, string> = {
  'meta - termotanques cooper': 'Meta - Termotanques Will',
  'meta - sillones miami': 'Meta - Sillones Miami / Skarpo',
};

export function advertisingSourceChannel(source: AdvertisingSource): AdvertisingSourceChannel {
  return source.channel || (legacyWholesaleNames.includes(source.name) ? 'mayorista' : 'minorista');
}

export function sortAdvertisingSources<T extends AdvertisingSource>(sources: T[]): T[] {
  return [...sources].sort((a, b) =>
    (a.sort_order ?? Number.MAX_SAFE_INTEGER) - (b.sort_order ?? Number.MAX_SAFE_INTEGER)
    || a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id)
  );
}

export function advertisingSourcesForChannel(sources: AdvertisingSource[], channel: 'minorista' | 'mayorista'): AdvertisingSource[] {
  return sortAdvertisingSources(sources.filter(source => source.is_active !== false
    && (advertisingSourceChannel(source) === channel || advertisingSourceChannel(source) === 'ambos')));
}

export function isMetaAdvertisingSource(sourceOrName: Pick<AdvertisingSource, 'name'> | string): boolean {
  const name = typeof sourceOrName === 'string' ? sourceOrName : sourceOrName.name;
  return META_PREFIX_REGEX.test((name || '').trim());
}

export function formatAdvertisingSourceOptionLabel(name: string, options?: { stripMetaPrefix?: boolean }): string {
  const trimmed = (name || '').trim();
  if (!options?.stripMetaPrefix) return trimmed;
  const stripped = trimmed.replace(META_PREFIX_REGEX, '').trim();
  return stripped || trimmed;
}

export function partitionAdvertisingSources<T extends AdvertisingSource>(sources: T[]): {
  meta: T[];
  other: T[];
} {
  const meta: T[] = [];
  const other: T[] = [];
  for (const source of sources) {
    if (isMetaAdvertisingSource(source)) {
      meta.push(source);
    } else {
      other.push(source);
    }
  }
  return { meta, other };
}
