"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { emptyTrash, purgeItem, restoreItem } from "@/app/login/actions";
import type { TrashFile, TrashFolder } from "@/lib/data";
import { useLang, useT } from "@/lib/i18n/client";
import { IconFile, IconFolder, IconRestore, IconTrash } from "@/components/Icons";

const subscribeNoop = () => () => {};

/** busyId value while the whole trash is being emptied */
const ALL = "*";

function TrashRow({
  kind,
  name,
  meta,
  busy,
  label,
  purgeLabel,
  onRestore,
  onPurge,
}: {
  kind: "folder" | "file";
  name: string;
  meta: string;
  busy: boolean;
  label: string;
  purgeLabel: string;
  onRestore: () => void;
  onPurge: () => void;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
        {kind === "folder" ? <IconFolder className="size-5" /> : <IconFile className="size-5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="block truncate text-xs text-muted">{meta}</span>
      </span>
      <button type="button" disabled={busy} onClick={onRestore} className="btn btn-secondary h-9">
        <IconRestore className="size-4" />
        {label}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onPurge}
        aria-label={purgeLabel}
        title={purgeLabel}
        className="btn btn-secondary h-9 text-danger"
      >
        <IconTrash className="size-4" />
        <span className="hidden sm:inline">{purgeLabel}</span>
      </button>
    </li>
  );
}

export default function TrashView({ folders, files }: { folders: TrashFolder[]; files: TrashFile[] }) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const fmt = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(lang, { dateStyle: "medium" });
    } catch {
      return new Intl.DateTimeFormat("en", { dateStyle: "medium" });
    }
  }, [lang]);

  const when = (iso: string) => {
    const d = new Date(iso);
    return hydrated && !isNaN(d.getTime()) ? `${t.dash.deleted} · ${fmt.format(d)}` : "";
  };

  // One operation at a time: every button is disabled while something runs.
  async function act(id: string, op: () => Promise<{ error?: string }>) {
    setBusyId(id);
    try {
      const r = await op();
      setError(r.error ?? "");
      if (!r.error) router.refresh();
    } catch {
      setError(t.errors.generic);
    } finally {
      setBusyId(null);
    }
  }

  const restore = (kind: "folder" | "file", id: string) => act(id, () => restoreItem(kind, id));

  function purge(kind: "folder" | "file", id: string, name: string) {
    if (!window.confirm(t.dash.deleteForeverConfirm.replace("{name}", name))) return;
    void act(id, () => purgeItem(kind, id));
  }

  function purgeAll() {
    if (!window.confirm(t.dash.emptyTrashConfirm)) return;
    void act(ALL, () => emptyTrash());
  }

  const empty = folders.length === 0 && files.length === 0;
  const busy = busyId !== null;

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold">{t.dash.trashTitle}</h2>
          <p className="text-sm text-muted">{t.dash.trashNote}</p>
        </div>
        {!empty && (
          <button type="button" disabled={busy} onClick={purgeAll} className="btn btn-secondary h-9 text-danger">
            <IconTrash className="size-4" />
            {t.dash.emptyTrashAction}
          </button>
        )}
      </section>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {empty ? (
        <p className="text-sm text-muted">{t.dash.emptyTrash}</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {folders.map((f) => (
            <TrashRow
              key={f.id}
              kind="folder"
              name={f.name}
              meta={when(f.deleted_at)}
              busy={busy}
              label={t.dash.restore}
              purgeLabel={t.dash.deleteForever}
              onRestore={() => restore("folder", f.id)}
              onPurge={() => purge("folder", f.id, f.name)}
            />
          ))}
          {files.map((f) => (
            <TrashRow
              key={f.id}
              kind="file"
              name={f.name}
              meta={when(f.deleted_at)}
              busy={busy}
              label={t.dash.restore}
              purgeLabel={t.dash.deleteForever}
              onRestore={() => restore("file", f.id)}
              onPurge={() => purge("file", f.id, f.name)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
