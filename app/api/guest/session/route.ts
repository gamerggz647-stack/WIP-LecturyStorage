import { GUEST_MAX_ACTIVE_SESSIONS, GUEST_TTL_SECONDS } from "@/lib/guest";
import { LIMITS, clientIp, ipKey, rateLimit } from "@/lib/rate-limit";
import { bodyOf, guarded, hashToken, json, newCode, newToken, purgeSession, refuse, rpc, sweepGuestSessions } from "@/lib/guest-server";

/**
 * The screen's side of a guest room (no account: the token this returns is the
 * screen's key to its own room).
 *
 *   POST    opens a room for GUEST_TTL_SECONDS            -> { sessionId, code, token, remaining }
 *   PATCH   { locked }  the screen locks / unlocks the room (nobody new may join while it is locked)
 *   DELETE  the screen closes the room now and deletes its files
 */
export async function POST(req: Request) {
  // Nobody is signed in here, so this is limited per IP like the QR login.
  const limit = await rateLimit(`guest:create:${ipKey(clientIp(req))}`, LIMITS.guestCreate.max, LIMITS.guestCreate.windowSeconds);
  if (!limit.ok) return json({ error: "rate_limited" }, 429, { "Retry-After": String(limit.retryAfter) });

  try {
    // Rooms that are over make room for this one (and give their storage back).
    await sweepGuestSessions(3);
    for (let attempt = 0; attempt < 6; attempt++) {
      const token = newToken();
      let r;
      try {
        r = await rpc("guest_create", {
          p_code: newCode(),
          p_token_hash: hashToken(token),
          p_ttl_seconds: GUEST_TTL_SECONDS,
          p_max_active: GUEST_MAX_ACTIVE_SESSIONS,
        });
      } catch (e) {
        if ((e as { code?: string }).code === "23505") continue; // that code is taken: draw another
        throw e;
      }
      if (r.status === "busy") return json({ error: "server_full" }, 503);
      if (r.status !== "ok") return refuse(r);
      return json({ sessionId: r.session_id, code: r.code, token, remaining: r.remaining });
    }
    return json({ error: "server" }, 500);
  } catch (e) {
    console.error("guest create:", e);
    return json({ error: "server" }, 500);
  }
}

export const PATCH = guarded(async ({ req, hash }) => {
  const { locked } = await bodyOf(req);
  if (typeof locked !== "boolean") return json({ error: "bad_request" }, 400);
  const r = await rpc("guest_set_locked", { p_token_hash: hash, p_locked: locked });
  return r.status === "ok" ? json({ ok: true }) : refuse(r);
});

export const DELETE = guarded(async ({ hash }) => {
  const r = await rpc("guest_end", { p_token_hash: hash });
  if (r.status !== "ok") return refuse(r);
  // The room is over for everybody now; take its files away right away.
  await purgeSession(r.session_id as string);
  return json({ ok: true });
});
