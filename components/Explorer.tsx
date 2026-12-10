"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { createFolder, deleteItem, getDownloadUrl, renameItem, toggleStar } from "@/app/login/actions";
import { searchItems, type SearchResult } from "@/app/actions/search";
import type { FileItem, FolderItem, Stats } from "@/lib/data";
import { formatSize } from "@/lib/format";
import FileTile from "@/components/FileTile";
import { useUploads } from "@/components/Uploads";
import ControlModal from "@/components/ControlModal";
import { useLang, useT } from "@/lib/i18n/client";
import {
  IconChevronRight,
  IconCloud,
  IconFile,
  IconFolder,
  IconPencil,
  IconPlus,
  IconSearch,
  IconStar,
  IconTrash,
  IconUpload,
  IconX,
} from "@/components/Icons";

type Variant = "files" | "home" | "recent" | "starred";

type Props = {
  variant?: Variant;
  folderId: string | null;
  folder?: { id: string; name: string; parent_id: string | null } | null;
  folders: FolderItem[];
  files: FileItem[];
  crumbs?: { id: string; name: string }[];
  stats?: Stats;
  /** more files exist than were loaded; `moreHref` loads the next page */
  hasMore?: boolean;
  moreHref?: string;
};

const subscribeNoop = () => () => {};

/** Presentable on a Big Screen today: PDF and PPTX. */
const PRESENTABLE_RE = /\.(pdf|pptx)$/i;

/** Seconds from now until `ts` (negative = past). Relative dates are rendered after hydration only. */
function secondsFromNow(ts: number) {
  return Math.round((ts - Date.now()) / 1000);
}

function RowActions({
  onControl,
  controlLabel,
  onRename,
  onDelete,
  onStar,
  starred,
  renameLabel,
  deleteLabel,
  starLabel,
}: {
  onRename: () => void;
  onDelete: () => void;
  onStar: () => void;
  starred: boolean;
  renameLabel: string;
  deleteLabel: string;
  starLabel: string;
  onControl?: () => void;
  controlLabel?: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        onClick={onStar}
        aria-label={starLabel}
        aria-pressed={starred}
        title={starLabel}
        className={`icon-btn ${
          starred ? "text-star" : "sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
        }`}
      >
        <IconStar className="size-4" fill={starred ? "currentColor" : "none"} />
      </button>
      <div className="flex gap-0.5 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        {onControl && (
          <button type="button" onClick={onControl} aria-label={controlLabel} title={controlLabel} className="icon-btn">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M10 8.5v3l2.5-1.5z" />
              <path d="M12 16v4M8 20h8" />
            </svg>
          </button>
        )}
        <button type="button" onClick={onRename} aria-label={renameLabel} title={renameLabel} className="icon-btn">
          <IconPencil className="size-4" />
        </button>
        <button type="button" onClick={onDelete} aria-label={deleteLabel} title={deleteLabel} className="icon-btn icon-btn-danger">
          <IconTrash className="size-4" />
        </button>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  tone,
  label,
  value,
  sub,
  progress,
}: {
  icon: ReactNode;
  tone: string;
  label: string;
  value: string;
  sub?: string;
  progress?: number;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-page p-4">
      <span
        className="grid size-11 shrink-0 place-items-center rounded-full"
        style={{ color: tone, background: `color-mix(in srgb, ${tone} 14%, transparent)` }}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs text-muted">{label}</p>
        <p className="truncate text-xl font-semibold">
          {value}
          {sub && <span className="ml-1 text-xs font-normal text-muted">{sub}</span>}
        </p>
        {progress !== undefined && (
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, progress * 100)}%`, background: tone }} />
          </div>
        )}
      </div>
    </div>
  );
}

function FolderCard({
  item,
  subtitle,
  actions,
  dropTarget = false,
  dropActive = false,
}: {
  item: FolderItem;
  subtitle?: string;
  actions?: ReactNode;
  /** files dragged onto this card upload into the folder */
  dropTarget?: boolean;
  dropActive?: boolean;
}) {
  return (
    <li
      data-drop-folder={dropTarget ? item.id : undefined}
      data-drop-name={dropTarget ? item.name : undefined}
      className={`group flex items-center gap-2 rounded-xl border bg-page p-3 transition-colors hover:border-accent ${
        dropActive ? "border-primary bg-surface-2 ring-2 ring-primary" : ""
      }`}
    >
      <Link href={`/folder/${item.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-primary">
          <IconFolder className="size-5" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{item.name}</span>
          {subtitle && <span className="block truncate text-xs text-muted">{subtitle}</span>}
        </span>
      </Link>
      {actions}
    </li>
  );
}

function FileRow({
  item,
  meta,
  location,
  locationHref,
  size,
  onOpen,
  actions,
}: {
  item: FileItem;
  meta: string;
  location?: string;
  locationHref?: string;
  size?: string;
  onOpen: () => void;
  actions?: ReactNode;
}) {
  return (
    <li className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <FileTile name={item.name} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{item.name}</span>
          <span className="block truncate text-xs text-muted">{meta}</span>
        </span>
      </button>
      {location !== undefined && locationHref && (
        <Link
          href={locationHref}
          className="hidden max-w-[12rem] shrink-0 items-center gap-1.5 truncate text-xs text-muted hover:text-fg sm:flex"
        >
          <IconFolder className="size-3.5 shrink-0" />
          <span className="truncate">{location}</span>
        </Link>
      )}
      {size && <span className="hidden shrink-0 text-xs text-muted sm:block">{size}</span>}
      {actions}
    </li>
  );
}

export default function Explorer({
  variant = "files",
  folderId,
  folder = null,
  folders,
  files,
  crumbs,
  stats,
  hasMore = false,
  moreHref,
}: Props) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; data: SearchResult } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { enqueue } = useUploads();
  /** Upload and drop are offered where the Upload button is. */
  const canUpload = variant === "files" || variant === "home";
  // Drag-and-drop: null = not dragging; otherwise where a drop would land.
  const [drop, setDrop] = useState<{ folderId: string | null; name: string } | null>(null);
  const hereName = folder?.name ?? t.dash.myFiles;
  const [control, setControl] = useState<{ id: string; name: string } | null>(null);

  // Dates depend on the viewer's time zone: render them only after hydration.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const dateFormat = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(lang, { dateStyle: "medium" });
    } catch {
      return new Intl.DateTimeFormat("en", { dateStyle: "medium" });
    }
  }, [lang]);

  function metaFor(file: { size_bytes: number; created_at: string }) {
    const date = new Date(file.created_at);
    return [formatSize(file.size_bytes), hydrated && !isNaN(date.getTime()) ? dateFormat.format(date) : ""]
      .filter(Boolean)
      .join(" · ");
  }

  const rtf = useMemo(() => {
    try {
      return new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
    } catch {
      return new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    }
  }, [lang]);

  function relTime(iso: string) {
    const ts = new Date(iso).getTime();
    if (!hydrated || isNaN(ts)) return "";
    const sec = secondsFromNow(ts);
    const abs = Math.abs(sec);
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
      ["year", 31_536_000],
      ["month", 2_592_000],
      ["week", 604_800],
      ["day", 86_400],
      ["hour", 3_600],
      ["minute", 60],
    ];
    for (const [unit, s] of steps) if (abs >= s) return rtf.format(Math.round(sec / s), unit);
    return rtf.format(0, "second");
  }

  // Cross-folder views: "Folder · 2 days ago" under the name, size on the right.
  function crossProps(file: FileItem) {
    return {
      meta: [file.location || t.dash.allFiles, relTime(file.created_at)].filter(Boolean).join(" · "),
      size: formatSize(file.size_bytes),
    };
  }

  // Global search (all folders), debounced.
  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      let data: SearchResult;
      try {
        data = await searchItems(q);
      } catch {
        data = { folders: [], files: [] };
      }
      if (!cancelled) setFound({ q, data });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  async function addFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    const result = await createFolder(folderId, String(new FormData(form).get("name") ?? ""));
    setError(result.error ?? "");
    if (!result.error) {
      form.reset();
      setAdding(false);
      router.refresh();
    }
    setBusy(false);
  }

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const picked = Array.from(input.files ?? []);
    input.value = ""; // the same files can be picked again right away
    if (picked.length) enqueue(picked, folderId);
  }

  // Page-wide drag-and-drop. Only drags that carry files react (not text or
  // links dragged inside the page). `dragover` fires continuously while a
  // drag hovers, so the overlay hides itself shortly after the last one:
  // simpler and more reliable across browsers than counting enter/leave.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    const targetOf = (e: DragEvent) => {
      const card = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-drop-folder]") : null;
      return card ? { folderId: card.dataset.dropFolder ?? null, name: card.dataset.dropName ?? "" } : { folderId, name: hereName };
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // allow dropping (and never let the browser open the file instead)
      if (!canUpload) {
        e.dataTransfer!.dropEffect = "none";
        return;
      }
      e.dataTransfer!.dropEffect = "copy";
      const next = targetOf(e);
      setDrop((cur) => (cur && cur.folderId === next.folderId && cur.name === next.name ? cur : next));
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setDrop(null), 250);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (timer) clearTimeout(timer);
      setDrop(null);
      if (!canUpload || !e.dataTransfer) return;
      // Read the DataTransfer now: it is emptied once this handler returns.
      const files: File[] = [];
      const dirs: string[] = [];
      const items = Array.from(e.dataTransfer.items ?? []).filter((i) => i.kind === "file");
      if (items.length) {
        for (const it of items) {
          const entry = typeof it.webkitGetAsEntry === "function" ? it.webkitGetAsEntry() : null;
          const f = it.getAsFile();
          if (entry?.isDirectory) dirs.push(entry.name);
          else if (f) files.push(f);
        }
      } else {
        files.push(...Array.from(e.dataTransfer.files));
      }
      enqueue(files, targetOf(e).folderId, dirs);
    };
    document.addEventListener("dragover", onOver);
    document.addEventListener("drop", onDrop);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("drop", onDrop);
    };
  }, [canUpload, folderId, hereName, enqueue]);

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

  async function download(file: { id: string }) {
    const result = await getDownloadUrl(file.id);
    if (result.url) window.location.assign(result.url);
    else setError(result.error ?? t.errors.downloadFailed);
  }

  async function star(kind: "folder" | "file", item: { id: string; starred?: boolean }) {
    const result = await toggleStar(kind, item.id, !item.starred);
    setError(result.error ?? "");
    if (!result.error) router.refresh();
  }

  function actionsFor(kind: "folder" | "file", item: FolderItem | FileItem) {
    return (
      <RowActions
        onRename={() => rename(kind, item)}
        onDelete={() => remove(kind, item)}
        onStar={() => star(kind, item)}
        starred={!!item.starred}
        renameLabel={t.dash.rename}
        deleteLabel={t.dash.delete}
        starLabel={item.starred ? t.dash.unstar : t.dash.star}
        controlLabel={t.control.open}
        onControl={
          kind === "file" && PRESENTABLE_RE.test(item.name)
            ? () => setControl({ id: item.id, name: item.name })
            : undefined
        }
      />
    );
  }

  const results = found && found.q === q ? found.data : null;
  const showToolbar = variant === "files" || variant === "home";
  const showFolders = variant === "files" || variant === "starred";
  const pageTitle =
    variant === "recent" ? t.dash.recentTitle : variant === "starred" ? t.dash.starredTitle : (folder?.name ?? t.dash.myFiles);
  const emptyFiles = variant === "recent" ? t.dash.emptyRecent : variant === "starred" ? t.dash.emptyStarred : t.dash.noFiles;

  return (
    <div className="space-y-8">
      {variant === "files" && (
        <section className="space-y-1.5">
          <nav aria-label={t.dash.allFiles} className="flex flex-wrap items-center gap-1 text-sm text-muted">
            <Link href="/files" className="hover:text-fg hover:underline">
              {t.dash.allFiles}
            </Link>
            {(crumbs ?? (folder ? [{ id: folder.id, name: folder.name }] : [])).map((c, i, all) => (
              <Fragment key={c.id}>
                <IconChevronRight className="size-3.5" />
                {i < all.length - 1 ? (
                  <Link href={`/folder/${c.id}`} className="hover:text-fg hover:underline">
                    {c.name}
                  </Link>
                ) : (
                  <span className="text-fg">{c.name}</span>
                )}
              </Fragment>
            ))}
          </nav>
          <h2 className="text-2xl font-semibold">{pageTitle}</h2>
          {folder?.parent_id && (
            <Link className="inline-block text-sm text-muted hover:text-fg hover:underline" href={`/folder/${folder.parent_id}`}>
              {t.dash.parentFolder}
            </Link>
          )}
        </section>
      )}
      {(variant === "recent" || variant === "starred") && <h2 className="text-2xl font-semibold">{pageTitle}</h2>}

      {showToolbar && (
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div role="search" className="relative flex-1">
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.dash.search}
              aria-label={t.dash.search}
              maxLength={100}
              className="input pl-10 pr-10"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t.dash.clear}
                className="icon-btn absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                <IconX className="size-4" />
              </button>
            )}
          </div>
          <div className="flex gap-2">
            {variant === "files" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setAdding((v) => !v)}
                aria-expanded={adding}
                className="btn btn-secondary h-11 flex-1 sm:flex-none"
              >
                <IconPlus className="size-4" />
                {t.dash.addFolder}
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="btn btn-primary h-11 flex-1 sm:flex-none"
            >
              <IconUpload className="size-4" />
              {t.dash.upload}
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept=".pdf,.docx,.pptx,.doc,.ppt,.txt"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={pick}
            />
          </div>
        </div>

        {adding && (
          <form onSubmit={addFolder} className="flex gap-2" onKeyDown={(e) => e.key === "Escape" && setAdding(false)}>
            <input
              name="name"
              required
              autoFocus
              maxLength={200}
              placeholder={t.dash.newFolder}
              aria-label={t.dash.newFolder}
              className="input min-w-0 flex-1"
            />
            <button disabled={busy} className="btn btn-primary h-11">
              {t.dash.create}
            </button>
            <button type="button" onClick={() => setAdding(false)} className="btn btn-ghost h-11">
              {t.dash.cancel}
            </button>
          </form>
        )}
      </div>
      )}

      {variant === "home" && stats && !q && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={<IconFile className="size-5" />} tone="var(--primary)" label={t.dash.statLectures} value={String(stats.lectures)} />
          <StatCard icon={<IconFolder className="size-5" />} tone="var(--accent)" label={t.dash.statFolders} value={String(stats.folders)} />
          <StatCard
            icon={<IconCloud className="size-5" />}
            tone="var(--success)"
            label={t.dash.statStorage}
            value={formatSize(stats.bytes) || "0 B"}
            sub={`/ ${formatSize(stats.quota)}`}
            progress={stats.quota ? stats.bytes / stats.quota : 0}
          />
          <StatCard icon={<IconStar className="size-5" />} tone="var(--star)" label={t.dash.statStarred} value={String(stats.starred)} />
        </section>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {q ? (
        <div className="space-y-8" aria-live="polite">
          {!results ? (
            <p role="status" className="text-sm text-muted">
              {t.common.loading}
            </p>
          ) : results.folders.length === 0 && results.files.length === 0 ? (
            <p className="text-sm text-muted">{t.dash.noResults}</p>
          ) : (
            <>
              {results.folders.length > 0 && (
                <section className="space-y-3">
                  <h3 className="font-semibold">{t.dash.folders}</h3>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {results.folders.map((item) => (
                      <FolderCard
                        key={item.id}
                        item={item}
                        subtitle={item.path || t.dash.allFiles}
                        dropTarget={canUpload}
                        dropActive={drop?.folderId === item.id}
                      />
                    ))}
                  </ul>
                </section>
              )}
              {results.files.length > 0 && (
                <section className="space-y-3">
                  <h3 className="font-semibold">{t.dash.files}</h3>
                  <ul className="divide-y overflow-hidden rounded-xl border">
                    {results.files.map((item) => (
                      <FileRow
                        key={item.id}
                        item={item}
                        meta={metaFor(item)}
                        location={item.path || t.dash.allFiles}
                        locationHref={item.folder_id ? `/folder/${item.folder_id}` : "/files"}
                        onOpen={() => download(item)}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {showFolders && (
            <section className="space-y-3">
              <h3 className="font-semibold">{t.dash.folders}</h3>
              {folders.length ? (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {folders.map((item) => (
                    <FolderCard
                      key={item.id}
                      item={item}
                      actions={actionsFor("folder", item)}
                      dropTarget={canUpload}
                      dropActive={drop?.folderId === item.id}
                    />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">{variant === "starred" ? t.dash.emptyStarred : t.dash.noFolders}</p>
              )}
            </section>
          )}

          {!(variant === "starred" && files.length === 0) && (
            <section className="space-y-3">
              {variant !== "recent" && <h3 className="font-semibold">{t.dash.files}</h3>}
              {files.length ? (
                <ul className="divide-y overflow-hidden rounded-xl border">
                  {files.map((item) => (
                    <FileRow
                      key={item.id}
                      item={item}
                      {...(item.location !== undefined ? crossProps(item) : { meta: metaFor(item) })}
                      onOpen={() => download(item)}
                      actions={actionsFor("file", item)}
                    />
                  ))}
                </ul>
              ) : canUpload ? (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center text-sm text-muted transition-colors hover:border-accent hover:text-fg"
                >
                  <IconUpload className="size-6" />
                  <span className="font-medium text-fg">{emptyFiles}</span>
                  <span>{t.dash.dropEmptyHint}</span>
                </button>
              ) : (
                <p className="text-sm text-muted">{emptyFiles}</p>
              )}
              {hasMore && moreHref && files.length > 0 && (
                <div className="flex justify-center">
                  <Link href={moreHref} scroll={false} className="btn btn-secondary">
                    {t.dash.showMore}
                  </Link>
                </div>
              )}
            </section>
          )}
        </>
      )}
      {control && <ControlModal file={control} onClose={() => setControl(null)} />}
      {drop && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-30 bg-primary/5 ring-4 ring-inset ring-primary/60">
          <div className="absolute inset-x-0 bottom-8 flex justify-center px-4">
            <p className="flex max-w-full items-center gap-2 truncate rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-fg shadow-xl">
              <IconUpload className="size-4 shrink-0" />
              <span className="truncate">{t.dash.dropHint.replace("{name}", drop.name)}</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
