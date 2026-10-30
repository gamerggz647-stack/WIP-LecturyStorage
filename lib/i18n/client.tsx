"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { dictionaries, type Dict, type Lang } from "./dictionaries";

const Ctx = createContext<{ lang: Lang; t: Dict } | null>(null);

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return <Ctx.Provider value={{ lang, t: dictionaries[lang] }}>{children}</Ctx.Provider>;
}

function useCtx() {
  const c = useContext(Ctx);
  if (!c) throw new Error("I18nProvider is missing");
  return c;
}

export const useT = () => useCtx().t;
export const useLang = () => useCtx().lang;
