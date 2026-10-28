"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createFolder, deleteItem, getDownloadUrl, renameItem } from "@/app/login/actions";
import type { FileItem, FolderItem } from "@/lib/data";

type Props = {
  folderId: string | null;
  folder: { id: string; name: string; parent_id: string | null } | null;
  folders: FolderItem[];
  files: FileItem[];
  email?: string;
  logout?: () => Promise<void>;
};

export default function Explorer({ folderId, folder, folders, files, email, logout }: Props) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function addFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    const result = await createFolder(folderId, String(new FormData(form).get("name") ?? ""));
    setError(result.error ?? "");
    if (!result.error) { form.reset(); router.refresh(); }
    setBusy(false);
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    const response = await fetch(`/api/upload${folderId ? `?folderId=${encodeURIComponent(folderId)}` : ""}`, { method: "POST", body: new FormData(form) });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Upload failed.");
    else { form.reset(); router.refresh(); }
    setBusy(false);
  }

  async function rename(kind: "folder" | "file", item: FolderItem | FileItem) {
    const name = window.prompt("New name", item.name);
    if (name === null) return;
    const result = await renameItem(kind, item.id, name);
    setError(result.error ?? "");
    if (!result.error) router.refresh();
  }

  async function remove(kind: "folder" | "file", item: FolderItem | FileItem) {
    if (!window.confirm(`Move “${item.name}” to trash?`)) return;
    const result = await deleteItem(kind, item.id);
    setError(result.error ?? "");
    if (!result.error) router.refresh();
  }

  async function download(file: FileItem) {
    const result = await getDownloadUrl(file.id);
    if (result.url) window.location.assign(result.url);
    else setError(result.error ?? "Could not download file.");
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 p-6 sm:p-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div><h1 className="text-2xl font-semibold">Lecture Storage</h1>{email && <p className="text-sm text-neutral-500">{email}</p>}</div>
        <div className="flex items-center gap-3">
          <a href="/scan" className="text-sm underline">Scan QR to log in another device</a>
          {logout && <form action={logout}><button className="rounded-lg border px-3 py-2 text-sm">Log out</button></form>}
        </div>
      </header>
      <section className="space-y-2">
        <nav className="text-sm text-neutral-500"><Link href="/" className="hover:underline">All files</Link>{folder && <> / {folder.name}</>}</nav>
        <h2 className="text-xl font-medium">{folder?.name ?? "My files"}</h2>
        {folder?.parent_id && <Link className="text-sm underline" href={`/folder/${folder.parent_id}`}>← Parent folder</Link>}
      </section>
      <div className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
        <form onSubmit={addFolder} className="flex gap-2"><input name="name" required maxLength={200} placeholder="New folder name" className="min-w-0 flex-1 rounded-lg border px-3 py-2" /><button disabled={busy} className="rounded-lg bg-black px-4 py-2 text-white">Add folder</button></form>
        <form onSubmit={upload} className="flex flex-wrap gap-2"><input name="file" type="file" required className="min-w-0 flex-1" /><button disabled={busy} className="rounded-lg bg-black px-4 py-2 text-white">Upload</button></form>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <section className="space-y-3">
        <h3 className="font-medium">Folders</h3>
        {folders.length ? folders.map((item) => <div key={item.id} className="flex items-center justify-between rounded-lg border p-3"><Link href={`/folder/${item.id}`} className="font-medium hover:underline">📁 {item.name}</Link><div className="flex gap-3 text-sm"><button onClick={() => rename("folder", item)} className="underline">Rename</button><button onClick={() => remove("folder", item)} className="text-red-600 underline">Delete</button></div></div>) : <p className="text-sm text-neutral-500">No folders here yet.</p>}
      </section>
      <section className="space-y-3">
        <h3 className="font-medium">Files</h3>
        {files.length ? files.map((item) => <div key={item.id} className="flex items-center justify-between rounded-lg border p-3"><button onClick={() => download(item)} className="truncate text-left font-medium hover:underline">📄 {item.name}</button><div className="flex gap-3 text-sm"><button onClick={() => rename("file", item)} className="underline">Rename</button><button onClick={() => remove("file", item)} className="text-red-600 underline">Delete</button></div></div>) : <p className="text-sm text-neutral-500">No files here yet.</p>}
      </section>
    </main>
  );
}
