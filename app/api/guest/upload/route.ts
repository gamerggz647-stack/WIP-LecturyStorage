import { admin } from "@/lib/supabase/admin";
import {
  GUEST_BUCKET,
  GUEST_MAX_FILES,
  GUEST_MAX_FILES_PER_GUEST,
  GUEST_MAX_FILE_BYTES,
  GUEST_MAX_SESSION_BYTES,
  GUEST_MAX_TOTAL_BYTES,
  GUEST_PENDING_MINUTES,
  cleanFileName,
} from "@/lib/guest";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { bodyOf, guarded, json, refuse, removeObject, rpc } from "@/lib/guest-server";

/**
 * POST { name, size } — step 1 of sending a PDF: reserve a place in the room's
 * pool (the database checks every limit; an unfinished upload counts as the
 * biggest file allowed, whatever size the phone declares) and get a one-time
 * address to upload to. The phone uploads straight to Storage (a PDF is larger than a serverless
 * request body may be), then calls POST /api/guest/files to finish.
 */
export const POST = guarded(async ({ req, hash }) => {
  const body = await bodyOf(req);
  const size = body.size;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1) return json({ error: "bad_size" }, 400);
  if (size > GUEST_MAX_FILE_BYTES) return json({ error: "too_big" }, 413);

  const limit = await rateLimit(`guest:upload:${hash.slice(0, 24)}`, LIMITS.guestUpload.max, LIMITS.guestUpload.windowSeconds);
  if (!limit.ok) return json({ error: "rate_limited" }, 429, { "Retry-After": String(limit.retryAfter) });

  // Uploads that never finished give their place (and any object they left) back first.
  const stale = await rpc("guest_sweep_pending", { p_token_hash: hash, p_minutes: GUEST_PENDING_MINUTES });
  if (stale.status !== "ok") return refuse(stale);
  for (const path of (stale.paths as string[] | undefined) ?? []) await removeObject(path);

  const r = await rpc("guest_reserve_file", {
    p_token_hash: hash,
    p_name: cleanFileName(body.name),
    p_size: size,
    p_max_files: GUEST_MAX_FILES,
    p_max_per_guest: GUEST_MAX_FILES_PER_GUEST,
    p_max_file_bytes: GUEST_MAX_FILE_BYTES,
    p_max_session_bytes: GUEST_MAX_SESSION_BYTES,
    p_max_total_bytes: GUEST_MAX_TOTAL_BYTES,
  });
  if (r.status !== "ok") return refuse(r);

  const fileId = r.file_id as string;
  const path = r.path as string;
  const { data, error } = await admin.storage.from(GUEST_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error("guest upload: signed upload url:", error?.message);
    await rpc("guest_delete_file", { p_token_hash: hash, p_file: fileId }).catch(() => {}); // give the place back
    return json({ error: "storage" }, 500);
  }
  return json({ fileId, path, token: data.token });
});
