"use client";

import React from "react";
import { Plus, Truck, Check } from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";
import { type CatalogItem, catalogItemToCartProduct } from "@/lib/curatedCatalog";
import { useCartStore } from "@/store/useCartStore";
import { trackEvent } from "@/lib/analytics";

interface CatalogCardProps {
  item: CatalogItem;
  onSelect: (item: CatalogItem) => void;
  compact?: boolean;
}

const BADGE_STYLES: Record<NonNullable<CatalogItem["badgeTone"]>, string> = {
  amber: "bg-amber-100 text-amber-900 border-amber-200",
  emerald: "bg-emerald-100 text-emerald-900 border-emerald-200",
  sky: "bg-sky-100 text-sky-900 border-sky-200",
  red: "bg-red-100 text-red-800 border-red-200",
  slate: "bg-slate-900 text-white border-slate-800",
};

export function CatalogCard({ item, onSelect, compact = false }: CatalogCardProps) {
  const addItem = useCartStore((state) => state.addItem);
  const setCartOpen = useCartStore((state) => state.setCartOpen);

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    const cartProd = catalogItemToCartProduct(item);
    addItem(cartProd);
    setCartOpen(true);
    trackEvent("AddToCart", {
      content_name: item.title,
      content_category: item.group,
      content_ids: [cartProd.id],
      value: item.price,
      currency: "ARS",
    });
  };

  return (
    <article
      onClick={() => onSelect(item)}
      className={cn(
        "group bg-white rounded-2xl border border-slate-200/90 hover:border-brand-400 hover:shadow-xl hover:shadow-slate-900/5 transition-all duration-200 cursor-pointer flex flex-col overflow-hidden h-full"
      )}
    >
      {/* Image area: Pure white studio frame, NEVER cropping lifestyle combos (5:4 contain) */}
      <div
        className={cn(
          "relative w-full studio-frame flex items-center justify-center overflow-hidden border-b border-slate-100",
          item.isLifestylePhoto ? "aspect-[5/4] p-0" : compact ? "aspect-[4/3] p-3" : "aspect-[4/3] p-4"
        )}
      >
        {/* Top badges */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-1.5 z-10 pointer-events-none">
          <div className="flex flex-wrap gap-1">
            {item.badge && (
              <span
                className={cn(
                  "text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border shadow-xs",
                  BADGE_STYLES[item.badgeTone || "amber"]
                )}
              >
                {item.badge}
              </span>
            )}
            {item.dimensions && !item.isLifestylePhoto && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900/85 text-white">
                {item.dimensions}
              </span>
            )}
          </div>
          {item.freeShipping && (
            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-600 text-white shadow-xs shrink-0">
              <Truck className="w-3 h-3" /> Gratis
            </span>
          )}
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.image}
          alt={item.title}
          loading="lazy"
          className={cn(
            "w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.03]",
            item.isLifestylePhoto ? "" : "max-h-[210px]"
          )}
        />
      </div>

      {/* Content */}
      <div className="p-4 flex flex-col flex-grow">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-brand-700 truncate">
            {item.brand || item.group}
          </span>
          {item.isCombo && (
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
              COMBO
            </span>
          )}
        </div>

        <h3 className="text-[15px] font-black text-slate-900 leading-snug line-clamp-2 group-hover:text-brand-700 transition-colors">
          {item.title}
        </h3>

        <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
          {item.subtitle}
        </p>

        {/* Color swatches preview */}
        {item.colors && item.colors.length > 0 && (
          <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
            {item.colors.map((c) => (
              <span
                key={c.name}
                title={c.name}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded-full"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-slate-300"
                  style={{ backgroundColor: c.hex }}
                />
                {c.name}
              </span>
            ))}
          </div>
        )}

        {/* Included summary for combos */}
        {item.includes && item.includes.length > 0 && !compact && (
          <ul className="mt-2.5 space-y-0.5">
            {item.includes.slice(0, 3).map((inc) => (
              <li key={inc} className="flex items-center gap-1.5 text-[11px] text-slate-600 truncate">
                <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                <span className="truncate">{inc}</span>
              </li>
            ))}
            {item.includes.length > 3 && (
              <li className="text-[11px] font-bold text-brand-600 pl-4">
                + {item.includes.length - 3} componente más
              </li>
            )}
          </ul>
        )}

        {/* Price + Quick Add */}
        <div className="mt-auto pt-3.5 flex items-end justify-between gap-2 border-t border-slate-100 mt-3">
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Contado / Transf.
            </span>
            <span
              className={cn(
                "text-2xl font-black tracking-tight tabular-nums leading-none",
                item.isCombo ? "text-emerald-700" : "text-slate-900"
              )}
            >
              {formatPrice(item.price)}
            </span>
            {item.unitNote && (
              <span className="block text-[11px] font-bold text-slate-500 mt-0.5">
                {item.unitNote}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleQuickAdd}
            title="Sumar al pedido"
            aria-label={`Sumar ${item.title} al pedido`}
            className="h-10 px-3 rounded-xl bg-brand-50 text-brand-700 hover:bg-[#0D1F33] hover:text-white font-extrabold text-xs inline-flex items-center gap-1 transition-colors shrink-0 border border-brand-200/70"
          >
            <Plus className="w-4 h-4" />
            Sumar
          </button>
        </div>
      </div>
    </article>
  );
}
