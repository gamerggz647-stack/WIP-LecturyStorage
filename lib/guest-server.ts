/**
 * Server-only helpers for guest mode (app/api/guest/*). Guests are not
 * Supabase users: they hold a random token that only this file ever sees in
 * the clear. The database stores its SHA-256 and every function in
 * sql/007_guest_mode.sql decides from that hash what the caller may do.
 */
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { GUEST_BUCKET, httpFor, makeCode } from "@/lib/guest";
import { isUuid } from "@/lib/ids";

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newCode = () => makeCode((n) => randomBytes(n));
export const newChannelKey = () => randomBytes(16).toString("hex");

/** The token a request carries: "Authorization: Bearer <43 characters>". Never a cookie, so a page on another site cannot use it. */
export function tokenOf(req: Request): string | null {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("authorization") ?? "");
  return m ? m[1] : null;
}

export type Rpc = { status: string; [key: string]: unknown };

/** Calls a guest_* database function as the server. Throws (with the Postgres code) when the call itself fails. */
export async function rpc(name: string, args: Record<string, unknown>): Promise<Rpc> {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as Rpc;
}

export function json(body: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** An answer the database gave that is not "ok", as the HTTP reply. */
export function refuse(r: Rpc) {
  const { status, ...rest } = r;
  return json({ error: status, ...rest }, httpFor(status));
}

/** Parses a JSON body; anything else is an empty object (every field is validated by the route). */
export async function bodyOf(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/**
 * Wraps a route that needs a guest token. The handler gets the token's hash;
 * a missing or malformed token is a 401 before anything else happens, and an
 * unexpected failure is logged and answered with a bare 500 (no details).
 */
export function guarded(handler: (c: { req: Request; hash: string }) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const token = tokenOf(req);
    if (!token) return json({ error: "unauthorized" }, 401);
    try {
      return await handler({ req, hash: hashToken(token) });
    } catch (e) {
      console.error("guest api:", e);
      return json({ error: "server" }, 500);
    }
  };
}

export const objectPath = (sessionId: string, fileId: string) => `${sessionId}/${fileId}.pdf`;

/** A signed address of one PDF in the room, or null. */
export async function signedUrl(sessionId: string, fileId: string, seconds: number): Promise<string | null> {
  const { data } = await admin.storage.from(GUEST_BUCKET).createSignedUrl(objectPath(sessionId, fileId), Math.max(60, Math.floor(seconds)));
  return data?.signedUrl ?? null;
}

/**
 * What a just-uploaded object really is: its size and whether it starts with
 * "%PDF-". The browser claims both; only the stored object can be trusted.
 * Reads the first bytes only (a range request), never the whole file.
 */
export async function inspectObject(path: string): Promise<{ size: number; head: Uint8Array } | null> {
  const bucket = admin.storage.from(GUEST_BUCKET);
  const slash = path.indexOf("/");
  const dir = path.slice(0, slash);
  const name = path.slice(slash + 1);
  const { data: list } = await bucket.list(dir, { search: name, limit: 5 });
  const found = list?.find((o) => o.name === name);
  const size = Number((found?.metadata as { size?: number } | null | undefined)?.size);
  if (!found || !Number.isFinite(size)) return null;

  const { data: signed } = await bucket.createSignedUrl(path, 60);
  if (!signed) return null;
  const stop = new AbortController();
  try {
    const res = await fetch(signed.signedUrl, { headers: { Range: "bytes=0-7" }, cache: "no-store", signal: stop.signal });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    let head = new Uint8Array(0);
    while (head.length < 8) {
      const { value, done } = await reader.read();
      if (done) break;
      head = Uint8Array.from([...head, ...value]);
    }
    return { size, head };
  } catch {
    return null;
  } finally {
    // A server that ignored the range would stream the whole file: stop after the first bytes.
    // (Aborting, not reader.cancel(): inside Next's patched fetch a cancel never settles.)
    stop.abort();
  }
}

/** Removes one object; a failure is only logged (the room's purge removes what is left). */
export async function removeObject(path: string) {
  const { error } = await admin.storage.from(GUEST_BUCKET).remove([path]);
  if (error) console.error("guest: remove object:", error.message);
}

/** Removes every object under one room's folder. */
async function removeFolder(id: string): Promise<boolean> {
  const bucket = admin.storage.from(GUEST_BUCKET);
  for (let round = 0; round < 20; round++) {
    const { data, error } = await bucket.list(id, { limit: 100 });
    if (error) return false;
    if (!data?.length) return true;
    const { error: rmError } = await bucket.remove(data.map((o) => `${id}/${o.name}`));
    if (rmError) return false;
    if (data.length < 100) return true;
  }
  return true;
}

/**
 * Deletes an over room completely: every object under its folder first, then
 * the rows (the database refuses to purge a room that is still running).
 * Objects first, so a failure never leaves files that no row points to.
 */
export async function purgeSession(id: string): Promise<boolean> {
  if (!(await removeFolder(id))) return false;
  const { data } = await admin.rpc("guest_purge", { p_session: id });
  return data === true;
}

/**
 * Folders in the bucket whose room no longer exists. A phone's upload address
 * stays valid for two hours, so a file can still arrive after its room was
 * cleaned up; nothing would ever delete it, so this does.
 */
async function sweepOrphanFolders(limit: number): Promise<number> {
  const { data: top, error } = await admin.storage.from(GUEST_BUCKET).list("", { limit: 100 });
  if (error || !top?.length) return 0;
  const ids = top.map((o) => o.name).filter(isUuid);
  if (!ids.length) return 0;
  const { data: live, error: liveError } = await admin.from("guest_sessions").select("id").in("id", ids);
  if (liveError) return 0;
  const alive = new Set((live ?? []).map((r) => r.id as string));
  let removed = 0;
  for (const id of ids.filter((i) => !alive.has(i)).slice(0, limit)) if (await removeFolder(id)) removed++;
  return removed;
}

/**
 * Cleans up rooms that are over (oldest first) and folders left without a room.
 * Used when a room opens and by the daily maintenance cron.
 */
export async function sweepGuestSessions(limit: number): Promise<{ found: number; purged: number; orphans: number }> {
  const { data, error } = await admin
    .from("guest_sessions")
    .select("id")
    .lt("expires_at", new Date().toISOString())
    .order("expires_at", { ascending: true })
    .limit(limit);
  if (error) {
    console.error("guest: sweep:", error.message);
    return { found: 0, purged: 0, orphans: 0 };
  }
  let purged = 0;
  for (const row of data ?? []) if (await purgeSession(row.id as string)) purged++;
  const orphans = await sweepOrphanFolders(limit).catch(() => 0);
  return { found: data?.length ?? 0, purged, orphans };
}
