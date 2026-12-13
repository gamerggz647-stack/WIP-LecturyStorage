import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { IBM_Plex_Sans, IBM_Plex_Serif } from "next/font/google";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n/client";
import { getLang } from "@/lib/i18n/server";
import SessionGuard from "@/components/SessionGuard";
import { ServiceWorker, ThemeColor } from "@/components/Pwa";
import { themeInitScript } from "@/lib/themes";

// Self-hosted at build time. `latin-ext` covers the Uzbek apostrophes (ʻ ʼ), `cyrillic` Russian.
// Plex Sans is the text face; Plex Serif is used only for the wordmark and page titles.
const sans = IBM_Plex_Sans({
  weight: ["400", "500", "600"],
  subsets: ["latin", "latin-ext", "cyrillic"],
  variable: "--font-plex-sans",
  display: "swap",
});
const serif = IBM_Plex_Serif({
  weight: ["500", "600"],
  subsets: ["latin", "latin-ext", "cyrillic"],
  variable: "--font-plex-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "follium", template: "%s · follium" },
  description: "Keep your lectures in one place and present them from your phone.",
  // What a browser needs to install the app (app/manifest.webmanifest/route.ts, public/icons).
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "follium" },
};

// The browser's offer to install the app can come before the page's code has
// loaded. The offer is kept here; components/Pwa.tsx takes it over.
const installInit = `addEventListener("beforeinstallprompt",function(e){window.__lectureInstallOffer=e});`;

async function Providers({ children }: { children: ReactNode }) {
  // Everything below is drawn for one request at a time: it depends on the
  // visitor's cookies and on the current time. Saying so here keeps the
  // framework from trying to draw it ahead of time, which it could only throw
  // away.
  await connection();
  const lang = await getLang();
  return (
    <I18nProvider lang={lang}>
      {children}
      <SessionGuard />
      <ThemeColor />
      <ServiceWorker />
    </I18nProvider>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${serif.variable} h-full antialiased`}>
      <head>
        <meta name="theme-color" content="#fbfbf8" />
        {/* Older iPhone software opens the app in its own window only with this older tag. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        {/* Applies the saved theme and language before the first paint (lib/themes.ts). */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script dangerouslySetInnerHTML={{ __html: installInit }} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        <Suspense fallback={null}>
          <Providers>{children}</Providers>
        </Suspense>
      </body>
    </html>
  );
}
