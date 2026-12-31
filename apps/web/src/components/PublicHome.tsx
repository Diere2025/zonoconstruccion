"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CreditCard,
  FileDown,
  MapPin,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Truck,
  Wrench,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn, formatPrice, normalizeText } from "@/lib/utils";
import type { Product } from "@/types";
import {
  CATALOG_PDF_URL,
  IMG,
  STORE_ADDRESS,
  WHATSAPP_DISPLAY,
  buildCuratedCatalog,
  buildWhatsAppUrl,
  catalogItemToCartProduct,
  type CatalogItem,
  type CategoryId,
} from "@/lib/curatedCatalog";
import { CatalogCard } from "./CatalogCard";
import { CatalogItemModal } from "./CatalogItemModal";
import { useCartStore } from "@/store/useCartStore";
import { trackEvent } from "@/lib/analytics";

const ACCENT_BORDER: Record<string, string> = {
  sky: "before:bg-[#29ABE2]",
  emerald: "before:bg-emerald-600",
  red: "before:bg-[#C8102E]",
  teal: "before:bg-teal-600",
  amber: "before:bg-amber-500",
  indigo: "before:bg-indigo-600",
};

const FAQ_ITEMS = [
  {
    q: "¿Cómo funciona el envío gratis?",
    a: "Realizamos entregas con logística propia en CABA, GBA y La Plata. Los tanques, biodigestores, termotanques, sillones Miami, packs de sillas Tolix, escaleras y baldes de 20L cuentan con envío gratis en zona de cobertura. Escribinos tu localidad por WhatsApp para confirmar día de entrega.",
  },
  {
    q: "¿Cómo se paga? ¿Puedo pagar al recibir?",
    a: "Sí. Los precios publicados son finales de contado (efectivo o transferencia al recibir en tu domicilio o al retirar por el local). También trabajamos tarjetas de crédito en 1, 3 y 6 cuotas — consultanos el plan vigente por WhatsApp.",
  },
  {
    q: "¿Los precios de la web están actualizados?",
    a: "Sí, se conectan en vivo con nuestro sistema interno para mostrar los precios vigentes al instante. También podés descargar el Catálogo en PDF desde esta misma página.",
  },
  {
    q: "¿Puedo retirar personalmente por el local?",
    a: `Sí, te esperamos en ${STORE_ADDRESS}. Escribinos antes por WhatsApp al ${WHATSAPP_DISPLAY} para dejarte separado tu pedido y agilizar la carga.`,
  },
  {
    q: "¿Qué necesito para mantener la garantía de los tanques AquaFort?",
    a: "El tanque debe apoyar sobre una base plana que cubra el 100% de su diámetro (como nuestras Bases de Hierro Malladas Homologadas). Todos los tanques Tricapa Beige y Cuatricapa cuentan con 15 años de garantía escrita.",
  },
];

const REVIEWS = [
  {
    name: "Juan C.",
    text: "Fui al local a comprar un tanque AquaFort. Me asesoraron excelente, precios directos de fábrica reales. Lo cargaron en mi camioneta en 5 minutos.",
  },
  {
    name: "Mariana L.",
    text: "Compramos el combo de biodigestor BioFort y pintura para la obra. Llegó todo en tiempo y forma, súper rápido y pagamos al recibir.",
  },
  {
    name: "Gastón R.",
    text: "Muy buena atención por WhatsApp. Tenía dudas sobre qué termotanque y bomba elegir y me respondieron al instante solucionándome todo.",
  },
];

export function PublicHome() {
  const [products, setProducts] = useState<Product[]>([]);
  const [visualTreeRaw, setVisualTreeRaw] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [activeCategory, setActiveCategory] = useState<CategoryId | "todos">("todos");
  const [onlyCombos, setOnlyCombos] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);
  const [tolixColor, setTolixColor] = useState<"negro" | "blanco" | "rojo">("negro");
  const didDeepLinkRef = useRef(false);

  const addItem = useCartStore((state) => state.addItem);
  const setCartOpen = useCartStore((state) => state.setCartOpen);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(false);
      try {
        const [p1, p2, settingsRes] = await Promise.all([
          supabase
            .from("products")
            .select("id,name,description,price,image_url,category,sku,brand,dimensions,is_featured,is_on_sale,is_active,is_discontinued,parent_id,variant_type")
            .eq("is_active", true)
            .order("id")
            .range(0, 999),
          supabase
            .from("products")
            .select("id,name,description,price,image_url,category,sku,brand,dimensions,is_featured,is_on_sale,is_active,is_discontinued,parent_id,variant_type")
            .eq("is_active", true)
            .order("id")
            .range(1000, 1999),
          supabase
            .from("site_settings")
            .select("id,value")
            .eq("id", "visual_selector_tree")
            .maybeSingle(),
        ]);
        if (p1.error) throw p1.error;
        if (p2.error) throw p2.error;
        if (!cancelled) {
          setProducts([...(p1.data || []), ...(p2.data || [])] as Product[]);
          setVisualTreeRaw(settingsRes.data?.value || null);
        }
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const catalog = useMemo(
    () => buildCuratedCatalog(products, visualTreeRaw),
    [products, visualTreeRaw]
  );

  useEffect(() => {
    if (didDeepLinkRef.current || loading || catalog.items.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const prodId = params.get("producto");
    if (!prodId) return;
    const match = catalog.items.find((item) => item.id === prodId);
    if (match) {
      didDeepLinkRef.current = true;
      setSelectedItem(match);
    }
  }, [loading, catalog.items]);

  const normalizedQuery = useMemo(() => normalizeText(searchQuery), [searchQuery]);

  const filteredItems = useMemo(() => {
    return catalog.items.filter((item) => {
      if (activeCategory !== "todos" && item.category !== activeCategory) return false;
      if (onlyCombos && !item.isCombo) return false;
      if (normalizedQuery && !item.keywords.includes(normalizedQuery)) return false;
      return true;
    });
  }, [catalog.items, activeCategory, onlyCombos, normalizedQuery]);

  // Group filtered items preserving curated display order
  const groupedItems = useMemo(() => {
    const groups = new Map<string, CatalogItem[]>();
    for (const item of filteredItems) {
      const key =
        activeCategory === "todos" && !normalizedQuery
          ? `${catalog.categories.find((c) => c.id === item.category)?.shortTitle || ""} · ${item.group}`
          : item.group;
      const list = groups.get(key) || [];
      list.push(item);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [filteredItems, activeCategory, normalizedQuery, catalog.categories]);

  const handleQuickAddItem = (item: CatalogItem) => {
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

  const jumpToCategory = (catId: CategoryId) => {
    setActiveCategory(catId);
    setOnlyCombos(false);
    setSearchQuery("");
    document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleHeroSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveCategory("todos");
    setOnlyCombos(false);
    document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth" });
  };

  const waGeneral = buildWhatsAppUrl(
    "¡Hola Zono! Vi el catálogo en zono.com.ar y quiero consultar por un producto."
  );

  return (
    <div className="flex flex-col bg-slate-50 text-slate-900">
      {/* ================================================================= */}
      {/* HERO SECTION                                                      */}
      {/* ================================================================= */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#0D1F33] via-[#132C4A] to-[#173C63] text-white">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{
            backgroundImage: "radial-gradient(#ffffff 1px, transparent 1px)",
            backgroundSize: "32px 32px",
          }}
        />
        <div className="absolute -top-32 -right-32 w-96 h-96 bg-[#29ABE2]/20 rounded-full blur-[110px] pointer-events-none" />
        <div className="absolute -bottom-32 -left-24 w-80 h-80 bg-[#C8102E]/15 rounded-full blur-[110px] pointer-events-none" />

        <div className="container mx-auto px-4 sm:px-6 py-12 lg:py-16 relative z-10">
          <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Left Copy + Search */}
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-sky-400/15 border border-sky-300/35 text-sky-200 text-xs font-extrabold uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5 text-sky-300" />
                Venta directa de fábrica · Precios en vivo
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-black leading-[1.04] tracking-tight">
                Todo para tu obra y hogar,{" "}
                <span className="text-[#38BDF8]">al precio directo.</span>
              </h1>

              <p className="text-base sm:text-lg text-slate-200 max-w-2xl leading-relaxed">
                Tanques AquaFort, Biodigestores BioFort con 15% OFF, Termotanques Will y Universal,
                Sillones Miami, Sillas Tolix, Escalera Multifunción, Bombas y Pinturas.
              </p>

              {/* Hero Search */}
              <form
                onSubmit={handleHeroSearchSubmit}
                className="flex items-center gap-2 bg-white rounded-2xl p-1.5 shadow-xl max-w-xl border border-white/20"
              >
                <Search className="w-5 h-5 text-slate-400 ml-3 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscá tanque 500L, biofort, miami, tolix, escalera, membrana..."
                  aria-label="Buscar productos en el catálogo"
                  className="w-full py-2.5 px-1 text-sm sm:text-base text-slate-900 placeholder:text-slate-400 bg-transparent outline-none font-medium"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Limpiar búsqueda"
                    className="p-2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  className="shrink-0 px-5 py-2.5 rounded-xl bg-[#0D1F33] hover:bg-slate-800 text-white font-black text-sm transition-colors"
                >
                  Buscar
                </button>
              </form>

              {/* Primary CTAs */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href="#catalogo"
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-[#29ABE2] hover:bg-sky-400 text-[#0D1F33] font-black text-sm sm:text-base shadow-lg shadow-sky-500/20 transition-colors"
                >
                  Ver Catálogo Completo
                  <ArrowRight className="w-4 h-4" />
                </a>
                <a
                  href={CATALOG_PDF_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/25 text-white font-bold text-sm sm:text-base transition-colors"
                >
                  <FileDown className="w-4 h-4 text-sky-300" />
                  Descargar PDF
                </a>
                <a
                  href={waGeneral}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-white font-black text-sm sm:text-base shadow-lg shadow-emerald-600/25 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </a>
              </div>
            </div>

            {/* Right Visual Grid (4 Flagships on pure white) */}
            <div className="lg:col-span-5">
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                {[
                  {
                    cat: "tanques" as CategoryId,
                    tag: "15 años garantía",
                    title: "Tanques AquaFort",
                    img: IMG.tqBeige,
                    priceText: catalog.categories.find((c) => c.id === "tanques")?.fromLabel,
                  },
                  {
                    cat: "biodigestores" as CategoryId,
                    tag: "15% OFF Combos",
                    title: "BioFort",
                    img: IMG.bioComboConv,
                    priceText: catalog.categories.find((c) => c.id === "biodigestores")?.fromLabel,
                  },
                  {
                    cat: "jardin" as CategoryId,
                    tag: "Envío gratis",
                    title: "Sillones Miami",
                    img: IMG.miamiCover,
                    priceText: catalog.categories.find((c) => c.id === "jardin")?.fromLabel,
                  },
                  {
                    cat: "hogar" as CategoryId,
                    tag: "Top Ventas",
                    title: "Escalera 16 esc.",
                    img: IMG.escaleraCover,
                    priceText: catalog.categories.find((c) => c.id === "hogar")?.fromLabel,
                  },
                ].map((tile) => (
                  <button
                    key={tile.title}
                    type="button"
                    onClick={() => jumpToCategory(tile.cat)}
                    className="group text-left bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/15 rounded-2xl p-3 transition-all hover:-translate-y-1"
                  >
                    <div className="studio-frame rounded-xl aspect-[4/3] w-full flex items-center justify-center p-2.5 overflow-hidden mb-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={tile.img}
                        alt={tile.title}
                        className="max-w-full max-h-full object-contain transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-sky-300">
                      {tile.tag}
                    </span>
                    <span className="block text-sm font-black text-white leading-tight mt-0.5">
                      {tile.title}
                    </span>
                    <span className="block text-xs font-extrabold text-emerald-300 mt-1 tabular-nums">
                      {loading ? "Cargando..." : tile.priceText}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4 Trust Pillars */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-10 pt-8 border-t border-white/15">
            {[
              { icon: Truck, title: "Envío GRATIS", desc: "Cobertura CABA, GBA y La Plata" },
              { icon: Check, title: "Pagás al recibir", desc: "Efectivo o transf. contra entrega" },
              { icon: CreditCard, title: "Cuotas con tarjeta", desc: "Consultá planes 1, 3 y 6 cuotas" },
              { icon: ShieldCheck, title: "Garantía oficial", desc: "Respaldo directo de fábrica" },
            ].map((b) => (
              <div
                key={b.title}
                className="flex items-start gap-3 rounded-2xl bg-white/[0.07] border border-white/10 p-3.5"
              >
                <div className="w-9 h-9 rounded-xl bg-sky-400/20 text-sky-300 flex items-center justify-center shrink-0">
                  <b.icon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-black text-white leading-tight">{b.title}</p>
                  <p className="text-xs text-slate-300 mt-0.5 leading-snug">{b.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* RUBROS INDEX CARDS (Matching PDF Cover)                           */}
      {/* ================================================================= */}
      <section className="container mx-auto px-4 sm:px-6 py-10 sm:py-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-widest text-brand-700">
              Nuestras Líneas
            </p>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Elegí el rubro que estás buscando
            </h2>
          </div>
          <Link
            href="/presupuesto"
            className="inline-flex items-center gap-1.5 text-sm font-extrabold text-brand-700 hover:text-brand-800"
          >
            <Wrench className="w-4 h-4" />
            ¿Buscás caños de Termofusión? Ir al Cotizador
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {catalog.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => jumpToCategory(cat.id)}
              className={cn(
                "group relative text-left bg-white rounded-2xl border border-slate-200 hover:border-brand-400 hover:shadow-lg transition-all p-4 pl-5 flex items-center gap-4 overflow-hidden",
                "before:content-[''] before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1.5",
                ACCENT_BORDER[cat.accent]
              )}
            >
              <div className="studio-frame w-20 h-20 xl:w-24 xl:h-24 rounded-xl shrink-0 flex items-center justify-center p-2 overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cat.image}
                  alt={cat.title}
                  className="max-w-full max-h-full object-contain transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] xl:text-lg font-black text-slate-900 leading-tight break-words group-hover:text-brand-700 transition-colors">
                  {cat.title}
                </h3>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                  {cat.subtitle}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-emerald-700 tabular-nums">
                    {loading ? "Cargando..." : cat.fromLabel}
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-brand-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Error / Loading states */}
      {error && (
        <div className="container mx-auto px-4 sm:px-6 pb-8">
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <h3 className="font-black text-red-900">No pudimos actualizar los precios en vivo</h3>
              <p className="text-sm text-red-700 mt-1">
                Reintentá en un segundo o consultanos directo por WhatsApp al {WHATSAPP_DISPLAY}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReloadTick((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-700 text-white font-bold text-sm hover:bg-red-800"
            >
              <RefreshCw className="w-4 h-4" /> Reintentar
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* COMBOS DESTACADOS & VISUAL EQUATIONS (#combos)                    */}
      {/* ================================================================= */}
      <section id="combos" className="scroll-mt-24 py-10 sm:py-14 bg-white border-y border-slate-200/80">
        <div className="container mx-auto px-4 sm:px-6 space-y-12">
          {/* A. Visual Tank Combos: Tanque + Base Mallada + Flotante = $ */}
          {catalog.tankVisualCombos.length > 0 && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
                <div>
                  <span className="inline-block text-[11px] font-black uppercase tracking-widest text-brand-700 bg-brand-50 px-3 py-1 rounded-full mb-2">
                    AquaFort Tricapa Beige · Listos para Instalar
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                    Combos Tanque + Base Mallada + Flotante
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => jumpToCategory("tanques")}
                  className="text-sm font-extrabold text-brand-700 hover:underline inline-flex items-center gap-1"
                >
                  Ver todos los tanques <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3.5">
                {catalog.tankVisualCombos.map((combo) => (
                  <div
                    key={combo.id}
                    onClick={() => setSelectedItem(combo.item)}
                    className="group cursor-pointer rounded-2xl border-2 border-sky-200/90 dark:border-sky-800/70 hover:border-brand-500 bg-gradient-to-r from-white via-white to-sky-50/80 dark:from-slate-900 dark:via-slate-900 dark:to-sky-950/70 p-4 sm:p-5 flex flex-col lg:flex-row items-center justify-between gap-4 sm:gap-6 shadow-xs hover:shadow-lg transition-all"
                  >
                    {/* Visual Equation: [Tanque] + [Base] + [Flotante] */}
                    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                      <div className="studio-frame w-20 sm:w-24 rounded-xl border border-slate-100 p-2 text-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={combo.tankImage} alt={`Tanque ${combo.liters}`} className="h-14 sm:h-16 mx-auto object-contain" />
                        <span className="block text-[10px] font-extrabold text-slate-600 mt-1">
                          {combo.liters} Beige
                        </span>
                      </div>
                      <span className="text-xl font-black text-brand-600">+</span>
                      <div className="studio-frame w-20 sm:w-24 rounded-xl border border-slate-100 p-2 text-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={IMG.baseMallada} alt={combo.baseLabel} className="h-14 sm:h-16 mx-auto object-contain" />
                        <span className="block text-[10px] font-extrabold text-slate-600 mt-1">
                          {combo.baseLabel}
                        </span>
                      </div>
                      <span className="text-xl font-black text-brand-600">+</span>
                      <div className="studio-frame w-20 sm:w-24 rounded-xl border border-slate-100 p-2 text-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={IMG.flotante} alt="Flotante 1/2" className="h-14 sm:h-16 mx-auto object-contain" />
                        <span className="block text-[10px] font-extrabold text-slate-600 mt-1">
                          Flotante 1/2&quot;
                        </span>
                      </div>
                    </div>

                    {/* Text */}
                    <div className="flex-1 text-center lg:text-left lg:border-l lg:border-sky-200/80 dark:lg:border-slate-700 lg:pl-6">
                      <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2">
                        <h3 className="text-lg sm:text-xl font-black text-slate-900 group-hover:text-brand-700 transition-colors">
                          Tanque {combo.liters} + Base + Flotante
                        </h3>
                        {combo.badge && (
                          <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900">
                            {combo.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-600 mt-1">{combo.subtitle}</p>
                      <p className="text-xs font-bold text-emerald-700 mt-1 inline-flex items-center gap-1">
                        <Truck className="w-3.5 h-3.5" /> Envío gratis · 15 años de garantía escrita
                      </p>
                    </div>

                    {/* Price + Actions */}
                    <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between w-full lg:w-auto gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                      <div className="text-left lg:text-right">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Contado / Transf.
                        </span>
                        <span className="text-3xl sm:text-4xl font-black text-emerald-700 tabular-nums tracking-tight leading-none">
                          {formatPrice(combo.price)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickAddItem(combo.item);
                        }}
                        className="px-5 py-2.5 rounded-xl bg-[#0D1F33] hover:bg-brand-700 text-white font-black text-sm inline-flex items-center gap-1.5 shadow-sm transition-colors shrink-0"
                      >
                        <Plus className="w-4 h-4" /> Sumar combo
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* B. BioFort Combos 15% OFF (500 / 600 / 750 / 1000 / Autolimpiable 700) */}
          {catalog.bioCombos.length > 0 && (
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50/40 p-5 sm:p-7">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
                <div>
                  <span className="inline-block text-[11px] font-black uppercase tracking-widest text-emerald-800 bg-emerald-100 px-3 py-1 rounded-full mb-2">
                    BioFort Directo de Fábrica · 15% OFF Contado
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                    Combos Completos de Biodigestor
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Incluyen Biodigestor + Cámara Séptica (o Registro de Lodos) + Cámara de Inspección WP + Biolam 500 g.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => jumpToCategory("biodigestores")}
                  className="text-sm font-extrabold text-emerald-800 hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  Ver equipos individuales <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3.5">
                {catalog.bioCombos.map((combo) => (
                  <div
                    key={combo.id}
                    onClick={() => setSelectedItem(combo)}
                    className="group cursor-pointer bg-white rounded-2xl border border-emerald-200 hover:border-emerald-500 hover:shadow-lg transition-all p-4 flex flex-col"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        {combo.badge || "15% OFF"}
                      </span>
                      <span className="text-[10px] font-extrabold text-emerald-700 inline-flex items-center gap-1">
                        <Truck className="w-3 h-3" /> Gratis
                      </span>
                    </div>
                    <div className="studio-frame rounded-xl aspect-[5/4] w-full flex items-center justify-center p-2 mb-3 border border-slate-100 overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={combo.image}
                        alt={combo.title}
                        loading="lazy"
                        className="max-w-full max-h-full object-contain transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <h3 className="text-base font-black text-slate-900 leading-snug group-hover:text-emerald-700 transition-colors">
                      {combo.title.replace(" (15% OFF)", "")}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      {combo.subtitle}
                    </p>
                    <div className="mt-auto pt-4 flex items-end justify-between gap-2 border-t border-slate-100 mt-3">
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-slate-400">
                          15% OFF
                        </span>
                        <span className="text-2xl font-black text-emerald-700 tabular-nums leading-none">
                          {formatPrice(combo.price)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickAddItem(combo);
                        }}
                        className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs inline-flex items-center gap-1 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" /> Sumar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* C. Flagship Escalera Multifunción 16 Escalones (4-Position Diagram) */}
          {catalog.escaleraHero && (
            <div className="rounded-3xl border-2 border-amber-400/90 overflow-hidden shadow-lg bg-white">
              <div className="bg-gradient-to-r from-[#0D1F33] to-[#1E3A5F] text-white p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div>
                  <span className="inline-block text-[11px] font-black uppercase tracking-wider px-3 py-1 rounded-full bg-amber-400 text-[#0D1F33] mb-2">
                    TOP VENTAS · GARDEN LIFE
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black leading-tight">
                    Escalera Multifunción Aluminio 16 Escalones
                  </h2>
                  <p className="text-sm text-slate-300 mt-1">
                    Modelo TE1700 (4×4) · Múltiples posiciones · Traba automática de seguridad · Envío gratis
                  </p>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
                  <div className="bg-amber-400 text-[#0D1F33] rounded-2xl px-5 py-3 text-center shadow-md">
                    <span className="block text-[10px] font-black uppercase tracking-wider">
                      Contado / Transf.
                    </span>
                    <span className="text-3xl sm:text-4xl font-black tabular-nums leading-none">
                      {formatPrice(catalog.escaleraHero.price)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => handleQuickAddItem(catalog.escaleraHero!)}
                      className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-[#0D1F33] font-black text-sm inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-4 h-4" /> Sumar al pedido
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedItem(catalog.escaleraHero)}
                      className="px-5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs transition-colors"
                    >
                      Ver ficha completa
                    </button>
                  </div>
                </div>
              </div>

              <div className="studio-frame p-4 sm:p-6 border-b border-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={IMG.escaleraPosiciones}
                  alt="Posiciones y medidas Escalera Multifunción 16 escalones"
                  className="w-full max-h-[260px] object-contain mx-auto"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 sm:p-5 bg-amber-50/70">
                {[
                  ["4,24 m", "Altura extensible"],
                  ["2,08 m", "Modo tijera / andamio"],
                  ["1,04 m", "Plegada (entra en baúl)"],
                  ["150 kg", "Carga máx. · Aluminio"],
                ].map(([val, lbl]) => (
                  <div key={lbl} className="bg-white rounded-xl border border-amber-200/80 p-3 text-center">
                    <p className="text-lg sm:text-xl font-black text-amber-900">{val}</p>
                    <p className="text-xs font-semibold text-slate-600">{lbl}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* D. Miami + Puket & Country Uncropped Showcase */}
          {catalog.miamiShowcaseCombos.length > 0 && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
                <div>
                  <span className="inline-block text-[11px] font-black uppercase tracking-widest text-teal-800 bg-teal-50 px-3 py-1 rounded-full mb-2">
                    Jardín y Exterior · Envío Gratis
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                    Combos Sillones Miami + Puket y Country
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => jumpToCategory("jardin")}
                  className="text-sm font-extrabold text-teal-700 hover:underline inline-flex items-center gap-1"
                >
                  Ver también Tolix y Skarpo <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {catalog.miamiShowcaseCombos.map((combo) => (
                  <CatalogCard key={combo.id} item={combo} onSelect={setSelectedItem} />
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ================================================================= */}
      {/* FULL INTERACTIVE CATALOG (#catalogo & legacy #productos alias)    */}
      {/* ================================================================= */}
      <div id="productos" className="scroll-mt-24" />
      <section id="catalogo" className="scroll-mt-24 container mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-widest text-brand-700">
              Catálogo Actualizado en Vivo
            </p>
            <h2 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight mt-1">
              Todos nuestros productos y combos
            </h2>
          </div>
          <p className="text-sm text-slate-600 font-medium">
            Tocá cualquier producto para ver detalles, medidas y colores, o sumalo directo a tu pedido.
          </p>
        </div>

        {/* Sticky Filter & Search Toolbar */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 sm:p-4 mb-8 space-y-3.5">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrar por producto, litros, marca o color (ej: 1000L, will, tolix, kld, membrana)..."
                aria-label="Filtrar catálogo"
                className="w-full h-11 pl-10 pr-10 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-500 outline-none text-sm font-medium text-slate-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Limpiar filtro"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOnlyCombos((v) => !v)}
              aria-pressed={onlyCombos}
              className={cn(
                "h-11 px-4 rounded-xl border font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors shrink-0",
                onlyCombos
                  ? "bg-emerald-600 border-emerald-600 text-white"
                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              )}
            >
              <Sparkles className="w-4 h-4" />
              Solo Combos y Packs
            </button>
          </div>

          {/* Category Pills */}
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setActiveCategory("todos")}
              className={cn(
                "shrink-0 px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors border",
                activeCategory === "todos"
                  ? "bg-[#0D1F33] text-white border-[#0D1F33]"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
              )}
            >
              Todos ({catalog.items.length})
            </button>
            {catalog.categories.map((cat) => {
              const count = catalog.items.filter((i) => i.category === cat.id).length;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={cn(
                    "shrink-0 px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors border",
                    isActive
                      ? "bg-[#0D1F33] text-white border-[#0D1F33]"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  )}
                >
                  {cat.shortTitle} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {/* Special Interactive Tolix Selector when browsing Jardín without search */}
        {activeCategory === "jardin" && !normalizedQuery && catalog.tolixMatrix.length > 0 && (
          <div className="mb-10 rounded-3xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <div className="bg-[#B91C1C] text-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg sm:text-xl font-black">
                  Sillas Tolix 100% Plásticas Garden Life — Packs con Ahorro
                </h3>
                <p className="text-xs text-red-100 mt-0.5">
                  Polipropileno reforzado (NO se oxida) · Soporta 140 kg · Apilables · Envío gratis en packs
                </p>
              </div>
              <div className="flex gap-1.5 bg-black/20 p-1 rounded-xl shrink-0">
                {(["negro", "blanco", "rojo"] as const).map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setTolixColor(col)}
                    className={cn(
                      "px-3.5 py-1.5 rounded-lg text-xs font-black capitalize transition-colors",
                      tolixColor === col
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-white/85 hover:text-white"
                    )}
                  >
                    {col}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 p-4 sm:p-5">
              {catalog.tolixMatrix.map((row) => {
                const it = row[tolixColor];
                if (!it) return null;
                return <CatalogCard key={it.id} item={it} onSelect={setSelectedItem} compact />;
              })}
            </div>
          </div>
        )}

        {/* Loading skeleton */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-2xl border border-slate-200 p-4 h-80 animate-pulse flex flex-col justify-between"
              >
                <div className="bg-slate-100 rounded-xl h-44 w-full" />
                <div className="space-y-2">
                  <div className="h-4 bg-slate-100 rounded w-3/4" />
                  <div className="h-3 bg-slate-100 rounded w-1/2" />
                  <div className="h-7 bg-slate-100 rounded w-1/3 mt-3" />
                </div>
              </div>
            ))}
          </div>
        ) : groupedItems.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
            <p className="text-lg font-black text-slate-900">
              No encontramos productos para &ldquo;{searchQuery}&rdquo;
            </p>
            <p className="text-sm text-slate-500">
              Probá con otra palabra o escribinos por WhatsApp — también trabajamos caños Awaduct, termofusión y accesorios de obra.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setActiveCategory("todos");
                  setOnlyCombos(false);
                }}
                className="px-5 py-2.5 rounded-xl bg-[#0D1F33] text-white font-bold text-sm"
              >
                Ver todo el catálogo
              </button>
              <a
                href={buildWhatsAppUrl(`¡Hola Zono! Estaba buscando "${searchQuery}" en la web. ¿Lo trabajan?`)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm inline-flex items-center gap-2"
              >
                <MessageCircle className="w-4 h-4" /> Consultar por WhatsApp
              </a>
            </div>
          </div>
        ) : (
          <div className="space-y-12">
            {groupedItems.map(([groupTitle, groupList]) => {
              // Avoid duplicating Tolix cards right below the interactive Tolix selector when in Jardín tab
              if (
                activeCategory === "jardin" &&
                !normalizedQuery &&
                groupTitle === "Sillas Tolix Plásticas"
              ) {
                return null;
              }
              return (
                <div key={groupTitle}>
                  <div className="flex items-center justify-between gap-3 mb-4 pb-2 border-b border-slate-200">
                    <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                      {groupTitle}
                    </h3>
                    <span className="text-xs font-bold text-slate-500 shrink-0">
                      {groupList.length} {groupList.length === 1 ? "opción" : "opciones"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {groupList.map((item) => (
                      <CatalogCard key={item.id} item={item} onSelect={setSelectedItem} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Termofusión Cotizador Callout Banner */}
        <div className="mt-14 rounded-3xl bg-gradient-to-r from-[#0D1F33] via-[#132C4A] to-[#0369A1] text-white p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-lg">
          <div className="space-y-1.5 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-300">
              <Wrench className="w-4 h-4" /> Herramienta Online para Plomeros y Obras
            </span>
            <h3 className="text-2xl sm:text-3xl font-black tracking-tight">
              ¿Necesitás caños y accesorios de Termofusión?
            </h3>
            <p className="text-sm sm:text-base text-slate-200">
              Armá tu lista en segundos con medidas 20, 25 y 32 mm (cuplas, codos, tees, llaves de paso y caños) con precios en vivo y enviala directo por WhatsApp.
            </p>
          </div>
          <Link
            href="/presupuesto"
            className="shrink-0 inline-flex items-center gap-2 px-6 py-4 rounded-2xl bg-white hover:bg-sky-50 text-[#0D1F33] font-black text-base shadow-md transition-colors"
          >
            Abrir Cotizador Termofusión
            <ArrowRight className="w-5 h-5" />
          </Link>
        </div>
      </section>

      {/* ================================================================= */}
      {/* REVIEWS & FAQ                                                     */}
      {/* ================================================================= */}
      <section className="bg-white border-t border-slate-200 py-14 sm:py-16">
        <div className="container mx-auto px-4 sm:px-6 space-y-14">
          {/* Google Reviews */}
          <div>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
              <div>
                <div className="inline-flex items-center gap-2 mb-2">
                  <div className="flex">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} className="w-5 h-5 fill-amber-400 text-amber-400" />
                    ))}
                  </div>
                  <span className="text-sm font-black text-slate-700">
                    4.5 / 5 en Google (+250 opiniones)
                  </span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                  Clientes que ya confiaron en Zono
                </h2>
              </div>
              <a
                href="https://www.google.com/search?q=Zono+Construcci%C3%B3n+Quilmes+4541+Paso+del+Rey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-extrabold text-slate-800 self-start md:self-auto"
              >
                Ver reseñas en Google <ArrowRight className="w-4 h-4" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {REVIEWS.map((r) => (
                <div
                  key={r.name}
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex gap-1 mb-3">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <Star key={i} className="w-4 h-4 fill-amber-400 text-amber-400" />
                      ))}
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed italic">
                      &ldquo;{r.text}&rdquo;
                    </p>
                  </div>
                  <p className="mt-4 text-sm font-black text-slate-900">{r.name}</p>
                </div>
              ))}
            </div>
          </div>

          {/* FAQ */}
          <div className="max-w-4xl">
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mb-5">
              Preguntas frecuentes
            </h2>
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {FAQ_ITEMS.map((faq) => (
                <details key={faq.q} className="py-4 group">
                  <summary className="cursor-pointer font-extrabold text-slate-900 text-base flex items-center justify-between gap-4 list-none">
                    <span>{faq.q}</span>
                    <Plus className="w-5 h-5 text-brand-600 shrink-0 transition-transform group-open:rotate-45" />
                  </summary>
                  <p className="mt-2.5 text-sm text-slate-600 leading-relaxed pr-8">{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* LOCATION & WHATSAPP CONTACT (#ubicacion & legacy #contacto alias) */}
      {/* ================================================================= */}
      <div id="contacto" className="scroll-mt-24" />
      <section id="ubicacion" className="scroll-mt-24 bg-[#0D1F33] text-white py-14 sm:py-16">
        <div className="container mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-between gap-5">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-widest text-sky-400">
                  Local y Atención Directa
                </p>
                <h2 className="text-3xl sm:text-4xl font-black tracking-tight mt-2">
                  ¿Querés pedir o consultar envío a tu localidad?
                </h2>
                <p className="text-slate-300 mt-3 leading-relaxed">
                  Atendemos por WhatsApp para asesorarte con medidas, stock y coordinar envío gratis en cobertura o retiro por depósito.
                </p>
              </div>

              <div className="space-y-3.5">
                <div className="rounded-2xl bg-white/[0.07] border border-white/15 p-5 flex items-start gap-4">
                  <div className="w-11 h-11 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-black text-base">Dirección del Local</h3>
                    <p className="text-sm text-slate-300 mt-0.5">{STORE_ADDRESS}</p>
                    <a
                      href="https://www.google.com/maps/search/?api=1&query=Quilmes+4541,+Paso+del+Rey,+Buenos+Aires"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-300 hover:text-sky-200 mt-1.5"
                    >
                      Abrir en Google Maps <ArrowRight className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>

                <a
                  href={waGeneral}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-2xl bg-emerald-600 hover:bg-emerald-500 p-5 flex items-center justify-between gap-4 transition-colors shadow-lg shadow-emerald-600/20"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-11 h-11 rounded-xl bg-white/20 text-white flex items-center justify-center shrink-0">
                      <MessageCircle className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                        WhatsApp Ventas
                      </p>
                      <p className="text-xl font-black text-white">{WHATSAPP_DISPLAY}</p>
                    </div>
                  </div>
                  <ArrowRight className="w-5 h-5 text-white shrink-0" />
                </a>

                <a
                  href={CATALOG_PDF_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-2xl bg-white/10 hover:bg-white/15 border border-white/20 p-4 flex items-center justify-center gap-2.5 text-sm font-black text-white transition-colors"
                >
                  <FileDown className="w-4 h-4 text-sky-300" />
                  Descargar Catálogo Completo en PDF
                </a>
              </div>
            </div>

            <div className="lg:col-span-7 min-h-[360px] rounded-3xl overflow-hidden border border-white/15 shadow-2xl bg-white">
              <iframe
                title="Ubicación Zono Construcción y Hogar - Quilmes 4541, Paso del Rey"
                src="https://maps.google.com/maps?q=-34.6025,-58.7495&hl=es&z=16&output=embed"
                width="100%"
                height="100%"
                style={{ border: 0, minHeight: "360px" }}
                allowFullScreen
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Floating WhatsApp Button */}
      <a
        href={waGeneral}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Escribir por WhatsApp a Zono"
        className="fixed bottom-5 right-5 z-40 h-14 px-4 sm:px-5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm shadow-2xl shadow-emerald-600/35 inline-flex items-center gap-2 transition-transform hover:scale-105"
      >
        <MessageCircle className="w-6 h-6" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>

      {/* Detail Modal */}
      <CatalogItemModal item={selectedItem} onClose={() => setSelectedItem(null)} />
    </div>
  );
}
