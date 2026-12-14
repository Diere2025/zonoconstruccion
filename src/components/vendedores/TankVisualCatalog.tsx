"use client";

import React, { useMemo } from "react";
import {
  ChevronRight,
  Grid,
  Layers,
  List,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Package
} from "lucide-react";
import { Product } from "@/types";
import {
  VisualItemOption,
  VisualSubGroup,
  extractLitros,
  isTankCombosSubgroup
} from "@/lib/visualSelectorConfig";

interface TankLineTheme {
  swatch: string;
  cardTint: string;
  bannerBg: string;
  pillActive: string;
  countBadge: string;
  subtitleFallback: string;
}

export function getTankLineTheme(subgroup: Pick<VisualSubGroup, "id" | "name">): TankLineTheme {
  const key = `${subgroup.id} ${subgroup.name}`.toLowerCase();
  if (key.includes("beige")) {
    return {
      swatch: "bg-[#E5D3B3] border-[#C4AA7B]",
      cardTint: "bg-[#FAF6EE] border-amber-100",
      bannerBg: "bg-gradient-to-r from-[#FAF4E8] via-[#FCF9F3] to-white border-amber-200/80",
      pillActive: "bg-amber-700 text-white border-amber-700 shadow-2xs",
      countBadge: "bg-amber-100/90 text-amber-900 border-amber-200",
      subtitleFallback: "3 capas · Color arena"
    };
  }
  if (key.includes("cuatr") || key.includes("4 capas") || key.includes("blanco")) {
    return {
      swatch: "bg-white border-sky-300",
      cardTint: "bg-sky-50/40 border-sky-100",
      bannerBg: "bg-gradient-to-r from-sky-50/80 via-slate-50/60 to-white border-sky-200/80",
      pillActive: "bg-sky-700 text-white border-sky-700 shadow-2xs",
      countBadge: "bg-sky-100/90 text-sky-900 border-sky-200",
      subtitleFallback: "4 capas · Máxima durabilidad"
    };
  }
  if (key.includes("bic") || key.includes("negro")) {
    return {
      swatch: "bg-neutral-900 border-neutral-700",
      cardTint: "bg-zinc-100/60 border-zinc-200/70",
      bannerBg: "bg-gradient-to-r from-zinc-100/90 via-slate-50 to-white border-zinc-300/80",
      pillActive: "bg-neutral-900 text-white border-neutral-900 shadow-2xs",
      countBadge: "bg-zinc-200/90 text-neutral-900 border-zinc-300",
      subtitleFallback: "2 capas · Económico"
    };
  }
  if (key.includes("cisterna")) {
    return {
      swatch: "bg-emerald-700 border-emerald-800",
      cardTint: "bg-emerald-50/50 border-emerald-100",
      bannerBg: "bg-gradient-to-r from-emerald-50/85 via-teal-50/40 to-white border-emerald-200/80",
      pillActive: "bg-emerald-700 text-white border-emerald-700 shadow-2xs",
      countBadge: "bg-emerald-100/90 text-emerald-900 border-emerald-200",
      subtitleFallback: "Reforzadas para enterrar"
    };
  }
  return {
    swatch: "bg-slate-400 border-slate-500",
    cardTint: "bg-slate-50 border-slate-100",
    bannerBg: "bg-gradient-to-r from-slate-100/90 via-slate-50/70 to-white border-slate-200",
    pillActive: "bg-slate-800 text-white border-slate-800 shadow-2xs",
    countBadge: "bg-slate-200/80 text-slate-800 border-slate-300",
    subtitleFallback: "3 capas · Protección UV"
  };
}

function isSpecialFormat(item: VisualItemOption, prodMatch?: Product): "Slim" | "Chato" | null {
  const text = `${item.badge || ""} ${item.label} ${prodMatch?.name || ""}`.toLowerCase();
  if (text.includes("slim")) return "Slim";
  if (text.includes("chato")) return "Chato";
  return null;
}

function getCapacityHeadline(item: VisualItemOption, prodMatch?: Product): { main: string; format: "Slim" | "Chato" | null; extraTag: string | null } {
  const format = isSpecialFormat(item, prodMatch);
  const litros = extractLitros(item.label) || extractLitros(prodMatch?.name || "");
  const main = litros > 0 ? `${litros}L` : item.label;
  return { main, format, extraTag: null };
}

function getDistinctHint(item: VisualItemOption, prodMatch: Product | undefined, duplicateMainLabels: Set<string>): string | null {
  const { main, format } = getCapacityHeadline(item, prodMatch);
  const key = `${main}|${format || ""}`;
  if (!duplicateMainLabels.has(key)) return null;
  const name = (prodMatch?.name || item.description || "").toLowerCase();
  if (name.includes("beige")) return "Beige";
  if (name.includes("gris")) return "Gris";
  if (name.includes("blanco")) return "Blanco";
  if (name.includes("negro")) return "Negro";
  return prodMatch?.name || item.description || null;
}

interface TankFamilyOverviewProps {
  subgroups: VisualSubGroup[];
  products: Product[];
  isWholesaleContext?: boolean;
  compact?: boolean;
  formatMoney: (val?: number) => string;
  getItemPrice: (item: VisualItemOption, prodMatch?: Product) => number | undefined;
  onSelectSubgroup: (subgroupId: string) => void;
  onQuickAddCombo: (item: VisualItemOption) => void;
}

export function TankFamilyOverview({
  subgroups,
  products,
  isWholesaleContext = false,
  compact = false,
  formatMoney,
  getItemPrice,
  onSelectSubgroup,
  onQuickAddCombo
}: TankFamilyOverviewProps) {
  const productById = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);

  const tankLines = useMemo(
    () => subgroups.filter(sg => sg.isActive !== false && !isTankCombosSubgroup(sg)),
    [subgroups]
  );

  const combosSubgroup = useMemo(
    () => subgroups.find(sg => sg.isActive !== false && isTankCombosSubgroup(sg)),
    [subgroups]
  );

  const activeCombos = useMemo(() => {
    if (isWholesaleContext || !combosSubgroup) return [];
    return (combosSubgroup.items || []).filter(it => it.isActive !== false);
  }, [combosSubgroup, isWholesaleContext]);

  return (
    <div className={compact ? "space-y-4" : "space-y-5"}>
      {/* LÍNEAS DE TANQUES */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
              Líneas de Tanques
            </h4>
            <p className="text-[11px] text-slate-500 font-medium">
              Elegí el color o modelo para seleccionar la capacidad
            </p>
          </div>
          <span className="text-[10px] font-bold text-slate-400">
            {tankLines.length} líneas
          </span>
        </div>

        <div className={`grid grid-cols-2 sm:grid-cols-3 ${tankLines.length >= 5 ? "xl:grid-cols-5" : "xl:grid-cols-4"} gap-2.5`}>
          {tankLines.map(sub => {
            const theme = getTankLineTheme(sub);
            const activeItems = (sub.items || []).filter(i => i.isActive !== false);
            const availableCount = activeItems.filter(i => !i.productId || productById.has(i.productId)).length;
            const displayCount = availableCount > 0 ? availableCount : activeItems.length;

            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => onSelectSubgroup(sub.id)}
                className="min-w-0 p-2.5 rounded-2xl border border-slate-200 hover:border-brand-500 hover:shadow-md transition-all cursor-pointer bg-white flex flex-col items-center text-center gap-2 group hover:-translate-y-0.5"
              >
                <div className={`w-full ${compact ? "h-16" : "h-24"} rounded-xl ${theme.cardTint} border p-2 flex items-center justify-center overflow-hidden transition-colors`}>
                  {sub.imageUrl ? (
                    <img
                      src={sub.imageUrl}
                      alt={sub.name}
                      className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <Layers className="w-6 h-6 text-slate-300" />
                  )}
                </div>

                <div className="w-full min-w-0 space-y-0.5">
                  <div className="flex items-center justify-center gap-1.5">
                    <span className={`w-2.5 h-2.5 rounded-full border shrink-0 ${theme.swatch}`} aria-hidden="true" />
                    <h5 className="font-black text-xs text-slate-800 group-hover:text-brand-600 transition-colors truncate">
                      {sub.name}
                    </h5>
                  </div>
                  <p className="text-[10px] text-slate-500 font-medium line-clamp-1">
                    {sub.description || theme.subtitleFallback}
                  </p>
                  <div className="pt-1 flex items-center justify-center">
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-brand-600 group-hover:underline">
                      {displayCount} {displayCount === 1 ? "medida" : "medidas"}
                      <ChevronRight className="w-3 h-3" />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* COMBOS PROMOCIONALES DIRECTO EN TANQUES DE AGUA */}
      {activeCombos.length > 0 && (
        <section className="rounded-2xl border border-amber-200/80 bg-gradient-to-b from-amber-50/50 via-amber-50/20 to-white p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shadow-2xs shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                    {combosSubgroup?.name || "Combos de Tanques"}
                  </h4>
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200">
                    {activeCombos.length} {activeCombos.length === 1 ? "combo" : "combos"}
                  </span>
                </div>
                <p className="text-[10.5px] text-slate-500 font-medium">
                  Promos armadas con tanque, base, flotante o bombas · carga en 1 clic
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {activeCombos.map(item => {
              const price = getItemPrice(item);
              const componentsCount = item.comboItems?.length || 0;
              const isHighlighted = (item.badge || "").toLowerCase().includes("completo");

              return (
                <div
                  key={item.id}
                  onClick={() => onQuickAddCombo(item)}
                  className="min-w-0 p-2.5 rounded-xl border border-amber-200/70 hover:border-brand-500 bg-white hover:shadow-md transition-all cursor-pointer group flex items-stretch gap-3"
                >
                  <div className={`${compact ? "w-16 h-16" : "w-20 h-20"} rounded-xl bg-slate-50 border border-slate-100 p-1 flex items-center justify-center overflow-hidden shrink-0 self-center`}>
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.label}
                        className="max-h-full max-w-full object-contain rounded-lg group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <Package className="w-6 h-6 text-amber-400" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider ${
                            isHighlighted
                              ? "bg-emerald-600 text-white"
                              : "bg-amber-500 text-white"
                          }`}
                        >
                          {item.badge || "Combo"}
                        </span>
                        {componentsCount > 0 && (
                          <span className="text-[9.5px] font-bold text-slate-400">
                            {componentsCount} componentes
                          </span>
                        )}
                      </div>
                      <h5 className="font-black text-xs text-slate-900 group-hover:text-brand-600 transition-colors leading-snug line-clamp-1">
                        {item.label}
                      </h5>
                      {item.description && (
                        <p className="text-[10px] text-slate-500 font-medium line-clamp-2 leading-snug mt-0.5" title={item.description}>
                          {item.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <span className="font-black text-sm text-brand-600 tracking-tight">
                        {price !== undefined ? formatMoney(price) : "Consultar"}
                      </span>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onQuickAddCombo(item);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-600 group-hover:bg-brand-700 active:scale-95 text-white text-[10px] font-black shadow-2xs transition-all cursor-pointer shrink-0"
                      >
                        <Plus className="w-3 h-3 stroke-[3]" />
                        <span>Agregar</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

interface TankLineCapacityViewProps {
  currentSubgroup: VisualSubGroup;
  siblingSubgroups: VisualSubGroup[];
  items: VisualItemOption[];
  products: Product[];
  viewMode: "grid" | "list";
  isWholesaleContext?: boolean;
  compact?: boolean;
  formatMoney: (val?: number) => string;
  getItemPrice: (item: VisualItemOption, prodMatch?: Product) => number | undefined;
  onToggleViewMode: (mode: "grid" | "list") => void;
  onSwitchSubgroup: (subgroupId: string) => void;
  onSelectItem: (item: VisualItemOption) => void;
  onQuickAdd: (item: VisualItemOption) => void;
  onQuickVariantAdd?: (event: React.MouseEvent | undefined, item: VisualItemOption, variant: "standard" | "ciego") => void;
}

export function TankLineCapacityView({
  currentSubgroup,
  siblingSubgroups,
  items,
  products,
  viewMode,
  isWholesaleContext = false,
  compact = false,
  formatMoney,
  getItemPrice,
  onToggleViewMode,
  onSwitchSubgroup,
  onSelectItem,
  onQuickAdd,
  onQuickVariantAdd
}: TankLineCapacityViewProps) {
  const theme = getTankLineTheme(currentSubgroup);
  const productById = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);

  const tankLineSiblings = useMemo(
    () => siblingSubgroups.filter(sg => sg.isActive !== false && !isTankCombosSubgroup(sg)),
    [siblingSubgroups]
  );

  // Show only active catalog products when products are loaded (avoids dead "Consultar" cards like deactivated 1200L)
  const visibleItems = useMemo(() => {
    const available = items.filter(item => !item.productId || productById.has(item.productId));
    return available.length > 0 ? available : items;
  }, [items, productById]);

  const duplicateMainLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of visibleItems) {
      const prodMatch = item.productId ? productById.get(item.productId) : undefined;
      const { main, format } = getCapacityHeadline(item, prodMatch);
      const key = `${main}|${format || ""}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const dups = new Set<string>();
    for (const [key, count] of counts.entries()) {
      if (count > 1) dups.add(key);
    }
    return dups;
  }, [visibleItems, productById]);

  const { standardItems, specialItems } = useMemo(() => {
    const standard: VisualItemOption[] = [];
    const special: VisualItemOption[] = [];
    for (const item of visibleItems) {
      const prodMatch = item.productId ? productById.get(item.productId) : undefined;
      if (isSpecialFormat(item, prodMatch)) special.push(item);
      else standard.push(item);
    }
    return { standardItems: standard, specialItems: special };
  }, [visibleItems, productById]);

  const canConfigure = (item: VisualItemOption) => {
    const hasCiego = Boolean(item.allowCiego && item.ciegoProductId && productById.has(item.ciegoProductId));
    return Boolean(hasCiego || item.recommendedBaseCm);
  };

  const handleCardClick = (event: React.MouseEvent, item: VisualItemOption) => {
    if (isWholesaleContext && item.allowCiego && onQuickVariantAdd) {
      onQuickVariantAdd(event, item, "standard");
      return;
    }
    if (canConfigure(item)) {
      onSelectItem(item);
    } else {
      onQuickAdd(item);
    }
  };

  const renderCapacityCard = (item: VisualItemOption) => {
    const prodMatch = item.productId ? productById.get(item.productId) : undefined;
    const isAvailable = Boolean(prodMatch) || Boolean(item.isCombo && item.comboItems?.length);
    const price = getItemPrice(item, prodMatch);
    const { main, format } = getCapacityHeadline(item, prodMatch);
    const distinctHint = getDistinctHint(item, prodMatch, duplicateMainLabels);
    const configurable = canConfigure(item);

    return (
      <div
        key={item.id}
        onClick={e => isAvailable && handleCardClick(e, item)}
        className={`min-w-0 rounded-xl border p-3 transition-all flex flex-col justify-between gap-2.5 group ${
          isAvailable
            ? "border-slate-200 bg-white hover:border-brand-500 hover:shadow-md cursor-pointer hover:-translate-y-0.5"
            : "border-slate-100 bg-slate-50/70 opacity-60"
        }`}
      >
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-1.5">
            <span className={`${compact ? "text-xl" : "text-2xl"} font-black tracking-tight leading-none text-slate-900 group-hover:text-brand-600 transition-colors`}>
              {main}
            </span>
            <div className="flex items-center gap-1 flex-wrap justify-end">
              {format && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[8.5px] font-black uppercase tracking-wider ${
                    format === "Slim"
                      ? "bg-sky-100 text-sky-800 border border-sky-200"
                      : "bg-amber-100 text-amber-800 border border-amber-200"
                  }`}
                >
                  {format}
                </span>
              )}
              {distinctHint && (
                <span className="px-1.5 py-0.5 rounded-md text-[8.5px] font-black uppercase tracking-wider bg-amber-50 text-amber-900 border border-amber-200">
                  {distinctHint}
                </span>
              )}
            </div>
          </div>

          <div className="pt-0.5">
            {price !== undefined ? (
              <p className="font-black text-sm text-brand-600 tracking-tight leading-tight">
                {formatMoney(price)}
              </p>
            ) : (
              <p className="text-[10.5px] font-bold text-slate-400">Consultar</p>
            )}
          </div>

          <p className="text-[10px] text-slate-400 font-medium truncate" title={prodMatch?.name || item.description}>
            {item.recommendedBaseCm ? `Base rec. ${item.recommendedBaseCm} cm` : prodMatch?.name || item.description}
          </p>
        </div>

        {/* Actions */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
          {isWholesaleContext && item.allowCiego && onQuickVariantAdd ? (
            <div className="flex items-center gap-1 w-full">
              <button
                type="button"
                onClick={event => onQuickVariantAdd(event, item, "standard")}
                className="flex-1 rounded-lg bg-brand-600 px-2 py-1.5 text-[9.5px] font-black text-white hover:bg-brand-700 cursor-pointer"
              >
                + Estándar
              </button>
              <button
                type="button"
                onClick={event => onQuickVariantAdd(event, item, "ciego")}
                className="flex-1 rounded-lg bg-amber-500 px-2 py-1.5 text-[9.5px] font-black text-white hover:bg-amber-600 cursor-pointer"
              >
                + Ciego
              </button>
            </div>
          ) : configurable ? (
            <>
              <button
                type="button"
                disabled={!isAvailable}
                onClick={e => {
                  e.stopPropagation();
                  onQuickAdd(item);
                }}
                title={`Agregar solo ${prodMatch?.name || item.label}`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-600 hover:border-emerald-600 hover:text-white text-slate-700 text-[10px] font-black transition-all cursor-pointer shrink-0"
              >
                <Plus className="w-3 h-3 stroke-[2.75]" />
                <span>Solo</span>
              </button>
              <button
                type="button"
                disabled={!isAvailable}
                onClick={e => {
                  e.stopPropagation();
                  onSelectItem(item);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-brand-600 group-hover:bg-brand-700 text-white text-[10px] font-black shadow-2xs transition-all cursor-pointer"
              >
                <SlidersHorizontal className="w-2.5 h-2.5" />
                <span>Base / opc.</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!isAvailable}
              onClick={e => {
                e.stopPropagation();
                onQuickAdd(item);
              }}
              className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-600 group-hover:bg-brand-700 text-white text-[10px] font-black shadow-2xs transition-all cursor-pointer"
            >
              <Plus className="w-3 h-3 stroke-[3]" />
              <span>Agregar</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderCapacityRow = (item: VisualItemOption) => {
    const prodMatch = item.productId ? productById.get(item.productId) : undefined;
    const isAvailable = Boolean(prodMatch) || Boolean(item.isCombo && item.comboItems?.length);
    const price = getItemPrice(item, prodMatch);
    const { main, format } = getCapacityHeadline(item, prodMatch);
    const distinctHint = getDistinctHint(item, prodMatch, duplicateMainLabels);
    const configurable = canConfigure(item);

    return (
      <div
        key={item.id}
        onClick={e => isAvailable && handleCardClick(e, item)}
        className={`px-3 py-2.5 flex items-center justify-between gap-3 transition-all ${
          isAvailable ? "hover:bg-brand-50/40 cursor-pointer group" : "bg-slate-50/60 opacity-60"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="min-w-[3.75rem] text-center px-2 py-1 rounded-lg bg-slate-100 group-hover:bg-brand-100 group-hover:text-brand-800 text-slate-900 font-black text-xs shrink-0 transition-colors">
            {main}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-xs text-slate-800 group-hover:text-brand-600 truncate transition-colors">
                {prodMatch?.name || item.description || item.label}
              </span>
              {format && (
                <span
                  className={`px-1.5 py-0.2 rounded text-[8px] font-black uppercase ${
                    format === "Slim" ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {format}
                </span>
              )}
              {distinctHint && (
                <span className="px-1.5 py-0.2 rounded text-[8px] font-black uppercase bg-amber-100 text-amber-900">
                  {distinctHint}
                </span>
              )}
            </div>
            {item.recommendedBaseCm && (
              <p className="text-[10px] text-slate-400 font-medium">
                Base recomendada {item.recommendedBaseCm} cm
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-black text-xs sm:text-sm text-slate-900 group-hover:text-brand-600 transition-colors">
            {price !== undefined ? formatMoney(price) : "Consultar"}
          </span>

          {isWholesaleContext && item.allowCiego && onQuickVariantAdd ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={event => onQuickVariantAdd(event, item, "standard")}
                className="rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-[10px] font-black text-brand-700 hover:bg-brand-600 hover:text-white cursor-pointer"
              >
                + Estándar
              </button>
              <button
                type="button"
                onClick={event => onQuickVariantAdd(event, item, "ciego")}
                className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-black text-amber-700 hover:bg-amber-500 hover:text-white cursor-pointer"
              >
                + Ciego
              </button>
              {item.recommendedBaseCm && (
                <button
                  type="button"
                  onClick={event => {
                    event.stopPropagation();
                    onSelectItem(item);
                  }}
                  className="h-7 w-7 rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-brand-300 hover:text-brand-600 cursor-pointer"
                  title="Ver bases y accesorios"
                >
                  <ChevronRight className="mx-auto h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : configurable ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onQuickAdd(item);
                }}
                title="Agregar solo tanque"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-600 hover:border-emerald-600 hover:text-white text-slate-700 text-[10px] font-black transition-all cursor-pointer"
              >
                <Plus className="w-3 h-3 stroke-[2.75]" />
                <span>Solo</span>
              </button>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onSelectItem(item);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[10px] font-black transition-all cursor-pointer"
              >
                <span>Base / opc.</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onQuickAdd(item);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[10px] font-black transition-all cursor-pointer"
            >
              <Plus className="w-3 h-3 stroke-[3]" />
              <span>Agregar</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderGroup = (title: string, groupItems: VisualItemOption[]) => {
    if (groupItems.length === 0) return null;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h5 className="text-[10px] font-black uppercase tracking-wider text-slate-500">
            {title}
          </h5>
          <span className="text-[10px] font-bold text-slate-400">
            {groupItems.length} {groupItems.length === 1 ? "opción" : "opciones"}
          </span>
        </div>

        {viewMode === "list" ? (
          <div className="divide-y divide-slate-100 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            {groupItems.map(renderCapacityRow)}
          </div>
        ) : (
          <div className={`grid grid-cols-2 ${compact ? "sm:grid-cols-3" : "sm:grid-cols-3 xl:grid-cols-4"} gap-2.5`}>
            {groupItems.map(renderCapacityCard)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* SINGLE LINE HERO HEADER — ONE PHOTO FOR THE WHOLE LINE + QUICK LINE SWITCHER */}
      <div className={`rounded-2xl border p-3 ${theme.bannerBg} space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`${compact ? "w-14 h-14" : "w-16 h-16 sm:w-20 sm:h-20"} rounded-xl bg-white border border-slate-200/80 p-1.5 flex items-center justify-center shrink-0 shadow-2xs`}>
              {currentSubgroup.imageUrl ? (
                <img
                  src={currentSubgroup.imageUrl}
                  alt={currentSubgroup.name}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <Layers className="w-7 h-7 text-slate-300" />
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`w-3 h-3 rounded-full border shrink-0 ${theme.swatch}`} aria-hidden="true" />
                <h4 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                  {currentSubgroup.name}
                </h4>
                <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black border ${theme.countBadge}`}>
                  {visibleItems.length} {visibleItems.length === 1 ? "medida" : "medidas"}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 font-medium mt-0.5 line-clamp-1">
                {currentSubgroup.description || theme.subtitleFallback}
              </p>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                {isWholesaleContext ? (
                  <>Tocá <strong className="text-slate-600">+ Estándar</strong> o <strong className="text-slate-600">+ Ciego</strong> para sumar directo</>
                ) : visibleItems.some(canConfigure) ? (
                  <>Tocá <strong className="text-slate-600">+ Solo</strong> para sumar directo o <strong className="text-slate-600">Base / opc.</strong> para agregar base y flotante</>
                ) : (
                  <>Elegí la capacidad para agregar directo en 1 clic</>
                )}
              </p>
            </div>
          </div>

          {/* View mode toggle */}
          <div className="flex items-center gap-1 bg-white/90 p-0.5 rounded-lg border border-slate-200 shrink-0 self-start">
            <button
              type="button"
              onClick={() => onToggleViewMode("list")}
              className={`px-2 py-1 rounded text-[10.5px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                viewMode === "list"
                  ? "bg-brand-600 text-white shadow-2xs font-black"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <List className="w-3 h-3" />
              <span>Listado</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleViewMode("grid")}
              className={`px-2 py-1 rounded text-[10.5px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                viewMode === "grid"
                  ? "bg-brand-600 text-white shadow-2xs font-black"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Grid className="w-3 h-3" />
              <span>Tarjetas</span>
            </button>
          </div>
        </div>

        {/* 1-CLICK LINE SWITCHER */}
        {tankLineSiblings.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-slate-200/60">
            <span className="text-[9.5px] font-black uppercase tracking-wider text-slate-400 shrink-0 mr-1">
              Cambiar línea:
            </span>
            {tankLineSiblings.map(line => {
              const lineTheme = getTankLineTheme(line);
              const isCurrent = line.id === currentSubgroup.id;
              return (
                <button
                  key={line.id}
                  type="button"
                  onClick={() => onSwitchSubgroup(line.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-black border transition-all cursor-pointer shrink-0 ${
                    isCurrent
                      ? lineTheme.pillActive
                      : "bg-white/90 text-slate-600 border-slate-200 hover:border-slate-400 hover:text-slate-900"
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full border shrink-0 ${lineTheme.swatch}`} aria-hidden="true" />
                  <span>{line.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* CAPACITIES */}
      {visibleItems.length === 0 ? (
        <div className="p-8 text-center text-slate-400 text-xs">
          No hay capacidades activas en esta línea actualmente.
        </div>
      ) : (
        <div className="space-y-4">
          {renderGroup(
            specialItems.length > 0 ? "Capacidades Estándar" : "Capacidades Disponibles",
            standardItems
          )}
          {renderGroup("Formatos Especiales · Slim y Chato", specialItems)}
        </div>
      )}
    </div>
  );
}
