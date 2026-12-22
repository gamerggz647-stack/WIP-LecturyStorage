import { GUEST_MAX_GUESTS, normalizeCode } from "@/lib/guest";
import { LIMITS, clientIp, ipKey, rateLimit } from "@/lib/rate-limit";
import { bodyOf, hashToken, json, newToken, refuse, rpc } from "@/lib/guest-server";

/**
 * POST { code } — a phone joins a room. No account; the token this returns is
 * the phone's key to that room.
 *
 * Codes are 31^6 (about 887 million) combinations and only a few rooms exist at
 * a time, and the attempts are limited per IP, so guessing a room is not
 * practical. The limit is generous: a whole class joins from one campus address.
 */
export async function POST(req: Request) {
  const limit = await rateLimit(`guest:join:${ipKey(clientIp(req))}`, LIMITS.guestJoin.max, LIMITS.guestJoin.windowSeconds);
  if (!limit.ok) return json({ error: "rate_limited" }, 429, { "Retry-After": String(limit.retryAfter) });

  const code = normalizeCode((await bodyOf(req)).code);
  if (!code) return json({ error: "bad_code" }, 400);

  try {
    const token = newToken();
    const r = await rpc("guest_join", { p_code: code, p_token_hash: hashToken(token), p_max_guests: GUEST_MAX_GUESTS });
    if (r.status !== "ok") return refuse(r);
    return json({ sessionId: r.session_id, token, n: r.n });
  } catch (e) {
    console.error("guest join:", e);
    return json({ error: "server" }, 500);
  }
}
