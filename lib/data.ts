import { createClient } from "@/lib/supabase/server";
import { reachableFolders } from "@/lib/folders";

type FolderRow = { id: string; parent_id: string | null; name: string; starred?: boolean };

export type FolderItem = { id: string; name: string; starred?: boolean };
export type FileItem = {
  id: string;
  name: string;
  size_bytes: number;
  created_at: string;
  starred?: boolean;
  /** immediate parent folder name ("" = top level); set by the cross-folder views */
  location?: string;
};
export type TrashFolder = { id: string; name: string; deleted_at: string };
export type TrashFile = { id: string; name: string; size_bytes: number; deleted_at: string };

export type Stats = { lectures: number; folders: number; bytes: number; starred: number; quota: number };

/** Per-user storage quota shown on the home screen (display only; enforce it in the upload route). */
export const QUOTA_BYTES = 5 * 1024 ** 3;

/**
 * Upload size cap, shared by the API route (server check) and Explorer
 * (client pre-check). 50 MB is the ceiling for Supabase standard uploads —
 * larger objects would need the resumable (tus) API.
 */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const TRASH_DAYS = 30;

type DB = Awaited<ReturnType<typeof createClient>>;

async function liveFolders(supabase: DB) {
  const { data } = await supabase
    .from("folders")
    .select("id,parent_id,name,starred")
    .is("deleted_at", null)
    .order("name");
  const all: FolderRow[] = reachableFolders(data ?? []);
  return { all, byId: new Map(all.map((f): [string, FolderRow] => [f.id, f])) };
}

type RawFile = {
  id: string;
  name: string;
  size_bytes: number;
  created_at: string;
  starred: boolean;
  folder_id: string | null;
};

export async function loadView(folderId: string | null) {
  const supabase = await createClient();
  const { all } = await liveFolders(supabase);

  const crumbs: { id: string; name: string }[] = [];
  const folder = folderId ? all.find((f) => f.id === folderId) ?? null : null;
  if (folderId) {
    let cur: FolderRow | undefined = folder ?? undefined;
    if (!cur) return null;
    while (cur) {
      crumbs.unshift({ id: cur.id, name: cur.name });
      const pid: string | null = cur.parent_id;
      cur = pid ? all.find((f) => f.id === pid) : undefined;
    }
  }

  const folders: FolderItem[] = all
    .filter((f) => (f.parent_id ?? null) === folderId)
    .map((f) => ({ id: f.id, name: f.name, starred: f.starred }));

  let q = supabase
    .from("files")
    .select("id,name,size_bytes,created_at,starred")
    .is("deleted_at", null)
    .order("name");
  q = folderId ? q.eq("folder_id", folderId) : q.is("folder_id", null);
  const { data: files } = await q;

  return { crumbs, folder, folders, files: (files ?? []) as FileItem[] };
}

/** Home dashboard: stats + the most recent lectures across all folders. */
export async function loadHome() {
  const supabase = await createClient();
  const { all, byId } = await liveFolders(supabase);

  // Includes trashed rows: they still occupy storage until purged.
  const { data } = await supabase
    .from("files")
    .select("id,name,size_bytes,created_at,starred,folder_id,deleted_at")
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as (RawFile & { deleted_at: string | null })[];

  const live = rows.filter((f) => !f.deleted_at && (!f.folder_id || byId.has(f.folder_id)));
  // Exact total from the database (not capped by the API row limit); falls back to the fetched rows.
  const { data: used } = await supabase.rpc("storage_used");
  const stats: Stats = {
    lectures: live.length,
    folders: all.length,
    bytes: typeof used === "number" ? used : rows.reduce((sum, f) => sum + (f.size_bytes || 0), 0),
    starred: live.filter((f) => f.starred).length + all.filter((f) => f.starred).length,
    quota: QUOTA_BYTES,
  };
  const recent: FileItem[] = live.slice(0, 8).map((f) => withLocation(f, byId));
  return { stats, recent };
}

function withLocation(f: RawFile, byId: Map<string, FolderRow>): FileItem {
  return {
    id: f.id,
    name: f.name,
    size_bytes: f.size_bytes,
    created_at: f.created_at,
    starred: f.starred,
    location: f.folder_id ? byId.get(f.folder_id)?.name ?? "" : "",
  };
}

export async function loadRecent() {
  const supabase = await createClient();
  const { byId } = await liveFolders(supabase);
  const { data } = await supabase
    .from("files")
    .select("id,name,size_bytes,created_at,starred,folder_id")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(100);
  const files = ((data ?? []) as RawFile[])
    .filter((f) => !f.folder_id || byId.has(f.folder_id))
    .slice(0, 50)
    .map((f) => withLocation(f, byId));
  return { files };
}

export async function loadStarred() {
  const supabase = await createClient();
  const { all, byId } = await liveFolders(supabase);
  const { data } = await supabase
    .from("files")
    .select("id,name,size_bytes,created_at,starred,folder_id")
    .is("deleted_at", null)
    .eq("starred", true)
    .order("name");
  const files = ((data ?? []) as RawFile[])
    .filter((f) => !f.folder_id || byId.has(f.folder_id))
    .map((f) => withLocation(f, byId));
  const folders: FolderItem[] = all
    .filter((f) => f.starred)
    .map((f) => ({ id: f.id, name: f.name, starred: true }));
  return { folders, files };
}

export async function loadTrash() {
  const supabase = await createClient();
  const since = new Date(Date.now() - TRASH_DAYS * 86_400_000).toISOString();
  const [{ data: fo }, { data: fi }] = await Promise.all([
    supabase.from("folders").select("id,name,deleted_at").not("deleted_at", "is", null).gte("deleted_at", since).order("deleted_at", { ascending: false }),
    supabase.from("files").select("id,name,size_bytes,deleted_at").not("deleted_at", "is", null).gte("deleted_at", since).order("deleted_at", { ascending: false }),
  ]);
  return { folders: (fo ?? []) as TrashFolder[], files: (fi ?? []) as TrashFile[] };
}
