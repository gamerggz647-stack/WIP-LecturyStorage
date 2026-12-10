import { createClient } from "@/lib/supabase/server";
import { reachableFolders } from "@/lib/folders";
import { PAGE_SIZE, QUOTA_BYTES, TRASH_DAYS } from "@/lib/limits";

// Server-only data access. Client components must import only TYPES from here
// (`import type`): this module builds a Supabase client via next/headers, and
// a value import from a client component drags that API into the browser
// bundle, which fails the Next.js build. Shared upload constants live in
// lib/limits.ts.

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

type DB = Awaited<ReturnType<typeof createClient>>;

async function liveFolders(supabase: DB) {
  // Explicit cap: the Supabase API returns at most 1000 rows per request
  // anyway, so make the limit visible here instead of silent.
  const { data } = await supabase
    .from("folders")
    .select("id,parent_id,name,starred")
    .is("deleted_at", null)
    .order("name")
    .limit(1000);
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

export async function loadView(folderId: string | null, limit = PAGE_SIZE) {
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
    .order("name")
    .order("id") // stable order across pages
    .limit(limit + 1); // one extra row tells whether there is more
  q = folderId ? q.eq("folder_id", folderId) : q.is("folder_id", null);
  const { data } = await q;
  const rows = (data ?? []) as FileItem[];

  return { crumbs, folder, folders, files: rows.slice(0, limit), hasMore: rows.length > limit };
}

type HomeStatsRow = { lectures: number | string; folders: number | string; starred: number | string };

/** Home dashboard: stats + the most recent lectures across all folders. */
export async function loadHome() {
  const supabase = await createClient();
  const [{ all, byId }, statsRes, usedRes, recentRes] = await Promise.all([
    liveFolders(supabase),
    // Counts computed in the database (sql/006 `home_stats`, runs under RLS).
    supabase.rpc("home_stats"),
    // Exact total including trashed rows: they occupy storage until purged.
    supabase.rpc("storage_used"),
    supabase
      .from("files")
      .select("id,name,size_bytes,created_at,starred,folder_id")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const recent: FileItem[] = ((recentRes.data ?? []) as RawFile[])
    .filter((f) => !f.folder_id || byId.has(f.folder_id))
    .slice(0, 8)
    .map((f) => withLocation(f, byId));

  const used = usedRes.data;
  const row = (Array.isArray(statsRes.data) ? statsRes.data[0] : statsRes.data) as HomeStatsRow | null | undefined;
  if (!statsRes.error && row && typeof used === "number") {
    const stats: Stats = {
      lectures: Number(row.lectures) || 0,
      folders: Number(row.folders) || 0,
      bytes: used,
      starred: Number(row.starred) || 0,
      quota: QUOTA_BYTES,
    };
    return { stats, recent };
  }

  // Fallback (sql/006 not applied yet, or an RPC failed): the old full scan,
  // so the dashboard never breaks.
  if (statsRes.error) console.error("loadHome: home_stats failed, using full scan:", statsRes.error.message);
  const { data } = await supabase
    .from("files")
    .select("id,size_bytes,starred,folder_id,deleted_at");
  const rows = (data ?? []) as { id: string; size_bytes: number; starred: boolean; folder_id: string | null; deleted_at: string | null }[];
  const live = rows.filter((f) => !f.deleted_at && (!f.folder_id || byId.has(f.folder_id)));
  const stats: Stats = {
    lectures: live.length,
    folders: all.length,
    bytes: typeof used === "number" ? used : rows.reduce((sum, f) => sum + (f.size_bytes || 0), 0),
    starred: live.filter((f) => f.starred).length + all.filter((f) => f.starred).length,
    quota: QUOTA_BYTES,
  };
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

export async function loadStarred(limit = PAGE_SIZE) {
  const supabase = await createClient();
  const { all, byId } = await liveFolders(supabase);
  const { data } = await supabase
    .from("files")
    .select("id,name,size_bytes,created_at,starred,folder_id")
    .is("deleted_at", null)
    .eq("starred", true)
    .order("name")
    .order("id") // stable order across pages
    .limit(limit + 1); // one extra row tells whether there is more
  const rows = (data ?? []) as RawFile[];
  const files = rows
    .slice(0, limit)
    .filter((f) => !f.folder_id || byId.has(f.folder_id))
    .map((f) => withLocation(f, byId));
  const folders: FolderItem[] = all
    .filter((f) => f.starred)
    .map((f) => ({ id: f.id, name: f.name, starred: true }));
  return { folders, files, hasMore: rows.length > limit };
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
