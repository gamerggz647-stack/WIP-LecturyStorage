import { cookies } from "next/headers";
import { DEFAULT_LANG, dictionaries, isLang, type Lang } from "./dictionaries";

export const LANG_COOKIE = "lang";

export async function getLang(): Promise<Lang> {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(v) ? v : DEFAULT_LANG;
}

/** For server components: const { t, lang } = await getT(); */
export async function getT() {
  const lang = await getLang();
  return { lang, t: dictionaries[lang] };
}
