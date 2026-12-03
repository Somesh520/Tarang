import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-inter",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-serif",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://tarang.somesh.tech"),
  title: {
    default: "Tarang — Free Ad-Free Music Player, Synced Lyrics & Live Group Jam",
    template: "%s · Tarang Music",
  },
  description:
    "Stream high-quality music online free with zero ads, offline downloads, real-time synced lyrics, and Tarang Jam listening rooms on any browser.",
  keywords: [
    "Tarang",
    "free music player",
    "ad-free music streaming",
    "online music player",
    "listen together Jam",
    "synced lyrics music player",
    "offline music PWA",
    "YouTube music player web",
  ],
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    type: "website",
    url: "https://tarang.somesh.tech",
    siteName: "Tarang",
    title: "Tarang — Free Ad-Free Music Player & Live Jam",
    description:
      "Fast, ad-free web music player with offline caching, time-synced lyrics, country charts, and real-time group Jam.",
    images: [{ url: "/icons/icon-512.png", width: 512, height: 512, alt: "Tarang Music Player" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Tarang — Free Ad-Free Music Player & Live Jam",
    description: "Stream high-quality music free with zero ads, offline mode, synced lyrics, and live group Jam.",
    images: ["/icons/icon-512.png"],
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Tarang",
  },
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Tarang",
  url: "https://tarang.somesh.tech",
  applicationCategory: "MusicApplication",
  operatingSystem: "Any",
  offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
  description:
    "Fast, lightweight, ad-free web music player with offline playback, synced lyrics, and real-time Jam rooms.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#08090a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${instrumentSerif.variable}`}>
      <body>
        {children}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
      </body>
    </html>
  );
}
