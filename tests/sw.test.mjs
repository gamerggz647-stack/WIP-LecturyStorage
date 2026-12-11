import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// The service worker (public/sw.js) is run here with a fake network, to prove
// what it does with each kind of request — above all that it stores nothing.
const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const SITE = "https://lecture.example";

/** The worker, with a network that answers (`online`) or is down. `calls` lists what it was asked to do. */
function worker({ online = true } = {}) {
  const listeners = {};
  const calls = { network: [], answered: [] };
  const self = {
    location: new URL(`${SITE}/`),
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
    skipWaiting() {},
    clients: { claim: async () => {} },
  };
  // No `caches` exists in this world: the first attempt to store something would fail the test.
  const fetch = (request) => {
    calls.network.push(request);
    return online
      ? Promise.resolve(new Response("the page"))
      : Promise.reject(new TypeError("The network is down"));
  };
  vm.runInNewContext(source, { self, URL, Response, fetch });

  /** What the worker does for one request: the promise it answers with, or nothing when it leaves the request alone. */
  function handle(request) {
    let answer = null;
    listeners.fetch({ request, respondWith: (promise) => (answer = promise) });
    calls.answered.push(answer);
    return answer;
  }

  return { handle, calls };
}

/** What a browser hands the worker for one request: as much of a Request as the worker reads. */
function request(url, { method = "GET", mode = "navigate", headers = {} } = {}) {
  return { url, method, mode, headers: new Headers(headers) };
}

test("service worker: a page of the site comes from the network", async () => {
  const { handle, calls } = worker();
  const page = request(`${SITE}/files`);
  const answer = handle(page);
  assert.ok(answer, "the worker answers page requests");
  assert.equal((await answer).status, 200);
  assert.deepEqual(calls.network, [page]);
});

test("service worker: offline, a page says so, in English, and offers to try again", async () => {
  const { handle, calls } = worker({ online: false });
  const answer = handle(request(`${SITE}/folder/abc?sort=name&page=2`));
  const response = await answer;
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const html = await response.text();
  assert.match(html, /You are offline\./);
  assert.match(html, /Check your internet connection and try again\./);
  assert.match(html, />Try again</);
  assert.match(html, /<html lang="en">/);
  // The link leads back to the address that was asked for.
  assert.match(html, /href="https:\/\/lecture\.example\/folder\/abc\?sort=name&amp;page=2"/);
  assert.equal(calls.network.length, 1);
});

test("service worker: the offline page speaks the language saved in the app's cookie", async () => {
  for (const [lang, expected] of [
    ["ru", "Нет подключения к интернету."],
    ["uz", "Internet aloqasi yo'q."],
  ]) {
    const { handle } = worker({ online: false });
    const response = await handle(request(`${SITE}/`, { headers: { cookie: `other=1; lang=${lang}; x=y` } }));
    const html = await response.text();
    assert.ok(html.includes(expected), `the page is in ${lang}`);
    assert.match(html, new RegExp(`<html lang="${lang}">`));
  }
});

test("service worker: without a saved language, the browser's language is used", async () => {
  const asked = async (acceptLanguage) => {
    const { handle } = worker({ online: false });
    const html = await (await handle(request(`${SITE}/`, { headers: { "accept-language": acceptLanguage } }))).text();
    return /<html lang="(\w+)">/.exec(html)[1];
  };
  assert.equal(await asked("uz-UZ,ru;q=0.8,en;q=0.5"), "uz");
  assert.equal(await asked("ru-RU,ru;q=0.9"), "ru");
  // A language the app does not speak, or none named: English.
  assert.equal(await asked("fr-CH,fr;q=0.9"), "en");
  assert.equal(await asked(""), "en");
  // A cookie value that is not a language of the app is ignored.
  const { handle } = worker({ online: false });
  const html = await (await handle(request(`${SITE}/`, { headers: { cookie: "lang=xx", "accept-language": "ru" } }))).text();
  assert.match(html, /<html lang="ru">/);
});

test("service worker: the address on the page cannot bring its own HTML in", async () => {
  const { handle } = worker({ online: false });
  const html = await (await handle(request(`${SITE}/files?q="<script>alert(1)</script>&x=1&y=2`))).text();
  assert.ok(!html.includes("<script>alert(1)"), "the address is written as text, not as HTML");
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;&amp;x=1&amp;y=2/);
});

test("service worker: nothing but pages of this site passes through the worker", async () => {
  // Each request is one the worker must leave alone, also when the network is down.
  const left = [
    [`${SITE}/api/control/assigned`, { mode: "cors" }],
    [`${SITE}/api/thumb?file=abc`, { mode: "cors" }],
    [`${SITE}/api/import`, { method: "POST" }],
    [`${SITE}/api/control/create`, { method: "POST", mode: "cors" }],
    [`${SITE}/_next/static/chunks/main.js`, { mode: "no-cors" }],
    [`${SITE}/icons/icon-192.png`, { mode: "no-cors" }],
    [`https://xyz.supabase.co/storage/v1/object/sign/lectures/1/a.pdf?token=abc`, { mode: "cors" }],
    [`https://xyz.supabase.co/rest/v1/files?select=*`, { mode: "cors" }],
    [`https://xyz.supabase.co/auth/v1/user`, { mode: "cors" }],
    [`https://other.example/some/page`, { mode: "navigate" }],
  ];
  for (const online of [true, false]) {
    const { handle, calls } = worker({ online });
    for (const [url, options] of left) {
      const what = `${options.method ?? "GET"} ${options.mode} ${url}`;
      assert.equal(handle(request(url, options)), null, `${what} is left to the browser`);
    }
    assert.equal(calls.network.length, 0, "nothing was fetched on the worker's behalf");
  }
});

test("service worker: the worker has no storage at all", () => {
  // Not Cache Storage, not IndexedDB, not a local database: nothing to find a lecture file in.
  assert.doesNotMatch(source, /\bcaches\b/);
  assert.doesNotMatch(source, /indexedDB|localStorage|sessionStorage/);
});
