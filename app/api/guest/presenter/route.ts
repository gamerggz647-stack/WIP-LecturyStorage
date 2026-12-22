import { GUEST_LEASE_SECONDS } from "@/lib/guest";
import { bodyOf, guarded, json, refuse, rpc } from "@/lib/guest-server";

/**
 * POST { page?, end? } — what the presenting phone tells the room.
 *
 *   {}            "I am still here": renews the lock (every GUEST_PING_MS)
 *   { page }      the slide it is on (also a renewal); the screen resumes there after a reload
 *   { end: true } ends the presentation and frees the lock. The screen may do this too (a stuck presenter).
 *
 * 409 "not_presenter": the lock is not this phone's any more (it ended, ran
 * out because the phone stopped answering, or the screen ended it).
 */
export const POST = guarded(async ({ req, hash }) => {
  const { page, end } = await bodyOf(req);
  const r =
    end === true
      ? await rpc("guest_release", { p_token_hash: hash })
      : await rpc("guest_ping", {
          p_token_hash: hash,
          p_page: typeof page === "number" && Number.isInteger(page) ? page : null,
          p_lease_seconds: GUEST_LEASE_SECONDS,
        });
  return r.status === "ok" ? json({ ok: true }) : refuse(r);
});
