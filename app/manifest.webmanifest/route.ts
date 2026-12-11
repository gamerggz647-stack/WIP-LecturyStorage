import type { MetadataRoute } from "next";
import { getT } from "@/lib/i18n/server";

/**
 * GET /manifest.webmanifest — the description a browser needs to install the
 * app (the install button is in components/Pwa.tsx). What Chrome asks for: a
 * name, a start address, a window mode, icons of 192 and 512 px, and HTTPS. A
 * service worker is not among the conditions. https://web.dev/articles/install-criteria
 *
 * Answered per request and not kept as a static file for one reason: the
 * language. The app remembers it in a cookie (lib/i18n/server.ts), so an
 * installed app is described in the language the user chose.
 * Public like a static file: the sign-in check (proxy.ts) skips this address.
 */
export async function GET() {
  const { t, lang } = await getT();
  const icon = { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" };
  const manifest: MetadataRoute.Manifest = {
    id: "/",
    name: "Lecture Storage",
    short_name: "Lectures",
    description: t.pwa.description,
    lang,
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    // The colour behind the icon while the installed app opens: the app's dark page colour,
    // which suits the blue icon in both themes (the theme itself is chosen in the browser).
    background_color: "#0b1428",
    theme_color: "#0b1428",
    categories: ["education", "productivity"],
    icons: [
      icon,
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // The two entrances a teacher uses most, in the menu of the installed app's icon.
    shortcuts: [
      { name: t.pwa.scan, short_name: t.pwa.scan, url: "/scan", icons: [icon] },
      { name: t.role.screen, short_name: t.role.screen, url: "/display", icons: [icon] },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
