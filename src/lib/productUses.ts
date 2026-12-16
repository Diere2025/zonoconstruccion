export const INSUMO_USES = {
  fabricacion: 'Fabricación',
  ensamblado: 'Ensamblado',
  ensamblado_venta: 'Ensamblado y venta',
  fabricacion_venta: 'Fabricación y venta',
  fabricacion_ensamblado: 'Fabricación y ensamblado',
  fabricacion_ensamblado_venta: 'Fabricación, ensamblado y venta',
} as const;
export type InsumoUse = keyof typeof INSUMO_USES;
export const productUseLabel = (use?: string | null) =>
  use && use in INSUMO_USES ? INSUMO_USES[use as InsumoUse] : 'Sin especificar';
