"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

type Result = { error?: string };

export async function login(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect("/login?error=Email%20and%20password%20are%20required");
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect(`/login?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/", "layout");
  redirect("/");
}

export async function logout(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}

function cleanName(raw: string): string | null {
  const n = raw.trim();
  if (!n || n.length > 200 || /[\/\\]/.test(n)) return null;
  return n;
}

function fail(e: { code?: string; message: string }): Result {
  return {
    error: e.code === "23505" ? "That name already exists here." : e.message,
  };
}

export async function createFolder(
  parentId: string | null,
  rawName: string
): Promise<Result> {
  const name = cleanName(rawName);
  if (!name) return { error: "Invalid name." };
  const supabase = await createClient();

  if (parentId) {
    const { data } = await supabase
      .from("folders")
      .select("id")
      .eq("id", parentId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!data) return { error: "Parent folder not found." };
  }

  const { error } = await supabase
    .from("folders")
    .insert({ name, parent_id: parentId });
  if (error) return fail(error);
  revalidatePath("/", "layout");
  return {};
}

export async function renameItem(
  kind: "folder" | "file",
  id: string,
  rawName: string
): Promise<Result> {
  let name = cleanName(rawName);
  if (!name) return { error: "Invalid name." };
  const supabase = await createClient();

  if (kind === "file") {
    const { data: cur } = await supabase
      .from("files")
      .select("name")
      .eq("id", id)
      .maybeSingle();
    if (!cur) return { error: "File not found." };
    const ext = cur.name.includes(".")
      ? "." + cur.name.split(".").pop()!.toLowerCase()
      : "";
    if (ext && !name.toLowerCase().endsWith(ext)) name += ext;
  }

  const { error } = await supabase
    .from(kind === "folder" ? "folders" : "files")
    .update({ name })
    .eq("id", id);
  if (error) return fail(error);
  revalidatePath("/", "layout");
  return {};
}

export async function deleteItem(
  kind: "folder" | "file",
  id: string
): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase
    .from(kind === "folder" ? "folders" : "files")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return fail(error);
  revalidatePath("/", "layout");
  return {};
}

export async function getDownloadUrl(
  fileId: string
): Promise<{ url?: string; error?: string }> {
  const supabase = await createClient();
  const { data: f } = await supabase
    .from("files")
    .select("storage_path,name")
    .eq("id", fileId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!f) return { error: "File not found." };

  const { data, error } = await supabase.storage
    .from("lectures")
    .createSignedUrl(f.storage_path, 60, { download: f.name });
  if (error || !data) return { error: "Could not create download link." };
  return { url: data.signedUrl };
}
