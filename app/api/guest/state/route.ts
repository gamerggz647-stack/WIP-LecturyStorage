import type { GuestState } from "@/lib/guest";
import { guarded, json, refuse, rpc, signedUrl } from "@/lib/guest-server";

/**
 * GET — the room as this screen or phone may see it: files, who presents, the
 * time left. The screen polls it; so do the phones.
 *
 * The live presentation carries a signed address of its file for the screen
 * (`?have=<presentation id>` leaves it out for the one the screen already
 * shows) and, with `?url=1`, for the phone that presents (its slide strip).
 * Anyone else never gets the file address or the channel key.
 */
export const GET = guarded(async ({ req, hash }) => {
  const r = await rpc("guest_state", { p_token_hash: hash });
  if (r.status !== "ok") return refuse(r);
  const state = r as unknown as GuestState;

  const p = state.presentation;
  if (p) {
    const params = new URL(req.url).searchParams;
    const wants =
      state.role === "host" ? params.get("have") !== p.id : state.presenter?.mine === true && params.get("url") === "1";
    if (wants) {
      const url = await signedUrl(state.session.id, p.file_id, state.session.remaining + 30);
      if (!url) return json({ error: "storage" }, 500);
      p.url = url;
    }
  }
  return json(state);
});
