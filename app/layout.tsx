import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Inter } from "next/font/google";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n/client";
import { getLang } from "@/lib/i18n/server";
import SessionGuard from "@/components/SessionGuard";
import { ServiceWorker, ThemeColor } from "@/components/Pwa";

// Self-hosted at build time. `latin` covers the Uzbek apostrophes (ʻ ʼ).
const inter = Inter({
  subsets: ["latin", "latin-ext", "cyrillic"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Lecture Storage",
  description: "Store and organize lecture materials.",
  // What a browser needs to install the app (app/manifest.webmanifest/route.ts, public/icons).
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Lecture Storage" },
};

// Runs before first paint:
// - applies an explicit theme choice (if any); with no choice stored, the theme
//   follows the system via CSS (color-scheme);
// - sets the colour of the browser bar to the colour of the page
//   (components/Pwa.tsx keeps it current afterwards);
// - sets the language of the document from the app's cookie.
const themeInit = `try{var r=document.documentElement,t=localStorage.getItem("theme"),d=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;if(t==="light"||t==="dark")r.dataset.theme=t;var m=document.querySelector('meta[name="theme-color"]');if(m)m.content=d?"#0b1428":"#ffffff";var c=document.cookie.match(/(?:^|;\\s*)lang=(\\w+)/);if(c&&/^(en|ru|uz)$/.test(c[1]))r.lang=c[1]}catch(e){}`;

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
    <html lang="en" suppressHydrationWarning className={`${inter.variable} h-full antialiased`}>
      <head>
        <meta name="theme-color" content="#ffffff" />
        {/* Older iPhone software opens the app in its own window only with this older tag. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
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
