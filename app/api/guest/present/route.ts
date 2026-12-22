import { isUuid } from "@/lib/ids";
import { GUEST_LEASE_SECONDS } from "@/lib/guest";
import { bodyOf, guarded, json, newChannelKey, refuse, rpc } from "@/lib/guest-server";

/**
 * POST { fileId } — a phone takes the screen to present one file of the pool.
 *
 * One presenter at a time: while another phone presents (and keeps answering),
 * this is a 409 "busy" naming that phone. The reply carries the channel key
 * only this phone and the screen know; whoever has it can steer the screen, so
 * it changes with every presentation.
 */
export const POST = guarded(async ({ req, hash }) => {
  const { fileId } = await bodyOf(req);
  if (!isUuid(fileId)) return json({ error: "bad_request" }, 400);
  const channelKey = newChannelKey();
  const r = await rpc("guest_present", {
    p_token_hash: hash,
    p_file: fileId,
    p_channel_key: channelKey,
    p_lease_seconds: GUEST_LEASE_SECONDS,
  });
  if (r.status !== "ok") return refuse(r);
  return json({ presentationId: r.presentation_id, channelKey });
});
