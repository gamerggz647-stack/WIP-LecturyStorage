import { isUuid } from "@/lib/ids";
import { GUEST_MAX_FILE_BYTES, GUEST_MAX_SESSION_BYTES } from "@/lib/guest";
import { sniffMatches } from "@/lib/limits";
import { bodyOf, guarded, inspectObject, json, refuse, removeObject, rpc } from "@/lib/guest-server";

/**
 * POST { fileId } — step 2 of sending a PDF: the phone says the upload is done.
 * The server looks at the stored object itself (it exists, its real size, and
 * it starts with "%PDF-"): the browser's word for any of that is worth nothing.
 * Only then does the file join the pool; otherwise it is thrown away.
 */
export const POST = guarded(async ({ req, hash }) => {
  const { fileId } = await bodyOf(req);
  if (!isUuid(fileId)) return json({ error: "bad_request" }, 400);

  const pending = await rpc("guest_pending_file", { p_token_hash: hash, p_file: fileId });
  if (pending.status !== "ok") return refuse(pending);
  const path = pending.path as string;

  const discard = async () => {
    await rpc("guest_delete_file", { p_token_hash: hash, p_file: fileId }).catch(() => {});
    await removeObject(path);
  };

  const found = await inspectObject(path);
  if (!found) {
    await discard();
    return json({ error: "missing" }, 400);
  }
  if (found.size < 1 || found.size > GUEST_MAX_FILE_BYTES) {
    await discard();
    return json({ error: "too_big" }, 413);
  }
  if (!sniffMatches("pdf", found.head)) {
    await discard();
    return json({ error: "not_pdf" }, 415);
  }

  const done = await rpc("guest_commit_file", {
    p_token_hash: hash,
    p_file: fileId,
    p_size: found.size,
    p_max_file_bytes: GUEST_MAX_FILE_BYTES,
    p_max_session_bytes: GUEST_MAX_SESSION_BYTES,
  });
  if (done.status !== "ok") {
    await discard();
    return refuse(done);
  }
  return json({ ok: true });
});

/** DELETE { fileId } — a phone removes its own file; the screen may remove any (not the one being presented). */
export const DELETE = guarded(async ({ req, hash }) => {
  const { fileId } = await bodyOf(req);
  if (!isUuid(fileId)) return json({ error: "bad_request" }, 400);
  const r = await rpc("guest_delete_file", { p_token_hash: hash, p_file: fileId });
  if (r.status !== "ok") return refuse(r);
  await removeObject(r.path as string);
  return json({ ok: true });
});
