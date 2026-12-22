/**
 * Browser side of guest mode: who this browser is, the calls to /api/guest,
 * and the polling of the room's state. Used by components/GuestScreen and
 * components/GuestPhone.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { GUEST_POLL_MS, type GuestState } from "@/lib/guest";
import type { Dict } from "@/lib/i18n/dictionaries";

const KEY = "follium.guest.v1";

/** A screen's or a phone's key to its room. Kept in this browser (localStorage), so a reload does not lose the room. */
export type GuestIdentity = { role: "host" | "guest"; token: string; sessionId: string; code: string };

export function loadIdentity(): GuestIdentity | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const o = v as Partial<GuestIdentity> | null;
    return o && (o.role === "host" || o.role === "guest") && typeof o.token === "string" && typeof o.sessionId === "string" && typeof o.code === "string"
      ? (o as GuestIdentity)
      : null;
  } catch {
    return null;
  }
}

export function saveIdentity(id: GuestIdentity) {
  try {
    localStorage.setItem(KEY, JSON.stringify(id));
  } catch {
    /* private mode: the room works until the tab is closed */
  }
}

export function clearIdentity() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

export type ApiResult<T> = { ok: boolean; status: number; data: Partial<T> & { error?: string; [key: string]: unknown } };

/** One call to /api/guest/<path>. Never throws: a network failure is { ok: false, status: 0, data.error: "network" }. */
export async function guestApi<T = Record<string, unknown>>(
  path: string,
  opts: { token?: string; method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const hasBody = opts.body !== undefined;
  try {
    const res = await fetch(`/api/guest/${path}`, {
      method: opts.method ?? (hasBody ? "POST" : "GET"),
      headers: {
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      },
      body: hasBody ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });
    const data: unknown = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data: data && typeof data === "object" ? (data as ApiResult<T>["data"]) : {} };
  } catch {
    return { ok: false, status: 0, data: { error: "network" } as ApiResult<T>["data"] };
  }
}

/** "Phone {n}" and friends: fills {name} placeholders of a dictionary text. */
export function fill(text: string, vars: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole));
}

/** The words for an error code of the guest API (see t.guest.errors); unknown codes get the general one. */
export function errorText(t: Dict, code: unknown, vars: Record<string, string | number> = {}): string {
  const table = t.guest.errors as Record<string, string>;
  if (code === "network") return t.common.network;
  return fill(typeof code === "string" && table[code] ? table[code] : t.guest.errors.failed, vars);
}

export type PollError = "expired" | "unauthorized" | "network" | null;

/**
 * The room's state, asked for every GUEST_POLL_MS, at once when the tab comes
 * back to the front and whenever `refresh()` is called (after something this
 * browser did). `query` adds to the request (e.g. "?have=<id>").
 *
 * A closed room ("expired") or an unknown token ("unauthorized") stops the
 * polling; a network failure keeps the last state and tries again.
 */
export function useGuestState(identity: GuestIdentity | null, query: () => string = () => "") {
  const [state, setState] = useState<GuestState | null>(null);
  const [error, setError] = useState<PollError>(null);
  const kick = useRef<() => void>(() => {});
  const queryRef = useRef(query);
  useEffect(() => {
    queryRef.current = query;
  });
  const token = identity?.token ?? null;

  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let busy = false;
    let again = false; // something asked for a refresh while a request was on its way
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (stopped) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      clearTimeout(timer);
      const r = await guestApi<GuestState>(`state${queryRef.current()}`, { token });
      busy = false;
      if (stopped) return;
      if (r.ok && r.data.status === "ok") {
        setState(r.data as GuestState);
        setError(null);
      } else if (r.status === 410) {
        setError("expired");
        return;
      } else if (r.status === 401) {
        setError("unauthorized");
        return;
      } else {
        setError("network");
      }
      if (again) {
        again = false;
        void tick();
        return;
      }
      timer = setTimeout(tick, GUEST_POLL_MS);
    };

    kick.current = () => void tick();
    void tick();
    const onVisible = () => {
      if (document.visibilityState === "visible") kick.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      kick.current = () => {};
    };
  }, [token]);

  // Stable: it is a dependency of effects (the presenter's heartbeat) that must not restart on every poll.
  const refresh = useCallback(() => kick.current(), []);
  return { state: token ? state : null, error: token ? error : null, refresh };
}

/** Seconds left until `remaining` (as the server counted it when the state arrived) runs out; ticks every second. */
export function useCountdown(remaining: number | null): number | null {
  const [left, setLeft] = useState<number | null>(remaining);
  useEffect(() => {
    if (remaining === null) return;
    const deadline = Date.now() + remaining * 1000;
    const tick = () => setLeft(Math.max(0, Math.round((deadline - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [remaining]);
  return remaining === null ? null : left;
}
