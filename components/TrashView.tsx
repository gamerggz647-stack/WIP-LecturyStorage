"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { restoreItem } from "@/app/login/actions";
import type { TrashFile, TrashFolder } from "@/lib/data";
import { useLang, useT } from "@/lib/i18n/client";
import { IconFile, IconFolder, IconRestore } from "@/components/Icons";

const subscribeNoop = () => () => {};

function TrashRow({
  kind,
  name,
  meta,
  busy,
  label,
  onRestore,
}: {
  kind: "folder" | "file";
  name: string;
  meta: string;
  busy: boolean;
  label: string;
  onRestore: () => void;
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

  async function restore(kind: "folder" | "file", id: string) {
    setBusyId(id);
    const r = await restoreItem(kind, id);
    setError(r.error ?? "");
    setBusyId(null);
    if (!r.error) router.refresh();
  }

  const empty = folders.length === 0 && files.length === 0;

  return (
    <div className="space-y-6">
      <section className="space-y-1">
        <h2 className="text-2xl font-semibold">{t.dash.trashTitle}</h2>
        <p className="text-sm text-muted">{t.dash.trashNote}</p>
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
              busy={busyId === f.id}
              label={t.dash.restore}
              onRestore={() => restore("folder", f.id)}
            />
          ))}
          {files.map((f) => (
            <TrashRow
              key={f.id}
              kind="file"
              name={f.name}
              meta={when(f.deleted_at)}
              busy={busyId === f.id}
              label={t.dash.restore}
              onRestore={() => restore("file", f.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
