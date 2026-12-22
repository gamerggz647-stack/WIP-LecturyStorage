import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { purgeFileIds, purgeFolderTrees } from "@/lib/purge";
import { TRASH_DAYS } from "@/lib/limits";
import { sweepGuestSessions } from "@/lib/guest-server";

/**
 * Daily maintenance (vercel.json cron). Authenticates itself with
 * `Authorization: Bearer $CRON_SECRET` (the proxy matcher skips /api/cron).
 *
 *   1. trashed files older than TRASH_DAYS      -> purged (object + row)
 *   2. trashed folders older than TRASH_DAYS    -> whole trees purged
 *   3. storage objects with no files row (24 h+) -> removed
 *   4. expired qr_logins / rate_limits / control_sessions rows -> deleted
 *   5. guest rooms that are over (guest_sessions)  -> their objects, then their rows;
 *      bucket folders left without a room -> deleted
 *      (rooms are also cleaned when a new one opens and when a screen closes its room)
 *
 * `?dry=1` only counts. The reply holds counts only: no paths, emails or secrets.
 */

const BUDGET_MS = 45_000; // vercel.json allows 60 s
const CLEANUP_RESERVE_MS = 7_000; // phase 4 is a few cheap statements: run it even after the budget
const FILE_BATCH = 200;
const FOLDER_BATCH = 50;
const ORPHAN_PAGE = 200;
const ORPHAN_REMOVE_BATCH = 100;
/** Caps the damage of a wrong orphan verdict in one run; check the dry run first. */
const ORPHAN_MAX_PER_RUN = 1000;
const DAY_MS = 86_400_000;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed
  const got = req.headers.get("authorization") ?? "";
  // Hash both sides: equal lengths for timingSafeEqual and no length leak.
  const a = createHash("sha256").update(got).digest();
  const b = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const dryRun = new URL(req.url).searchParams.get("dry") === "1";
  const started = Date.now();
  const deadline = started + BUDGET_MS;
  const outOfTime = () => Date.now() > deadline;
  const trashCutoff = new Date(started - TRASH_DAYS * DAY_MS).toISOString();

  const errors: string[] = []; // phase labels only
  let hitBudget = false;
  const trashedFiles = { found: 0, purged: 0, failed: 0 };
  const trashedFolders = { found: 0, purgedFolders: 0, purgedFiles: 0, failed: 0 };
  const orphans: { found: number; more: boolean; removed: number; skipped?: string } = {
    found: 0,
    more: false,
    removed: 0,
  };
  const cleanup = { qrLogins: 0, rateLimits: 0, controlSessions: 0 };
  const guest = { found: 0, purged: 0, orphans: 0 };

  // ---- 1) trashed files past retention
  {
    const { count, error } = await admin
      .from("files")
      .select("id", { count: "exact", head: true })
      .not("deleted_at", "is", null)
      .lt("deleted_at", trashCutoff);
    if (error) errors.push("files.count");
    else trashedFiles.found = count ?? 0;
  }
  while (!dryRun && trashedFiles.found > 0) {
    if (outOfTime()) {
      hitBudget = true;
      break;
    }
    const { data, error } = await admin
      .from("files")
      .select("id")
      .not("deleted_at", "is", null)
      .lt("deleted_at", trashCutoff)
      .order("deleted_at")
      .limit(FILE_BATCH);
    if (error) {
      errors.push("files.load");
      break;
    }
    const ids = (data ?? []).map((r) => r.id as string);
    if (!ids.length) break;
    const r = await purgeFileIds(admin, ids, { deadline });
    trashedFiles.purged += r.files;
    trashedFiles.failed += r.failed;
    if (r.incomplete) hitBudget = true;
    // Any failure: stop here (it is usually systemic) instead of re-trying the same rows.
    if (r.incomplete || r.failed || r.files === 0 || ids.length < FILE_BATCH) break;
  }

  // ---- 2) trashed folders past retention (whole trees)
  {
    const { count, error } = await admin
      .from("folders")
      .select("id", { count: "exact", head: true })
      .not("deleted_at", "is", null)
      .lt("deleted_at", trashCutoff);
    if (error) errors.push("folders.count");
    else trashedFolders.found = count ?? 0;
  }
  while (!dryRun && trashedFolders.found > 0) {
    if (outOfTime()) {
      hitBudget = true;
      break;
    }
    const { data, error } = await admin
      .from("folders")
      .select("id")
      .not("deleted_at", "is", null)
      .lt("deleted_at", trashCutoff)
      .order("deleted_at")
      .limit(FOLDER_BATCH);
    if (error) {
      errors.push("folders.load");
      break;
    }
    const ids = (data ?? []).map((r) => r.id as string);
    if (!ids.length) break;
    const r = await purgeFolderTrees(admin, ids, { deadline });
    trashedFolders.purgedFolders += r.folders;
    trashedFolders.purgedFiles += r.files;
    trashedFolders.failed += r.failed;
    if (r.incomplete) hitBudget = true;
    if (r.incomplete || r.failed || r.folders === 0 || ids.length < FOLDER_BATCH) break;
  }

  // ---- 3) orphan objects (no files row, older than 24 h)
  orphanLoop: while (true) {
    if (outOfTime()) {
      hitBudget = true;
      break;
    }
    const { data, error } = await admin.rpc("find_orphan_objects", { p_min_age: "24 hours", p_limit: ORPHAN_PAGE });
    if (error) {
      // PGRST202: function not found (sql/006 not applied yet)
      orphans.skipped = error.code === "PGRST202" ? "find_orphan_objects missing" : "find_orphan_objects failed";
      console.error("cron: find_orphan_objects:", error.message);
      break;
    }
    const names = ((data ?? []) as { name: string | null }[])
      .map((r) => r.name)
      .filter((n): n is string => !!n);
    if (!names.length) break;
    if (dryRun) {
      orphans.found = names.length;
      orphans.more = names.length === ORPHAN_PAGE;
      break;
    }
    if (orphans.removed + names.length > ORPHAN_MAX_PER_RUN) {
      orphans.more = true;
      orphans.skipped = "per-run cap reached";
      break;
    }
    orphans.found += names.length;
    let removedNow = 0;
    for (const batch of chunks(names, ORPHAN_REMOVE_BATCH)) {
      const { data: gone, error: rmErr } = await admin.storage.from("lectures").remove(batch);
      if (rmErr) {
        errors.push("orphans.remove");
        console.error("cron: orphan remove:", rmErr.message);
        break orphanLoop;
      }
      removedNow += gone?.length ?? 0;
    }
    orphans.removed += removedNow;
    if (removedNow === 0 || names.length < ORPHAN_PAGE) break;
  }

  // ---- 4) expired bookkeeping rows
  const sweep = async (label: string, table: string, column: string, before: string): Promise<number> => {
    if (Date.now() > deadline + CLEANUP_RESERVE_MS) {
      hitBudget = true;
      return 0;
    }
    const q = dryRun
      ? admin.from(table).select("*", { count: "exact", head: true }).lt(column, before)
      : admin.from(table).delete({ count: "exact" }).lt(column, before);
    const { count, error } = await q;
    if (error) {
      errors.push(label);
      console.error(`cron: ${label}:`, error.message);
      return 0;
    }
    return count ?? 0;
  };
  const now = Date.now();
  cleanup.qrLogins = await sweep("cleanup.qr_logins", "qr_logins", "expires_at", new Date(now - DAY_MS).toISOString());
  cleanup.rateLimits = await sweep("cleanup.rate_limits", "rate_limits", "window_start", new Date(now - DAY_MS).toISOString());
  cleanup.controlSessions = await sweep(
    "cleanup.control_sessions",
    "control_sessions",
    "expires_at",
    new Date(now - 7 * DAY_MS).toISOString(),
  );

  // ---- 5) guest rooms that are over
  if (dryRun) {
    const { count, error } = await admin
      .from("guest_sessions")
      .select("id", { count: "exact", head: true })
      .lt("expires_at", new Date().toISOString());
    if (error) errors.push("guest.count");
    else guest.found = count ?? 0;
  } else if (Date.now() <= deadline + CLEANUP_RESERVE_MS) {
    Object.assign(guest, await sweepGuestSessions(50));
  } else {
    hitBudget = true;
  }

  return NextResponse.json({
    ok: errors.length === 0,
    dryRun,
    trashDays: TRASH_DAYS,
    trashedFiles,
    trashedFolders,
    orphans,
    cleanup,
    guest,
    errors,
    hitBudget,
    elapsedMs: Date.now() - started,
  });
}
