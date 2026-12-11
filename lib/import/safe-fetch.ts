/**
 * Downloads a file from the internet for the link import, with the checks
 * that make it safe to follow a link a user typed in (SSRF protection).
 * Server-only. The rules that decide are pure and tested separately
 * (lib/import/ip.ts, lib/import/providers.ts); this module applies them to
 * the real network and takes its network functions as parameters, so the
 * download itself can be tested without a network (tests/import.test.mjs).
 *
 * What is enforced on every request of one download, redirects included:
 *   - https only, and no user name or password in the address;
 *   - the host is on the provider's list (or, for a direct link, any host);
 *   - the name is resolved once, every answer must be a public address
 *     (not private, loopback, link-local or the cloud metadata address), and
 *     the connection is made to that checked address only. That closes the
 *     door on a name whose answer changes between the check and the
 *     connection ("DNS rebinding");
 *   - at most `maxRedirects` redirects; a redirect to a sign-in page means
 *     the file is not public;
 *   - the whole download (all requests and the bytes) takes at most
 *     `timeoutMs`, and holds at most `maxBytes`.
 */
import type { LookupAddress } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import type { IncomingMessage, RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { ipLiteral, isPublicIp } from "@/lib/import/ip";
import { hostAllowed, isSignInUrl } from "@/lib/import/providers";

export type FetchFailure =
  /** not an address */
  | "invalid_url"
  | "https_only"
  /** a redirect left the hosts of the provider */
  | "host_not_allowed"
  /** a private, loopback, link-local or otherwise non-public address */
  | "blocked_address"
  | "dns_failed"
  | "not_found"
  /** the file exists only for users who are signed in at the provider */
  | "private_link"
  | "too_many_redirects"
  | "timeout"
  | "too_large"
  /** connection failed, certificate invalid, provider unreachable */
  | "network";

export type SafeFetchResult =
  // Its own buffer (not a view into pooled socket memory), so it can be handed to a Blob as it is.
  | { ok: true; bytes: Uint8Array<ArrayBuffer>; contentType: string | null; disposition: string | null }
  | { ok: false; code: FetchFailure };

export type SafeFetchOptions = {
  /** Allowed on every hop (hostAllowed rule); null: any public host. */
  hosts: readonly string[] | null;
  maxBytes: number;
  /** For the whole download, redirects and body included. */
  timeoutMs: number;
  maxRedirects: number;
};

/** The two network functions, replaceable in tests. */
export type FetchDeps = {
  request: typeof httpsRequest;
  /** All addresses of a name. */
  lookup: (hostname: string) => Promise<LookupAddress[]>;
};

const defaultDeps: FetchDeps = {
  request: httpsRequest,
  lookup: (hostname) => dnsLookup(hostname, { all: true, verbatim: true }),
};

const HEADERS = {
  // Some services answer browsers only. No cookie and no address of the user is sent.
  "user-agent": "Mozilla/5.0 (compatible; LectureStorage/1.0)",
  accept: "*/*",
};

/** The address a connection is made to. */
type Pinned = { address: string; family: 4 | 6 };

/**
 * The address to connect to for `url`, checked before any connection is made.
 */
async function pinnedAddress(url: URL, deps: FetchDeps): Promise<Pinned | FetchFailure> {
  // An address written in the link needs no name resolution.
  const literal = ipLiteral(url.hostname);
  if (literal !== null) {
    return isPublicIp(literal) ? { address: literal, family: literal.includes(":") ? 6 : 4 } : "blocked_address";
  }
  let answers: LookupAddress[];
  try {
    answers = await deps.lookup(url.hostname);
  } catch {
    return "dns_failed";
  }
  if (!answers.length) return "dns_failed";
  // Every answer must be public: with several, the connection could go to any of them.
  for (const { address } of answers) {
    if (!isPublicIp(address)) return "blocked_address";
  }
  return { address: answers[0].address, family: answers[0].family === 6 ? 6 : 4 };
}

function failureOf(e: unknown): FetchFailure {
  return e instanceof Error && e.name === "AbortError" ? "timeout" : "network";
}

/** One request, connected to `pinned` and to no other address. */
function get(url: URL, pinned: Pinned, signal: AbortSignal, deps: FetchDeps): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const options: RequestOptions = {
      method: "GET",
      headers: HEADERS,
      signal,
      // The name is not resolved again: the connection uses the checked address.
      lookup: (_hostname, lookupOptions, callback) => {
        if (lookupOptions.all) callback(null, [pinned]);
        else callback(null, pinned.address, pinned.family);
      },
    };
    const req = deps.request(url, options, resolve);
    req.on("error", reject);
    req.end();
  });
}

/** Reads a successful answer, never more than `maxBytes`. */
async function readBody(res: IncomingMessage, maxBytes: number): Promise<SafeFetchResult> {
  const tooLarge = (): SafeFetchResult => {
    res.destroy();
    return { ok: false, code: "too_large" };
  };
  // A declared size saves the transfer; the real size is counted below either way.
  const declared = Number(res.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge();
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const part of res) {
    const chunk = part as Buffer;
    total += chunk.length;
    if (total > maxBytes) return tooLarge();
    chunks.push(chunk);
  }
  // A copy of its own: Buffer.concat may hand out memory that is shared with other buffers.
  const bytes = new Uint8Array(total);
  for (let offset = 0, i = 0; i < chunks.length; i++) {
    bytes.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  const header = (name: string): string | null => {
    const value = res.headers[name];
    return typeof value === "string" && value ? value : null;
  };
  return { ok: true, bytes, contentType: header("content-type"), disposition: header("content-disposition") };
}

const fail = (code: FetchFailure): SafeFetchResult => ({ ok: false, code });

/** Downloads the file at `start` or explains why it cannot (`code`). */
export async function safeFetch(start: string, opts: SafeFetchOptions, deps: FetchDeps = defaultDeps): Promise<SafeFetchResult> {
  // One clock for the whole download.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs);
  let current = start;
  try {
    for (let hop = 0; ; hop++) {
      let url: URL;
      try {
        url = new URL(current);
      } catch {
        return fail("invalid_url");
      }
      if (url.protocol !== "https:") return fail("https_only");
      if (url.username || url.password) return fail("invalid_url");
      if (opts.hosts !== null && !hostAllowed(url.hostname, opts.hosts)) return fail("host_not_allowed");

      const pinned = await pinnedAddress(url, deps);
      if (typeof pinned === "string") return fail(pinned);

      let res: IncomingMessage;
      try {
        res = await get(url, pinned, ctl.signal, deps);
      } catch (e) {
        return fail(failureOf(e));
      }
      const status = res.statusCode ?? 0;
      const location = res.headers.location;

      if (status >= 300 && status < 400) {
        res.resume(); // the body of a redirect is not needed
        if (!location) return fail("network");
        let next: URL;
        try {
          next = new URL(location, url);
        } catch {
          return fail("invalid_url");
        }
        // Asked before the redirect limit, so that a private file is reported as that.
        if (isSignInUrl(next)) return fail("private_link");
        if (hop >= opts.maxRedirects) return fail("too_many_redirects");
        current = next.href;
        continue;
      }
      if (status === 401 || status === 403) {
        res.resume();
        return fail("private_link");
      }
      if (status !== 200) {
        res.resume();
        return fail(status === 404 ? "not_found" : "network");
      }
      try {
        return await readBody(res, opts.maxBytes);
      } catch (e) {
        return fail(failureOf(e));
      }
    }
  } finally {
    clearTimeout(timer);
  }
}
