"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ShoppingCart, Menu, X, FileDown, MessageCircle, Wrench } from "lucide-react";
import { useCartStore } from "@/store/useCartStore";
import { ThemeToggle } from "./ThemeToggle";
import { CATALOG_PDF_URL, WHATSAPP_DISPLAY, buildWhatsAppUrl } from "@/lib/curatedCatalog";

export function Navbar() {
  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const totalItems = useCartStore((state) => state.totalItems());
  const setCartOpen = useCartStore((state) => state.setCartOpen);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const waHref = buildWhatsAppUrl(
    "¡Hola Zono! Te contacto desde zono.com.ar y quisiera recibir asesoramiento."
  );

  return (
    <header id="site-navbar" className="fixed w-full top-0 z-50 glass">
      <div className="h-[3px] w-full zono-accent-bar" />
      <div className="container mx-auto px-3 sm:px-6 h-[72px] flex justify-between items-center gap-3">
        {/* Logo oficial Zono */}
        <Link
          href="/"
          onClick={() => {
            if (typeof window !== "undefined" && window.location.pathname === "/") {
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
          }}
          className="flex items-center gap-2.5 shrink-0 group"
          aria-label="Zono Construcción y Hogar - Inicio"
        >
          <div className="studio-frame rounded-xl px-2 py-1 border border-slate-200/80 shadow-xs transition-transform group-hover:scale-[1.02]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/zono-logo.png"
              alt="Zono"
              className="h-9 sm:h-10 w-auto object-contain block"
            />
          </div>
          <div className="leading-none">
            <span className="block text-lg sm:text-xl font-black tracking-tight text-slate-900">
              ZONO
            </span>
            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-brand-600 mt-0.5">
              Construcción y Hogar
            </span>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-bold text-slate-700">
          <Link href="/#combos" className="hover:text-brand-600 transition-colors">
            Combos
          </Link>
          <Link href="/#catalogo" className="hover:text-brand-600 transition-colors">
            Catálogo
          </Link>
          <Link
            href="/presupuesto"
            className="inline-flex items-center gap-1.5 hover:text-brand-600 transition-colors"
          >
            <Wrench className="w-4 h-4 text-brand-600" />
            Termofusión
          </Link>
          <Link href="/#ubicacion" className="hover:text-brand-600 transition-colors">
            Ubicación
          </Link>
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <a
            href={CATALOG_PDF_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 text-xs font-extrabold transition-colors"
          >
            <FileDown className="w-4 h-4" />
            Catálogo PDF
          </a>

          <ThemeToggle />

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label="Abrir carrito de pedido"
            className="relative inline-flex items-center justify-center gap-1.5 h-11 px-3 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 transition-colors font-bold text-sm"
          >
            <ShoppingCart className="w-5 h-5" />
            <span className="hidden sm:inline">Pedido</span>
            {mounted && totalItems > 0 && (
              <span className="absolute -top-1.5 -right-1.5 bg-[#C8102E] text-white text-[11px] font-black min-w-[20px] h-5 px-1 rounded-full flex items-center justify-center shadow-sm">
                {totalItems}
              </span>
            )}
          </button>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden xl:inline-flex items-center gap-2 h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-sm transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            {WHATSAPP_DISPLAY}
          </a>

          {/* Mobile Toggle */}
          <button
            type="button"
            aria-label="Menú"
            className="lg:hidden inline-flex items-center justify-center h-11 w-11 rounded-xl border border-slate-200 bg-white text-slate-700 hover:text-brand-600"
            onClick={() => setIsOpen(!isOpen)}
          >
            {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {isOpen && (
        <div className="lg:hidden bg-white border-t border-slate-200 shadow-2xl">
          <div className="flex flex-col px-5 py-6 space-y-4 font-bold text-base">
            <Link href="/#combos" onClick={() => setIsOpen(false)} className="text-slate-800 hover:text-brand-600 py-1">
              Combos Destacados
            </Link>
            <Link href="/#catalogo" onClick={() => setIsOpen(false)} className="text-slate-800 hover:text-brand-600 py-1">
              Catálogo Completo
            </Link>
            <Link href="/presupuesto" onClick={() => setIsOpen(false)} className="text-slate-800 hover:text-brand-600 py-1 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-brand-600" />
              Cotizador Termofusión
            </Link>
            <Link href="/#ubicacion" onClick={() => setIsOpen(false)} className="text-slate-800 hover:text-brand-600 py-1">
              Ubicación y Contacto
            </Link>
            <div className="pt-2 flex flex-col gap-2.5 border-t border-slate-100">
              <a
                href={CATALOG_PDF_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setIsOpen(false)}
                className="inline-flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-brand-50 text-brand-700 border border-brand-200 font-extrabold text-sm"
              >
                <FileDown className="w-4 h-4" />
                Descargar Catálogo PDF
              </a>
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setIsOpen(false)}
                className="inline-flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm"
              >
                <MessageCircle className="w-5 h-5" />
                WhatsApp {WHATSAPP_DISPLAY}
              </a>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
