"use client";

import React, { useEffect, useState } from "react";
import { useCartStore } from "@/store/useCartStore";
import { X, ShoppingBag, Plus, Minus, Trash2, Send } from "lucide-react";
import { formatPrice } from "@/lib/utils";
import { trackEvent } from "@/lib/analytics";
import { buildWhatsAppUrl } from "@/lib/curatedCatalog";
import { motion, AnimatePresence } from "framer-motion";

export function CartDrawer() {
  const { items, removeItem, updateQuantity, clearCart, totalPrice, isCartOpen, setCartOpen } =
    useCartStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const handleWhatsAppCheckout = () => {
    const lines = items
      .map((item) => `• ${item.quantity}x ${item.name} — ${formatPrice(item.price * item.quantity)}`)
      .join("\n");
    const message = `¡Hola Zono! Te envío mi consulta de pedido desde zono.com.ar:\n\n${lines}\n\n*Total estimado (Contado / Transf.): ${formatPrice(totalPrice())}*\n\nQuisiera confirmar stock, día de envío y formas de pago.`;

    trackEvent("InitiateCheckout", {
      content_ids: items.map((item) => item.id),
      contents: items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        item_price: item.price,
      })),
      value: totalPrice(),
      currency: "ARS",
      num_items: items.reduce((acc, item) => acc + item.quantity, 0),
    });

    window.open(buildWhatsAppUrl(message), "_blank", "noopener,noreferrer");
  };

  return (
    <div id="site-cart">
      <AnimatePresence>
        {isCartOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCartOpen(false)}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-[100]"
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 260 }}
              className="fixed right-0 top-0 h-full w-full max-w-md bg-white shadow-2xl z-[101] flex flex-col"
            >
              <div className="flex items-center justify-between px-6 py-5 border-b border-slate-200">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-700 flex items-center justify-center">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-black text-slate-900 leading-none">Tu Pedido</h2>
                    <p className="text-xs text-slate-500 mt-0.5">Enviá la lista por WhatsApp</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  aria-label="Cerrar pedido"
                  className="p-2 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>

              <div className="flex-grow overflow-y-auto p-5 space-y-4">
                {items.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center space-y-3 py-10">
                    <div className="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400">
                      <ShoppingBag className="w-8 h-8" />
                    </div>
                    <h3 className="text-base font-black text-slate-900">Tu pedido está vacío</h3>
                    <p className="text-sm text-slate-500 max-w-[240px]">
                      Sumá productos o combos del catálogo para armar tu presupuesto y enviarlo directo a WhatsApp.
                    </p>
                    <button
                      type="button"
                      onClick={() => setCartOpen(false)}
                      className="mt-2 px-5 py-2.5 rounded-xl bg-[#0D1F33] text-white text-sm font-bold hover:bg-slate-800 transition-colors"
                    >
                      Explorar catálogo
                    </button>
                  </div>
                ) : (
                  items.map((item) => (
                    <div
                      key={item.id}
                      className="flex gap-3.5 p-3 rounded-2xl border border-slate-200 bg-white"
                    >
                      <div className="studio-frame relative w-20 h-20 rounded-xl overflow-hidden shrink-0 border border-slate-100 flex items-center justify-center p-1.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.image_url || "/zono-logo.png"}
                          alt={item.name}
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                      <div className="flex-grow min-w-0 flex flex-col">
                        <h4 className="font-bold text-sm text-slate-900 leading-snug line-clamp-2">
                          {item.name}
                        </h4>
                        <p className="text-base font-black text-emerald-700 tabular-nums mt-0.5">
                          {formatPrice(item.price * item.quantity)}
                        </p>

                        <div className="mt-auto pt-2 flex items-center justify-between">
                          <div className="inline-flex items-center border border-slate-200 rounded-lg h-8">
                            <button
                              type="button"
                              aria-label="Restar cantidad"
                              onClick={() =>
                                item.quantity > 1
                                  ? updateQuantity(item.id, item.quantity - 1)
                                  : removeItem(item.id)
                              }
                              className="px-2 text-slate-600 hover:text-brand-600"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-2 font-black text-xs text-slate-800 tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label="Sumar cantidad"
                              onClick={() => updateQuantity(item.id, item.quantity + 1)}
                              className="px-2 text-slate-600 hover:text-brand-600"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            aria-label="Eliminar producto"
                            onClick={() => removeItem(item.id)}
                            className="text-slate-400 hover:text-red-500 p-1.5 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {items.length > 0 && (
                <div className="p-5 border-t border-slate-200 bg-slate-50 space-y-3.5">
                  <div className="flex justify-between items-baseline">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                        Total Contado / Transf.
                      </span>
                      <button
                        type="button"
                        onClick={clearCart}
                        className="text-[11px] font-semibold text-slate-400 hover:text-red-500 underline"
                      >
                        Vaciar pedido
                      </button>
                    </div>
                    <span className="text-2xl font-black text-emerald-700 tabular-nums">
                      {formatPrice(totalPrice())}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleWhatsAppCheckout}
                    className="w-full py-4 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-base shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2.5 transition-colors"
                  >
                    <Send className="w-5 h-5" />
                    Enviar Pedido por WhatsApp
                  </button>
                  <p className="text-center text-[11px] text-slate-500 font-medium">
                    Pagás al recibir en efectivo o transferencia · También consultá cuotas con tarjeta
                  </p>
                </div>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
