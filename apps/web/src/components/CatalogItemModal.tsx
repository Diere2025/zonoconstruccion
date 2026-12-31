"use client";

import React, { useState, useEffect } from "react";
import { X, ShoppingCart, MessageCircle, Check, Truck, ShieldCheck, CreditCard } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { formatPrice, cn } from "@/lib/utils";
import {
  type CatalogItem,
  buildWhatsAppUrl,
  catalogItemToCartProduct,
} from "@/lib/curatedCatalog";
import { useCartStore } from "@/store/useCartStore";
import { trackEvent } from "@/lib/analytics";

interface CatalogItemModalProps {
  item: CatalogItem | null;
  onClose: () => void;
}

export function CatalogItemModal({ item, onClose }: CatalogItemModalProps) {
  const addItem = useCartStore((state) => state.addItem);
  const setCartOpen = useCartStore((state) => state.setCartOpen);

  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [selectedColor, setSelectedColor] = useState<string>("");

  useEffect(() => {
    if (item) {
      setActiveImgIdx(0);
      setSelectedColor(item.colors?.[0]?.name || "");
    }
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  if (!item) return null;

  const images = item.gallery && item.gallery.length > 0 ? item.gallery : [item.image];
  const finalTitle = selectedColor ? `${item.title} (${selectedColor})` : item.title;

  const handleAddToCart = () => {
    const cartProduct = catalogItemToCartProduct({
      ...item,
      id: selectedColor ? `${item.id}-${selectedColor.toLowerCase()}` : item.id,
      title: finalTitle,
    });
    addItem(cartProduct);
    trackEvent("AddToCart", {
      content_name: finalTitle,
      content_category: item.group,
      content_ids: [cartProduct.id],
      value: item.price,
      currency: "ARS",
    });
    onClose();
    setCartOpen(true);
  };

  const waMessage = [
    `¡Hola Zono! Vi en zono.com.ar y quiero consultar por:`,
    `*${finalTitle}*`,
    `Precio contado/transf.: ${formatPrice(item.price)}`,
    item.includes?.length ? `\nIncluye:\n${item.includes.map((x) => `• ${x}`).join("\n")}` : "",
    `\n¿Tienen disponibilidad para entrega en mi localidad?`,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={item.title}
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-slate-950/65 backdrop-blur-sm"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-4xl max-h-[92vh] bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col md:flex-row border border-slate-200"
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle"
            className="absolute top-4 right-4 z-20 w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Media column */}
          <div className="w-full md:w-[46%] studio-frame p-6 sm:p-8 flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-slate-100">
            <div
              className={cn(
                "w-full flex items-center justify-center overflow-hidden rounded-2xl studio-frame",
                item.isLifestylePhoto ? "aspect-[5/4]" : "aspect-square max-h-[320px]"
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={images[activeImgIdx] || item.image}
                alt={item.title}
                className="w-full h-full object-contain"
              />
            </div>

            {images.length > 1 && (
              <div className="flex gap-2.5 mt-4 flex-wrap justify-center">
                {images.map((src, idx) => (
                  <button
                    key={src + idx}
                    type="button"
                    onClick={() => setActiveImgIdx(idx)}
                    className={cn(
                      "studio-frame w-16 h-16 rounded-xl border-2 p-1 overflow-hidden transition-all",
                      activeImgIdx === idx
                        ? "border-brand-600 shadow-sm scale-105"
                        : "border-slate-200 opacity-70 hover:opacity-100"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="w-full h-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info column */}
          <div className="w-full md:w-[54%] p-6 sm:p-8 overflow-y-auto flex flex-col">
            <div className="flex flex-wrap items-center gap-2 mb-2 pr-8">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-brand-700 bg-brand-50 px-2.5 py-1 rounded-full">
                {item.group}
              </span>
              {item.badge && (
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full">
                  {item.badge}
                </span>
              )}
              {item.freeShipping && (
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
                  <Truck className="w-3.5 h-3.5" /> Envío gratis
                </span>
              )}
            </div>

            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight leading-tight">
              {item.title}
            </h2>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">{item.subtitle}</p>

            {/* Price Box */}
            <div className="mt-5 p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Precio final Contado / Transferencia
              </p>
              <div className="flex items-baseline gap-3 mt-1">
                <span className="text-3xl sm:text-4xl font-black text-emerald-700 tabular-nums tracking-tight">
                  {formatPrice(item.price)}
                </span>
                {item.unitNote && (
                  <span className="text-sm font-bold text-slate-600">({item.unitNote})</span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1.5 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                Pagás al recibir · También consultá planes en 1, 3 y 6 cuotas con tarjeta.
              </p>
            </div>

            {/* Color selector if applicable */}
            {item.colors && item.colors.length > 0 && (
              <div className="mt-5">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                  Elegí el color: <span className="text-slate-900">{selectedColor}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {item.colors.map((c) => {
                    const active = selectedColor === c.name;
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => setSelectedColor(c.name)}
                        className={cn(
                          "inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all",
                          active
                            ? "border-brand-600 bg-brand-50 text-brand-800 shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                        )}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                          style={{ backgroundColor: c.hex }}
                        />
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Combo contents */}
            {item.includes && item.includes.length > 0 && (
              <div className="mt-5">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                  Qué incluye este combo
                </p>
                <ul className="space-y-1.5">
                  {item.includes.map((inc) => (
                    <li key={inc} className="flex items-start gap-2 text-sm text-slate-700 font-medium">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{inc}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Specs */}
            {item.specs && item.specs.length > 0 && (
              <div className="mt-5">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                  Características destacadas
                </p>
                <ul className="space-y-1.5">
                  {item.specs.map((spec) => (
                    <li key={spec} className="flex items-start gap-2 text-sm text-slate-600">
                      <ShieldCheck className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                      <span>{spec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Actions */}
            <div className="mt-auto pt-6 flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleAddToCart}
                className="flex-1 h-13 px-5 rounded-2xl bg-[#0D1F33] hover:bg-slate-800 text-white font-black text-sm flex items-center justify-center gap-2 shadow-md transition-colors"
              >
                <ShoppingCart className="w-4 h-4" />
                Sumar al Pedido
              </button>
              <a
                href={buildWhatsAppUrl(waMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 h-13 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                Consultar por WhatsApp
              </a>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
