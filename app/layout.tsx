import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n/client";
import { getLang } from "@/lib/i18n/server";
import SessionGuard from "@/components/SessionGuard";

// Self-hosted at build time. `latin` covers the Uzbek apostrophes (ʻ ʼ).
const inter = Inter({
  subsets: ["latin", "latin-ext", "cyrillic"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Lecture Storage",
  description: "Store and organize lecture materials.",
};

// Runs before first paint: applies an explicit theme choice (if any).
// With no choice stored, the theme follows the system via CSS (color-scheme).
const themeInit = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

async function Providers({ children }: { children: ReactNode }) {
  const lang = await getLang();
  return (
    <I18nProvider lang={lang}>
      {children}
      <SessionGuard />
    </I18nProvider>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        <Suspense fallback={null}>
          <Providers>{children}</Providers>
        </Suspense>
      </body>
    </html>
  );
}
