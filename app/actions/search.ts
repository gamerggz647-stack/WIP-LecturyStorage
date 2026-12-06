"use server";

import { createClient } from "@/lib/supabase/server";
import { reachableFolders } from "@/lib/folders";

type FolderRow = { id: string; parent_id: string | null; name: string };

export type SearchFolder = { id: string; name: string; path: string };
export type SearchFile = {
  id: string;
  name: string;
  size_bytes: number;
  created_at: string;
  folder_id: string | null;
  path: string;
};
export type SearchResult = { folders: SearchFolder[]; files: SearchFile[] };

const LIMIT = 50;
const EMPTY: SearchResult = { folders: [], files: [] };

/**
 * Read-only search across ALL folders and files (not only the current view).
 * Uses the same tables and the same signed-in Supabase client as loadView,
 * so access rules are unchanged. `path` is the parent-folder trail of a hit
 * ("" = top level).
 */
export async function searchItems(raw: string): Promise<SearchResult> {
  const q = String(raw ?? "").trim().slice(0, 100);
  if (!q) return EMPTY;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return EMPTY;

  const { data: folderRows } = await supabase
    .from("folders")
    .select("id,parent_id,name")
    .is("deleted_at", null)
    .order("name");
  const all: FolderRow[] = reachableFolders(folderRows ?? []);
  const byId = new Map<string, FolderRow>(all.map((f): [string, FolderRow] => [f.id, f]));

  const pathOf = (id: string | null) => {
    const parts: string[] = [];
    let cur = id ? byId.get(id) : undefined;
    for (let guard = 0; cur && guard < 50; guard++) {
      parts.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return parts.join(" / ");
  };

  const needle = q.toLocaleLowerCase();
  const folders = all
    .filter((f) => f.name.toLocaleLowerCase().includes(needle))
    .slice(0, LIMIT)
    .map((f) => ({ id: f.id, name: f.name, path: pathOf(f.parent_id) }));

  // Escape LIKE wildcards so "%" and "_" in the query match literally.
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const { data: fileRows } = await supabase
    .from("files")
    .select("id,name,size_bytes,created_at,folder_id")
    .is("deleted_at", null)
    .ilike("name", pattern)
    .order("name")
    .limit(LIMIT);

  const files: SearchFile[] = (fileRows ?? [])
    // hide files whose folder is in the trash (loadView never shows them either)
    .filter((f: { folder_id: string | null }) => !f.folder_id || byId.has(f.folder_id))
    .map((f: Omit<SearchFile, "path">) => ({ ...f, path: pathOf(f.folder_id) }));

  return { folders, files };
}
