import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n/client";
import { getLang } from "@/lib/i18n/server";
import SessionGuard from "@/components/SessionGuard";

export const metadata: Metadata = {
  title: "Lecture Storage",
  description: "Store and organize lecture materials.",
};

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
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">
        <Suspense fallback={null}>
          <Providers>{children}</Providers>
        </Suspense>
      </body>
    </html>
  );
}
