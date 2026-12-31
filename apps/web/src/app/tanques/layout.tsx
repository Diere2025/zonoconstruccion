import type { Metadata } from "next";
import Script from "next/script";

export const metadata: Metadata = {
  title: "Tanques de Agua AquaFort | Venta Directa de Fábrica - Zono Construcción y Hogar",
  description:
    "Comprá tanques de agua AquaFort y biodigestores BioFort al mejor precio directo de fábrica. Envío gratis CABA, GBA y La Plata. Asesoramiento por WhatsApp.",
  keywords: "tanques de agua, tanque 500 litros, tanque 1000 litros, venta tanques, tanques buenos aires, tanques paso del rey, biofort, aquafort, zono",
  openGraph: {
    title: "Tanques de Agua AquaFort | Precio de Fábrica - Zono Construcción y Hogar",
    description: "Comprá tanques de agua directos de fábrica con 15 años de garantía escrita.",
    type: "website",
  },
};

export default function LandingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      {/* Google Ads Conversion Tracking - Reemplazá AW-17712339516 con tu ID real */}
      <Script
        src="https://www.googletagmanager.com/gtag/js?id=AW-17712339516"
        strategy="afterInteractive"
      />
      <Script id="google-ads-config" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', 'AW-17712339516');
        `}
      </Script>

      {/* Ocultar navbar, cart y footer del sitio principal */}
      <style>{`
        #site-navbar, #site-cart, #site-footer { display: none !important; }
        main { padding-top: 0 !important; }
      `}</style>

      {children}
    </>
  );
}
