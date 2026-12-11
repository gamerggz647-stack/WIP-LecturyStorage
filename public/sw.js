// Lecture Storage — service worker.
//
// This worker stores nothing. It does one thing: when the phone or the computer
// has no connection and the app is opened, it answers with a small page that
// says so, in the user's language, instead of the browser's own error page.
//
// Lecture files, the lists of the library, every answer of the app's own API and
// the connection to Supabase do not pass through this worker. It looks only at
// requests that open a page of this site, and hands those to the network. The
// app's program files are kept by the browser's ordinary cache, as on any
// website. Nothing is written to the device here, so nobody who uses the same
// computer afterwards finds a lecture file in this worker's storage.
//
// The worker is not needed to install the app: the manifest is enough
// (docs/configuration.md, "Installable app"). It is registered by
// components/Pwa.tsx, in the built app only.

// The words of the offline page in the three languages of the app (lib/i18n).
const TEXT = {
  en: { offline: "You are offline.", hint: "Check your internet connection and try again.", retry: "Try again" },
  ru: { offline: "Нет подключения к интернету.", hint: "Проверьте подключение и повторите попытку.", retry: "Повторить" },
  uz: { offline: "Internet aloqasi yo'q.", hint: "Ulanishni tekshirib, qayta urinib ko'ring.", retry: "Qayta urinish" },
};

// The languages other than English, and how the browser names them in Accept-Language.
const OTHER = [
  ["ru", /\bru\b/],
  ["uz", /\buz\b/],
];

/** The user's language: the one saved in the app's cookie, or else the browser's own. */
function languageOf(request) {
  const saved = /(?:^|;\s*)lang=(\w+)/.exec(request.headers.get("cookie") || "");
  if (saved && TEXT[saved[1]]) return saved[1];
  const accepted = (request.headers.get("accept-language") || "").toLowerCase();
  let best = null;
  let first = Infinity;
  for (const [lang, asked] of OTHER) {
    const found = asked.exec(accepted);
    if (found && found.index < first) {
      best = lang;
      first = found.index;
    }
  }
  return best || "en";
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

/** The page shown when a page of this site cannot be fetched. */
function offlinePage(request) {
  const lang = languageOf(request);
  const text = TEXT[lang];
  // The page is one piece of HTML with no files of its own, so nothing else
  // has to be found offline. Its link tries the same address again.
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b1428" media="(prefers-color-scheme: dark)">
<title>${escapeHtml(text.offline)} — Lecture Storage</title>
<style>
  html { background: #ffffff; color: #0c1c40; font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
  @media (prefers-color-scheme: dark) { html { background: #0b1428; color: #e8eefc; } }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; text-align: center; }
  main { max-width: 22rem; }
  svg { margin-bottom: 20px; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  p { font-size: 15px; line-height: 1.5; margin: 0 0 24px; opacity: 0.75; }
  a { display: inline-block; padding: 10px 20px; border-radius: 10px; background: #1f5fe6; color: #ffffff; text-decoration: none; font-size: 15px; }
</style>
</head>
<body>
<main>
  <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true"><rect width="56" height="56" rx="13" fill="#2f6bf0"/><g fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" transform="translate(4 4) scale(2)"><path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/><path d="M22 9v6"/></g></svg>
  <h1>${escapeHtml(text.offline)}</h1>
  <p>${escapeHtml(text.hint)}</p>
  <a href="${escapeHtml(request.url)}">${escapeHtml(text.retry)}</a>
</main>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// A new version of this file takes over at once, also in windows that are still open.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const request = event.request;
  // Only the opening of a page of this site is looked at. Everything else —
  // the app's API, files from Supabase, program files, other sites — is left
  // to the browser, exactly as it would be without a worker.
  if (request.method !== "GET" || request.mode !== "navigate") return;
  if (new URL(request.url).origin !== self.location.origin) return;
  // Always from the network: a page shows one user's files and is never kept on the device.
  event.respondWith(fetch(request).catch(() => offlinePage(request)));
});
