import { createClient } from "@/lib/supabase/server";

type FolderRow = { id: string; parent_id: string | null; name: string };

export type FolderItem = Pick<FolderRow, "id" | "name">;
export type FileItem = {
  id: string;
  name: string;
  size_bytes: number;
  created_at: string;
};

export async function loadView(folderId: string | null) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data } = await supabase
    .from("folders")
    .select("id,parent_id,name")
    .is("deleted_at", null)
    .order("name");
  const all: FolderRow[] = data ?? [];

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

  const folders = all
    .filter((f) => (f.parent_id ?? null) === folderId)
    .map((f) => ({ id: f.id, name: f.name }));

  let q = supabase
    .from("files")
    .select("id,name,size_bytes,created_at")
    .is("deleted_at", null)
    .order("name");
  q = folderId ? q.eq("folder_id", folderId) : q.is("folder_id", null);
  const { data: files } = await q;

  return { email: user?.email ?? "", crumbs, folder, folders, files: files ?? [] };
}
