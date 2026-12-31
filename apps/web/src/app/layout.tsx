import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import Link from "next/link";
import "./globals.css";
import { Navbar } from "@/components/ui/Navbar";
import { CartDrawer } from "@/components/ui/CartDrawer";
import { CATALOG_PDF_URL, STORE_ADDRESS, WHATSAPP_DISPLAY, buildWhatsAppUrl } from "@/lib/curatedCatalog";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Zono Construcción y Hogar | Tanques, Biodigestores, Termotanques, Jardín y Pinturas",
  description:
    "Venta directa de fábrica con precios actualizados al instante. Tanques AquaFort, Biodigestores BioFort 15% OFF, Termotanques Will y Universal, Sillones Miami, Tolix, Escaleras, Bombas y Pinturas. Envío gratis CABA, GBA y La Plata.",
  openGraph: {
    title: "Zono Construcción y Hogar — Catálogo Oficial",
    description:
      "Precios directos de fábrica actualizados al día. Envío gratis en cobertura y pago contra entrega.",
    type: "website",
    locale: "es_AR",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" className="scroll-smooth" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{document.documentElement.classList.toggle("dark",localStorage.getItem("zono-theme")==="dark")}catch{}`,
          }}
        />
      </head>
      <body className={`${inter.className} min-h-screen flex flex-col`}>
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${process.env.NEXT_PUBLIC_META_PIXEL_ID || ""}');fbq('track','PageView');`}
        </Script>
        <Navbar />
        <main className="flex-grow pt-[76px]">{children}</main>
        <CartDrawer />
        <footer id="site-footer" className="bg-[#0D1F33] text-slate-300 border-t border-slate-800 mt-auto">
          <div className="h-1 w-full zono-accent-bar" />
          <div className="container mx-auto px-4 sm:px-6 py-12">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-10 border-b border-white/10">
              <div className="md:col-span-2 space-y-4">
                <div className="inline-flex items-center bg-white rounded-xl px-3.5 py-2 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/zono-logo.png"
                    alt="Zono Construcción y Hogar"
                    className="h-9 w-auto object-contain"
                  />
                </div>
                <p className="text-sm text-slate-300 max-w-md leading-relaxed">
                  Venta directa de fábrica en tanques AquaFort, biodigestores BioFort, termotanques,
                  muebles de exterior Garden Life, bombas y pinturas. Envío gratis en CABA, GBA y La Plata.
                </p>
                <p className="text-xs text-slate-400">
                  📍 {STORE_ADDRESS} · ☎ WhatsApp {WHATSAPP_DISPLAY}
                </p>
              </div>

              <div>
                <h3 className="text-xs font-black uppercase tracking-widest text-sky-400 mb-3">
                  Accesos Rápidos
                </h3>
                <ul className="space-y-2 text-sm">
                  <li><Link href="/#combos" className="hover:text-white transition-colors">Combos Destacados</Link></li>
                  <li><Link href="/#catalogo" className="hover:text-white transition-colors">Catálogo Completo</Link></li>
                  <li><Link href="/presupuesto" className="hover:text-white transition-colors">Cotizador Termofusión</Link></li>
                  <li><Link href="/tanques" className="hover:text-white transition-colors">Especial Tanques AquaFort</Link></li>
                </ul>
              </div>

              <div>
                <h3 className="text-xs font-black uppercase tracking-widest text-sky-400 mb-3">
                  Atención Directa
                </h3>
                <ul className="space-y-2.5 text-sm">
                  <li>
                    <a
                      href={CATALOG_PDF_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sky-300 hover:text-white font-semibold transition-colors"
                    >
                      Descargar Catálogo PDF
                    </a>
                  </li>
                  <li>
                    <a
                      href={buildWhatsAppUrl("¡Hola Zono! Te escribo desde zono.com.ar para consultar por un producto.")}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 font-bold transition-colors"
                    >
                      WhatsApp {WHATSAPP_DISPLAY}
                    </a>
                  </li>
                  <li>
                    <Link href="/#ubicacion" className="hover:text-white transition-colors">
                      Cómo llegar al local
                    </Link>
                  </li>
                </ul>
              </div>
            </div>

            <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
              <p>© {new Date().getFullYear()} <strong className="text-white">Zono Construcción y Hogar</strong>. Todos los derechos reservados.</p>
              <p>Precios expresados en ARS (Contado / Transferencia) sincronizados en vivo.</p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
