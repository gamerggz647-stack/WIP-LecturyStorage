/**
 * Permanent deletion of trashed files and folder trees. Server-only.
 *
 * Generic over the Supabase client: the signed-in user's client (RLS limits
 * it to their own rows and objects) for "Delete forever" / "Empty trash", or
 * the service-role `admin` client for the maintenance cron.
 *
 * Order matters: SQL cannot delete storage objects (storage.protect_delete),
 * so objects are removed through the Storage API FIRST and a `files` row is
 * deleted only after its object is gone. If the Storage call fails, the rows
 * stay (counted as `failed`) and a later run retries them. A missing object
 * is not an error.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type PurgeResult = {
  files: number;
  folders: number;
  failed: number;
  /** stopped early because `deadline` passed; the rest is left for a later run */
  incomplete?: boolean;
};

export type PurgeOptions = {
  /** epoch ms; stop starting new batches after this */
  deadline?: number;
};

const BATCH = 100;
/** PostgREST caps a response at 1000 rows by default. */
const PAGE = 1000;

const BUCKET = "lectures";

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const pastDeadline = (opts?: PurgeOptions) => opts?.deadline !== undefined && Date.now() > opts.deadline;

export async function purgeFileIds(db: SupabaseClient, ids: string[], opts?: PurgeOptions): Promise<PurgeResult> {
  const out: PurgeResult = { files: 0, folders: 0, failed: 0 };

  for (const batch of chunks([...new Set(ids)], BATCH)) {
    if (pastDeadline(opts)) {
      out.incomplete = true;
      break;
    }

    const { data: rows, error: loadErr } = await db.from("files").select("id,storage_path").in("id", batch);
    if (loadErr) {
      console.error("purge: load files failed:", loadErr.message);
      out.failed += batch.length;
      continue;
    }
    if (!rows?.length) continue;
    const rowIds = rows.map((r) => r.id as string);

    // Sessions reference the file (FK without a guaranteed cascade): remove them first.
    const { error: sessErr } = await db.from("control_sessions").delete().in("file_id", rowIds);
    if (sessErr) {
      console.error("purge: delete control_sessions failed:", sessErr.message);
      out.failed += rows.length;
      continue;
    }
    // A session that is still there (e.g. a missing delete policy) would make
    // the row delete fail AFTER its object is gone. Stop before touching storage.
    const { count: left, error: leftErr } = await db
      .from("control_sessions")
      .select("id", { count: "exact", head: true })
      .in("file_id", rowIds);
    if (leftErr || (left ?? 0) > 0) {
      console.error("purge: control_sessions still reference these files; skipping batch");
      out.failed += rows.length;
      continue;
    }

    const paths = rows.map((r) => r.storage_path as string | null).filter((p): p is string => !!p);
    if (paths.length) {
      const { error: rmErr } = await db.storage.from(BUCKET).remove(paths);
      if (rmErr) {
        console.error("purge: storage remove failed:", rmErr.message);
        out.failed += rows.length; // rows kept: retried by a later run
        continue;
      }
    }

    const { error: delErr, count } = await db.from("files").delete({ count: "exact" }).in("id", rowIds);
    if (delErr) {
      console.error("purge: delete files failed:", delErr.message);
      out.failed += rows.length;
      continue;
    }
    out.files += count ?? rows.length;
  }

  return out;
}

type FolderNode = { id: string; parent_id: string | null };

/** Every folder in the given trees (roots included, any deleted_at). */
async function collectTrees(db: SupabaseClient, rootIds: string[]): Promise<Map<string, FolderNode> | null> {
  const nodes = new Map<string, FolderNode>();

  for (const batch of chunks([...new Set(rootIds)], BATCH)) {
    const { data, error } = await db.from("folders").select("id,parent_id").in("id", batch);
    if (error) {
      console.error("purge: load folders failed:", error.message);
      return null;
    }
    for (const f of (data ?? []) as FolderNode[]) nodes.set(f.id, f);
  }

  // Breadth-first: children of a trashed folder are not marked themselves.
  let frontier = [...nodes.keys()];
  while (frontier.length) {
    const next: string[] = [];
    for (const batch of chunks(frontier, BATCH)) {
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from("folders")
          .select("id,parent_id")
          .in("parent_id", batch)
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) {
          console.error("purge: load subfolders failed:", error.message);
          return null;
        }
        for (const f of (data ?? []) as FolderNode[]) {
          if (nodes.has(f.id)) continue; // cycles / overlapping roots
          nodes.set(f.id, f);
          next.push(f.id);
        }
        if (!data || data.length < PAGE) break;
      }
    }
    frontier = next;
  }
  return nodes;
}

async function fileIdsIn(db: SupabaseClient, folderIds: string[]): Promise<string[] | null> {
  const ids: string[] = [];
  for (const batch of chunks(folderIds, BATCH)) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from("files")
        .select("id")
        .in("folder_id", batch)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) {
        console.error("purge: load folder files failed:", error.message);
        return null;
      }
      for (const f of data ?? []) ids.push(f.id as string);
      if (!data || data.length < PAGE) break;
    }
  }
  return ids;
}

/**
 * Deletes whole folder trees: every descendant folder (trashed or not — a
 * trashed folder hides its content and its deletion is final), all files in
 * them, then the folders themselves, deepest first (no reliance on FK cascade).
 */
export async function purgeFolderTrees(db: SupabaseClient, rootIds: string[], opts?: PurgeOptions): Promise<PurgeResult> {
  const out: PurgeResult = { files: 0, folders: 0, failed: 0 };
  if (!rootIds.length) return out;

  const nodes = await collectTrees(db, rootIds);
  if (!nodes) return { ...out, failed: rootIds.length };
  if (!nodes.size) return out;
  const folderIds = [...nodes.keys()];

  const fileIds = await fileIdsIn(db, folderIds);
  if (!fileIds) return { ...out, failed: folderIds.length };

  const files = await purgeFileIds(db, fileIds, opts);
  out.files = files.files;
  out.failed = files.failed;
  out.incomplete = files.incomplete;
  if (files.failed || files.incomplete) {
    // Keep the folders while any of their files remain: deleting them could
    // cascade-delete those rows (leaving orphaned objects) or detach them.
    out.failed += folderIds.length;
    return out;
  }

  // Double-check nothing new landed in the tree meanwhile.
  const rest = await fileIdsIn(db, folderIds);
  if (!rest || rest.length) {
    out.failed += folderIds.length;
    return out;
  }

  // Depth inside the collected set; delete the deepest level first.
  const depth = new Map<string, number>();
  const depthOf = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    let d = 0;
    const seen = new Set<string>([id]);
    let cur = nodes.get(id);
    while (cur?.parent_id && nodes.has(cur.parent_id) && !seen.has(cur.parent_id)) {
      seen.add(cur.parent_id);
      d++;
      cur = nodes.get(cur.parent_id);
    }
    depth.set(id, d);
    return d;
  };
  const levels = new Map<number, string[]>();
  for (const id of folderIds) {
    const d = depthOf(id);
    levels.set(d, [...(levels.get(d) ?? []), id]);
  }

  for (const d of [...levels.keys()].sort((a, b) => b - a)) {
    for (const batch of chunks(levels.get(d)!, BATCH)) {
      const { error, count } = await db.from("folders").delete({ count: "exact" }).in("id", batch);
      if (error) {
        console.error("purge: delete folders failed:", error.message);
        out.failed += batch.length;
        return out; // parents of a folder that could not be deleted must stay too
      }
      out.folders += count ?? batch.length;
    }
  }
  return out;
}
