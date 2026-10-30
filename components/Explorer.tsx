"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createFolder, deleteItem, getDownloadUrl, renameItem } from "@/app/login/actions";
import type { FileItem, FolderItem } from "@/lib/data";
import { useT } from "@/lib/i18n/client";
import LangSwitcher from "@/components/LangSwitcher";

type Props = {
  folderId: string | null;
  folder: { id: string; name: string; parent_id: string | null } | null;
  folders: FolderItem[];
  files: FileItem[];
  email?: string;
  logout?: () => Promise<void>;
};

export default function Explorer({ folderId, folder, folders, files, email, logout }: Props) {
  const t = useT();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState("");

  async function addFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    const result = await createFolder(folderId, String(new FormData(form).get("name") ?? ""));
    setError(result.error ?? "");
    if (!result.error) {
      form.reset();
      router.refresh();
    }
    setBusy(false);
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/upload${folderId ? `?folderId=${encodeURIComponent(folderId)}` : ""}`,
        { method: "POST", body: new FormData(form) }
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) setError(result.error ?? t.dash.uploadFailed);
      else {
        form.reset();
        setFileName("");
        router.refresh();
      }
    } catch {
      setError(t.dash.uploadFailed);
    }
    setBusy(false);
  }

  async function rename(kind: "folder" | "file", item: FolderItem | FileItem) {
    const name = window.prompt(t.dash.renamePrompt, item.name);
    if (name === null) return;
    const result = await renameItem(kind, item.id, name);
    setError(result.error ?? "");
    if (!result.error) router.refresh();
  }

  async function remove(kind: "folder" | "file", item: FolderItem | FileItem) {
    if (!window.confirm(t.dash.trashConfirm.replace("{name}", item.name))) return;
    const result = await deleteItem(kind, item.id);
    setError(result.error ?? "");
    if (!result.error) router.refresh();
  }

  async function download(file: FileItem) {
    const result = await getDownloadUrl(file.id);
    if (result.url) window.location.assign(result.url);
    else setError(result.error ?? t.errors.downloadFailed);
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 p-6 sm:p-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div>
          <h1 className="text-2xl font-semibold">Lecture Storage</h1>
          {email && <p className="text-sm text-neutral-500">{email}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <LangSwitcher />
          <a href="/scan" className="text-sm underline">{t.dash.scanQr}</a>
          {logout && (
            <form action={logout}>
              <button className="rounded-lg border px-3 py-2 text-sm">{t.dash.logout}</button>
            </form>
          )}
        </div>
      </header>

      <section className="space-y-2">
        <nav className="text-sm text-neutral-500">
          <Link href="/" className="hover:underline">{t.dash.allFiles}</Link>
          {folder && <> / {folder.name}</>}
        </nav>
        <h2 className="text-xl font-medium">{folder?.name ?? t.dash.myFiles}</h2>
        {folder?.parent_id && (
          <Link className="text-sm underline" href={`/folder/${folder.parent_id}`}>{t.dash.parentFolder}</Link>
        )}
      </section>

      <div className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
        <form onSubmit={addFolder} className="flex gap-2">
          <input name="name" required maxLength={200} placeholder={t.dash.newFolder} className="min-w-0 flex-1 rounded-lg border px-3 py-2" />
          <button disabled={busy} className="rounded-lg bg-black px-4 py-2 text-white">{t.dash.addFolder}</button>
        </form>
        <form onSubmit={upload} className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer rounded-lg border px-3 py-2 text-sm">
            {t.dash.chooseFile}
            <input
              name="file"
              type="file"
              required
              className="sr-only"
              onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
            />
          </label>
          <span className="min-w-0 flex-1 truncate text-sm text-neutral-500">{fileName || t.dash.noFile}</span>
          <button disabled={busy} className="rounded-lg bg-black px-4 py-2 text-white">{t.dash.upload}</button>
        </form>
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <section className="space-y-3">
        <h3 className="font-medium">{t.dash.folders}</h3>
        {folders.length ? (
          folders.map((item) => (
            <div key={item.id} className="flex items-center justify-between rounded-lg border p-3">
              <Link href={`/folder/${item.id}`} className="font-medium hover:underline">📁 {item.name}</Link>
              <div className="flex gap-3 text-sm">
                <button onClick={() => rename("folder", item)} className="underline">{t.dash.rename}</button>
                <button onClick={() => remove("folder", item)} className="text-red-600 underline">{t.dash.delete}</button>
              </div>
            </div>
          ))
        ) : (
          <p className="text-sm text-neutral-500">{t.dash.noFolders}</p>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="font-medium">{t.dash.files}</h3>
        {files.length ? (
          files.map((item) => (
            <div key={item.id} className="flex items-center justify-between rounded-lg border p-3">
              <button onClick={() => download(item)} className="truncate text-left font-medium hover:underline">📄 {item.name}</button>
              <div className="flex gap-3 text-sm">
                <button onClick={() => rename("file", item)} className="underline">{t.dash.rename}</button>
                <button onClick={() => remove("file", item)} className="text-red-600 underline">{t.dash.delete}</button>
              </div>
            </div>
          ))
        ) : (
          <p className="text-sm text-neutral-500">{t.dash.noFiles}</p>
        )}
      </section>
    </main>
  );
}
