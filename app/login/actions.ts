"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import type { Dict } from "@/lib/i18n/dictionaries";
import { IDLE_COOKIES } from "@/lib/session-policy";
import { isUuid } from "@/lib/ids";
import { purgeFileIds, purgeFolderTrees, type PurgeResult } from "@/lib/purge";

type Result = { error?: string };

export async function login(formData: FormData): Promise<void> {
  const { t } = await getT();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect(`/login?error=${encodeURIComponent(t.errors.required)}`);
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    let msg = t.errors.invalidCredentials;
    if (error.code !== "invalid_credentials") {
      console.error("login:", error);
      msg = t.errors.generic;
    }
    redirect(`/login?error=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/", "layout");
  redirect("/");
}

export async function logout(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  const jar = await cookies();
  IDLE_COOKIES.forEach((n) => jar.delete(n)); // next login asks again
  revalidatePath("/", "layout");
  redirect("/login");
}

function cleanName(raw: string): string | null {
  const n = raw.trim();
  if (!n || n.length > 200 || /[\/\\]/.test(n)) return null;
  return n;
}

/** Client-safe error: never the raw database message (it can name tables, columns, policies). */
function fail(e: { code?: string; message: string }, t: Dict): Result {
  if (e.code === "23505") return { error: t.errors.nameExists };
  console.error("action failed:", e);
  return { error: t.errors.generic };
}

export async function createFolder(parentId: string | null, rawName: string): Promise<Result> {
  const { t } = await getT();
  const name = cleanName(rawName);
  if (!name) return { error: t.errors.invalidName };
  const supabase = await createClient();

  if (parentId) {
    const { data } = await supabase
      .from("folders")
      .select("id")
      .eq("id", parentId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!data) return { error: t.errors.parentNotFound };
  }

  const { error } = await supabase.from("folders").insert({ name, parent_id: parentId });
  if (error) return fail(error, t);
  revalidatePath("/", "layout");
  return {};
}

export async function renameItem(
  kind: "folder" | "file",
  id: string,
  rawName: string
): Promise<Result> {
  const { t } = await getT();
  let name = cleanName(rawName);
  if (!name) return { error: t.errors.invalidName };
  const supabase = await createClient();

  if (kind === "file") {
    const { data: cur } = await supabase.from("files").select("name").eq("id", id).maybeSingle();
    if (!cur) return { error: t.errors.fileNotFound };
    const ext = cur.name.includes(".") ? "." + cur.name.split(".").pop()!.toLowerCase() : "";
    if (ext && !name.toLowerCase().endsWith(ext)) name += ext;
  }

  const { error } = await supabase
    .from(kind === "folder" ? "folders" : "files")
    .update({ name })
    .eq("id", id);
  if (error) return fail(error, t);
  revalidatePath("/", "layout");
  return {};
}

export async function deleteItem(kind: "folder" | "file", id: string): Promise<Result> {
  const { t } = await getT();
  const supabase = await createClient();
  const { error } = await supabase
    .from(kind === "folder" ? "folders" : "files")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error, t);
  revalidatePath("/", "layout");
  return {};
}

export async function getDownloadUrl(fileId: string): Promise<{ url?: string; error?: string }> {
  const { t } = await getT();
  const supabase = await createClient();
  const { data: f } = await supabase
    .from("files")
    .select("storage_path,name")
    .eq("id", fileId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!f) return { error: t.errors.fileNotFound };

  const { data, error } = await supabase.storage
    .from("lectures")
    .createSignedUrl(f.storage_path, 60, { download: f.name });
  if (error || !data) return { error: t.errors.downloadFailed };
  return { url: data.signedUrl };
}

export async function toggleStar(
  kind: "folder" | "file",
  id: string,
  starred: boolean
): Promise<Result> {
  const { t } = await getT();
  const supabase = await createClient();
  const { error } = await supabase
    .from(kind === "folder" ? "folders" : "files")
    .update({ starred })
    .eq("id", id);
  if (error) return fail(error, t);
  revalidatePath("/", "layout");
  return {};
}

export async function restoreItem(kind: "folder" | "file", id: string): Promise<Result> {
  const { t } = await getT();
  const supabase = await createClient();
  const table = kind === "folder" ? "folders" : "files";
  const patch: { deleted_at: null; parent_id?: null; folder_id?: null } = { deleted_at: null };

  // If the parent folder is still in the trash, restore to the top level instead.
  const { data: cur } = await supabase
    .from(table)
    .select(kind === "folder" ? "parent_id" : "folder_id")
    .eq("id", id)
    .maybeSingle();
  const parentId = cur
    ? ((cur as { parent_id?: string | null; folder_id?: string | null }).parent_id ??
      (cur as { folder_id?: string | null }).folder_id ??
      null)
    : null;
  if (parentId) {
    const { data: parent } = await supabase
      .from("folders")
      .select("id")
      .eq("id", parentId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!parent) {
      if (kind === "folder") patch.parent_id = null;
      else patch.folder_id = null;
    }
  }

  const { error } = await supabase.from(table).update(patch).eq("id", id);
  if (error) return fail(error, t);
  revalidatePath("/", "layout");
  return {};
}

/** "Delete forever" for one trashed item. Runs as the signed-in user: RLS limits it to their own rows. */
export async function purgeItem(kind: "folder" | "file", id: string): Promise<Result> {
  const { t } = await getT();
  if ((kind !== "folder" && kind !== "file") || !isUuid(id)) return { error: t.errors.generic };
  const supabase = await createClient();

  // Only items that are in the trash right now can be purged.
  const { data: row, error } = await supabase
    .from(kind === "folder" ? "folders" : "files")
    .select("id")
    .eq("id", id)
    .not("deleted_at", "is", null)
    .maybeSingle();
  if (error) return fail(error, t);
  if (!row) return { error: kind === "file" ? t.errors.fileNotFound : t.errors.generic };

  const r = kind === "folder" ? await purgeFolderTrees(supabase, [id]) : await purgeFileIds(supabase, [id]);
  revalidatePath("/", "layout");
  if (r.failed) {
    console.error("purgeItem: incomplete", { kind, ...r });
    return { error: t.errors.generic };
  }
  return {};
}

/**
 * "Empty trash": everything with deleted_at set, including items older than
 * TRASH_DAYS that the trash view no longer lists.
 */
export async function emptyTrash(): Promise<Result> {
  const { t } = await getT();
  const supabase = await createClient();
  const total: PurgeResult = { files: 0, folders: 0, failed: 0 };
  const add = (r: PurgeResult) => {
    total.files += r.files;
    total.folders += r.folders;
    total.failed += r.failed;
  };

  for (const table of ["folders", "files"] as const) {
    // Pages of at most 1000 ids (the API row cap); stop when a pass makes no progress.
    for (let pass = 0; pass < 50; pass++) {
      const { data, error } = await supabase
        .from(table)
        .select("id")
        .not("deleted_at", "is", null)
        .order("deleted_at")
        .limit(1000);
      if (error) return fail(error, t);
      const ids = (data ?? []).map((r) => r.id as string);
      if (!ids.length) break;
      const r = table === "folders" ? await purgeFolderTrees(supabase, ids) : await purgeFileIds(supabase, ids);
      add(r);
      if (r.failed || (table === "folders" ? r.folders : r.files) === 0) break;
    }
  }

  revalidatePath("/", "layout");
  if (total.failed) {
    console.error("emptyTrash: incomplete", total);
    return { error: t.errors.generic };
  }
  return {};
}
