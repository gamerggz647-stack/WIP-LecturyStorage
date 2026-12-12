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
import { showMore } from "@/app/actions/list";
import type { FileItem, FolderItem, Stats } from "@/lib/data";
import { formatSize } from "@/lib/format";
import { convertibleExt, MAX_UPLOAD_BYTES } from "@/lib/limits";
import { MAX_LINK_LENGTH, type ManualProvider } from "@/lib/import/providers";
import { MAX_PAGE_LIMIT } from "@/lib/paging";
import FileThumb from "@/components/FileThumb";
import { ListSkeleton, RowSkeleton } from "@/components/Skeleton";
import { toast } from "@/components/Toasts";
import { useConvertChoice, useUploads } from "@/components/Uploads";
import ControlModal from "@/components/ControlModal";
import { useLang, useT } from "@/lib/i18n/client";
import type { Dict } from "@/lib/i18n/dictionaries";
import {
  IconChevronRight,
  IconDownload,
  IconFolder,
  IconMonitor,
  IconPencil,
  IconPlay,
  IconPlus,
  IconRestore,
  IconSearch,
  IconStar,
  IconTrash,
  IconUpload,
  IconX,
} from "@/components/Icons";
import { Menu, MenuItem } from "@/components/Menu";

type Variant = "files" | "home" | "recent" | "starred";

type Props = {
  variant?: Variant;
  folderId: string | null;
  folder?: { id: string; name: string; parent_id: string | null } | null;
  folders: FolderItem[];
  files: FileItem[];
  crumbs?: { id: string; name: string }[];
  stats?: Stats;
  /** more files exist than were loaded ("Show more" reads them in place) */
  hasMore?: boolean;
};

const subscribeNoop = () => () => {};

/** A chain link: "Paste a link" in the toolbar. */
function IconLink({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </svg>
  );
}

/** What to tell the user when a service cannot be fetched from a link. */
const MANUAL_TEXT: Record<ManualProvider, "manualCanva" | "manualCanvas" | "manualGoogle" | "manualFolder"> = {
  canva: "manualCanva",
  canvas: "manualCanvas",
  "google-other": "manualGoogle",
  "google-folder": "manualFolder",
};

/** Asks the server to copy the document behind `url` into the library. */
async function requestImport(url: string, folderId: string | null, t: Dict): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const link = t.importLink;
  try {
    const res = await fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, folderId }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok && typeof d.name === "string") return { ok: true, name: d.name };
    const error: Record<string, string> = {
      manual_download: link[MANUAL_TEXT[d.provider as ManualProvider] ?? "unsupported"],
      not_a_link: link.notALink,
      https_only: link.httpsOnly,
      unsupported: link.unsupported,
      private_link: link.privateLink,
      not_found: link.notFound,
      folder_not_found: t.errors.parentNotFound,
      blocked: link.blocked,
      too_large: link.tooLarge.replace("{n}", formatSize(MAX_UPLOAD_BYTES)),
      timeout: link.timeout,
      too_many_redirects: link.tooManyRedirects,
      // A web page, a picture, an archive that is not a Word or PowerPoint document.
      not_a_document: link.wrongType,
      quota_exceeded: link.quotaExceeded,
      rate_limited: link.tooMany,
      // storage failure, unreachable provider, malformed redirect…
      failed: link.failed,
    };
    return { ok: false, error: typeof d.error === "string" && Object.hasOwn(error, d.error) ? error[d.error] : link.failed };
  } catch {
    return { ok: false, error: t.common.network };
  }
}

/** Presentable on a Big Screen today: PDF and PPTX. */
const PRESENTABLE_RE = /\.(pdf|pptx)$/i;

/** What a list row says about the PDF of an Office document. */
type PdfState = "ready" | "running" | "failed" | "trashed" | "none";

/** null: not a document the server converts (a PDF, a TXT file, …). */
function pdfState(item: FileItem): PdfState | null {
  if (!convertibleExt(item.name)) return null;
  if (item.pdf) return "ready";
  if (item.pdf_trashed) return "trashed";
  if (item.convert_status === "pending") return item.convert_stale ? "failed" : "running";
  if (item.convert_status === "failed") return "failed";
  return "none";
}

/**
 * The file "Present" opens: the PDF made from the document when there is
 * one (pen and highlighter work on it), else the document itself when the
 * Big Screen can show it.
 */
function presentTarget(item: FileItem): { id: string; name: string } | null {
  if (item.pdf) return item.pdf;
  return PRESENTABLE_RE.test(item.name) ? item : null;
}

/**
 * The PDF whose first page is the picture of this row: the one "Present"
 * opens. null for a file without one (it shows the file-type tile instead).
 */
function thumbId(item: { id: string; name: string; pdf?: { id: string } }): string | null {
  if (item.pdf) return item.pdf.id;
  return /\.pdf$/i.test(item.name) ? item.id : null;
}

type PdfRef = { id: string; name: string };

/**
 * Asks the server to make the PDF of `fileId`. Resolves to the PDF when it
 * exists, else to the text to show ("" when another request is making it).
 */
async function requestConvert(fileId: string, t: Dict): Promise<{ pdf?: PdfRef; error: string }> {
  try {
    const res = await fetch("/api/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      const pdf = d?.pdf && typeof d.pdf.id === "string" ? { id: d.pdf.id, name: String(d.pdf.name ?? "") } : undefined;
      return { pdf, error: "" };
    }
    switch (d.error) {
      case "in_progress":
        return { error: "" }; // another request is making it; the list follows its progress
      case "in_trash":
        return { error: t.dash.convertInTrash };
      case "too_large":
        return { error: t.dash.convertTooLarge.replace("{n}", formatSize(MAX_UPLOAD_BYTES)) };
      case "timeout":
        return { error: t.dash.convertTimeout };
      case "rate_limited":
        return { error: t.dash.convertTooMany };
      case "quota_exceeded":
        return { error: t.dash.quotaExceeded };
      case "unsupported":
        return { error: t.dash.convertUnsupported };
      default:
        // not configured, database update pending, service unreachable, failed…
        return { error: t.dash.convertUnavailable };
    }
  } catch {
    return { error: t.common.network };
  }
}

/** Seconds from now until `ts` (negative = past). Relative dates are rendered after hydration only. */
function secondsFromNow(ts: number) {
  return Math.round((ts - Date.now()) / 1000);
}

/** The "more" menu of a row: download, star, rename, convert, trash. */
function RowMenu({
  label,
  onDownload,
  downloadLabel,
  onConvert,
  convertLabel,
  starred,
  onStar,
  starLabel,
  onRename,
  renameLabel,
  onDelete,
  deleteLabel,
}: {
  label: string;
  onDownload?: () => void;
  downloadLabel: string;
  onConvert?: () => void;
  convertLabel: string;
  starred: boolean;
  onStar: () => void;
  starLabel: string;
  onRename: () => void;
  renameLabel: string;
  onDelete: () => void;
  deleteLabel: string;
}) {
  return (
    <Menu label={label}>
      {(close) => {
        const run = (fn: () => void) => () => {
          close();
          fn();
        };
        return (
          <>
            {onDownload && (
              <MenuItem icon={<IconDownload className="size-4" />} onClick={run(onDownload)}>
                {downloadLabel}
              </MenuItem>
            )}
            {onConvert && (
              <MenuItem icon={<IconRestore className="size-4" />} onClick={run(onConvert)}>
                {convertLabel}
              </MenuItem>
            )}
            <MenuItem icon={<IconStar className="size-4" fill={starred ? "currentColor" : "none"} />} onClick={run(onStar)}>
              {starLabel}
            </MenuItem>
            <MenuItem icon={<IconPencil className="size-4" />} onClick={run(onRename)}>
              {renameLabel}
            </MenuItem>
            <MenuItem danger icon={<IconTrash className="size-4" />} onClick={run(onDelete)}>
              {deleteLabel}
            </MenuItem>
          </>
        );
      }}
    </Menu>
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
      className={`flex items-center gap-1 rounded-lg border bg-page p-2 pr-1.5 transition-colors hover:border-muted ${
        dropActive ? "border-primary bg-surface-2 ring-2 ring-primary" : ""
      }`}
    >
      <Link href={`/folder/${item.id}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-2 text-fg">
          <IconFolder className="size-[1.125rem]" />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-medium">{item.name}</span>
            {item.starred && <IconStar className="size-3.5 shrink-0 text-star" fill="currentColor" aria-hidden="true" />}
          </span>
          {subtitle && <span className="block truncate text-xs text-muted">{subtitle}</span>}
        </span>
      </Link>
      {actions}
    </li>
  );
}

/** Column titles above the file rows; shown from 80rem, where the columns are. */
function FileHead() {
  const t = useT();
  return (
    <div aria-hidden="true" className="file-head border-b bg-surface text-xs font-semibold text-muted">
      <span style={{ gridColumn: 1 }}>{t.dash.colName}</span>
      <span style={{ gridColumn: 2 }}>{t.dash.colModified}</span>
      <span style={{ gridColumn: 3 }}>{t.dash.colSize}</span>
    </div>
  );
}

function FileRow({
  item,
  sub,
  date,
  size,
  location,
  locationHref,
  onOpen,
  primary,
  menu,
  note,
}: {
  item: FileItem;
  /** line under the name that stays on every width: where the file is (lists across folders) */
  sub?: string;
  date?: string;
  size?: string;
  /** search results: a link to the folder that holds the file */
  location?: string;
  locationHref?: string;
  onOpen: () => void;
  /** the buttons: Present, Convert & present */
  primary?: ReactNode;
  menu?: ReactNode;
  /** line under the name: the state of this document's PDF */
  note?: ReactNode;
}) {
  const t = useT();
  return (
    <li className="file-row transition-colors hover:bg-surface">
      <div className="fr-name flex items-center gap-3">
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left">
          <FileThumb fileId={thumbId(item)} name={item.name} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-medium">{item.name}</span>
              {item.starred && (
                <>
                  <IconStar className="size-3.5 shrink-0 text-star" fill="currentColor" aria-hidden="true" />
                  <span className="sr-only">{t.dash.starredTitle}</span>
                </>
              )}
            </span>
            {/* below 80rem the size and date sit here; above, they have columns */}
            <span className="block truncate text-xs text-muted tabular-nums xl:hidden">
              {[sub, size, date].filter(Boolean).join(" · ")}
            </span>
            {sub && <span className="hidden truncate text-xs text-muted xl:block">{sub}</span>}
            {note}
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
      </div>
      <span className="fr-date truncate text-sm text-muted tabular-nums">{date}</span>
      <span className="fr-size text-sm text-muted tabular-nums">{size}</span>
      {primary && <div className="fr-act">{primary}</div>}
      {menu && <div className="fr-menu">{menu}</div>}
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
}: Props) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; data: SearchResult; failed?: boolean } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { enqueue } = useUploads();
  const { enabled: convertEnabled, wanted: convertWanted, setWanted: setConvertWanted } = useConvertChoice();
  /** Upload and drop are offered where the Upload button is. */
  const canUpload = variant === "files" || variant === "home";
  // Drag-and-drop: null = not dragging; otherwise where a drop would land.
  const [drop, setDrop] = useState<{ folderId: string | null; name: string } | null>(null);
  const hereName = folder?.name ?? t.dash.myFiles;
  const [control, setControl] = useState<PdfRef | null>(null);
  /** id of the document whose PDF this tab is creating right now */
  const [converting, setConverting] = useState<string | null>(null);
  /** the conversion is taking long: a service that was asleep is starting */
  const [slow, setSlow] = useState(false);
  // "Paste a link": its form under the toolbar, and what the last import said.
  const [linking, setLinking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [imported, setImported] = useState("");
  // "Show more": the rows after the first page, appended where they are read.
  /** Which list the extra rows belong to (`variant:folder`), so another list starts without them. */
  const [more, setMore] = useState<{ list: string; files: FileItem[]; hasMore: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const listKey = `${variant}:${folderId ?? ""}`;

  // A conversion started elsewhere (another tab, the phone, before a reload)
  // ends in the database: reload the list while a row says its PDF is running.
  const pdfRunning = files.some((f) => pdfState(f) === "running");
  useEffect(() => {
    if (!pdfRunning) return;
    const id = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(id);
  }, [pdfRunning, router]);

  // Dates depend on the viewer's time zone: render them only after hydration.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const dateFormat = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(lang, { dateStyle: "medium" });
    } catch {
      return new Intl.DateTimeFormat("en", { dateStyle: "medium" });
    }
  }, [lang]);

  function dateFor(file: { created_at: string }) {
    const date = new Date(file.created_at);
    return hydrated && !isNaN(date.getTime()) ? dateFormat.format(date) : "";
  }

  /** Date and size of a file in a folder or in search results. */
  function rowProps(file: FileItem) {
    return { date: dateFor(file), size: formatSize(file.size_bytes) };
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

  // Cross-folder views: the folder under the name, "2 days ago" and the size beside it.
  function crossProps(file: FileItem) {
    return { sub: file.location || t.dash.allFiles, date: relTime(file.created_at), size: formatSize(file.size_bytes) };
  }

  // Global search (all folders), debounced.
  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      let data: SearchResult;
      let failed = false;
      try {
        data = await searchItems(q);
      } catch {
        // "No results" would be a wrong answer to a server that could not be reached.
        data = { folders: [], files: [] };
        failed = true;
        if (!cancelled) toast((d) => d.common.network);
      }
      if (!cancelled) setFound({ q, data, failed });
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

  function toggleLink() {
    setLinking((v) => !v);
    setAdding(false);
    setLinkError("");
    setImported("");
  }

  /** Copies the document behind the pasted link into the folder that is open. */
  async function importLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const url = String(new FormData(form).get("url") ?? "").trim();
    if (!url || importing) return;
    setImporting(true);
    setLinkError("");
    setImported("");
    const result = await requestImport(url, folderId, t);
    if (result.ok) {
      form.reset();
      setLinking(false);
      setImported(result.name);
      // The list is read from the database again, like after an upload.
      router.refresh();
    } else {
      // The form stays open with the link in it, so it can be corrected.
      setLinkError(result.error);
    }
    setImporting(false);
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

  /** Runs a change to a file or folder: a refusal is said on screen, a change reloads the list. */
  async function act(action: () => Promise<{ error?: string }>) {
    try {
      const result = await action();
      if (result.error) toast((d) => result.error ?? d.errors.generic);
      else router.refresh();
    } catch {
      toast((d) => d.common.network);
    }
  }

  async function rename(kind: "folder" | "file", item: FolderItem | FileItem) {
    const name = window.prompt(t.dash.renamePrompt, item.name);
    if (name === null) return;
    await act(() => renameItem(kind, item.id, name));
  }

  async function remove(kind: "folder" | "file", item: FolderItem | FileItem) {
    if (!window.confirm(t.dash.trashConfirm.replace("{name}", item.name))) return;
    await act(() => deleteItem(kind, item.id));
  }

  async function download(file: { id: string }) {
    try {
      const result = await getDownloadUrl(file.id);
      if (result.url) window.location.assign(result.url);
      else toast((d) => result.error ?? d.errors.downloadFailed);
    } catch {
      toast((d) => d.common.network);
    }
  }

  async function star(kind: "folder" | "file", item: { id: string; starred?: boolean }) {
    await act(() => toggleStar(kind, item.id, !item.starred));
  }

  /**
   * Makes the PDF of a document from its row. The list then reloads and shows
   * the result; with `thenPresent` the Present dialog opens on the new PDF.
   */
  async function convert(item: FileItem, thenPresent = false) {
    if (converting) return;
    setConverting(item.id);
    // A converter on a free host sleeps when idle and needs up to a minute to start.
    const waking = setTimeout(() => setSlow(true), 6000);
    const { pdf, error: failure } = await requestConvert(item.id, t);
    clearTimeout(waking);
    setSlow(false);
    setConverting(null);
    // The outcome is read from the database: refresh after a failure too, so
    // the row offers "Try again".
    router.refresh();
    if (failure) toast(() => failure);
    else if (thenPresent && pdf) setControl(pdf);
  }

  /** "Show more": reads the rows after the ones on screen and appends them. The page is not left. */
  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await showMore(variant === "starred" ? "starred" : "files", folderId, files.length + extraFiles.length);
      setMore({ list: listKey, files: [...extraFiles, ...next.files], hasMore: next.hasMore });
    } catch {
      toast((d) => d.common.network);
    } finally {
      setLoadingMore(false);
    }
  }

  /** The line under a document's name: how its PDF is doing. */
  function pdfNote(item: FileItem) {
    const state = pdfState(item);
    if (!state) return undefined;
    if (state === "ready") return <p className="mt-0.5 text-xs text-success">{t.dash.convertDone}</p>;
    if (state === "running" || converting === item.id) {
      // The button says "Converting…"; this line only explains a long wait.
      return slow && converting === item.id ? (
        <p role="status" className="mt-0.5 text-xs text-muted">
          {t.dash.convertWarming}
        </p>
      ) : undefined;
    }
    if (state === "trashed") return <p className="mt-0.5 text-xs text-muted">{t.dash.convertInTrash}</p>;
    if (state === "failed" && convertEnabled) return <p className="mt-0.5 text-xs text-danger">{t.dash.convertFailed}</p>;
    return undefined;
  }

  /**
   * The buttons of a file row.
   * - Present: opens the Present dialog (the document's PDF when it has one).
   * - Convert & present: makes the PDF of a Word or PowerPoint document, then
   *   opens the dialog on it. Offered only where a converter is set up.
   */
  function primaryFor(item: FileItem) {
    const target = presentTarget(item);
    const state = pdfState(item);
    if (converting === item.id || state === "running") {
      return (
        <button type="button" disabled className="btn btn-secondary btn-sm">
          <IconRestore className="size-3.5 animate-spin" aria-hidden="true" />
          {t.dash.converting}
        </button>
      );
    }
    const canConvert = convertEnabled === true && (state === "none" || state === "failed");
    if (!target && !canConvert) return null;
    return (
      <>
        {target && (
          <button type="button" onClick={() => setControl(target)} className="btn btn-secondary btn-sm">
            <IconPlay className="size-3.5" aria-hidden="true" />
            {t.control.open}
          </button>
        )}
        {canConvert && (
          <button type="button" onClick={() => convert(item, true)} disabled={!!converting} className="btn btn-primary btn-sm">
            <IconPlay className="size-3.5" aria-hidden="true" />
            {state === "failed" ? t.dash.retryConvert : t.dash.convertAndPresent}
          </button>
        )}
      </>
    );
  }

  function menuFor(kind: "folder" | "file", item: FolderItem | FileItem) {
    const file = "size_bytes" in item ? item : null;
    const state = file ? pdfState(file) : null;
    return (
      <RowMenu
        label={t.dash.moreActions}
        onDownload={file ? () => download(file) : undefined}
        downloadLabel={t.dash.download}
        onConvert={file && convertEnabled === true && (state === "none" || state === "failed") ? () => convert(file) : undefined}
        convertLabel={t.dash.convertNow}
        starred={!!item.starred}
        onStar={() => star(kind, item)}
        starLabel={item.starred ? t.dash.unstar : t.dash.star}
        onRename={() => rename(kind, item)}
        renameLabel={t.dash.rename}
        onDelete={() => remove(kind, item)}
        deleteLabel={t.dash.delete}
      />
    );
  }

  const results = found && found.q === q ? found : null;
  // Rows of "Show more" belong to one list: another folder or view starts without them.
  const own = more?.list === listKey ? more : null;
  const firstIds = new Set(files.map((f) => f.id));
  // A file added meanwhile moves the rows apart: one that reached the first page is not shown twice.
  const extraFiles = (own?.files ?? []).filter((f) => !firstIds.has(f.id));
  // A list ends at MAX_PAGE_LIMIT rows, as the paging of the pages does (lib/paging.ts).
  const canLoadMore = (own ? own.hasMore : hasMore) && files.length + extraFiles.length < MAX_PAGE_LIMIT;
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
          <h1 className="page-title">{pageTitle}</h1>
          {folder?.parent_id && (
            <Link className="inline-block text-sm text-muted hover:text-fg hover:underline" href={`/folder/${folder.parent_id}`}>
              {t.dash.parentFolder}
            </Link>
          )}
        </section>
      )}
      {variant === "home" && (
        <header>
          <h1 className="page-title">{t.nav.home}</h1>
          {stats && (
            <p className="mt-1 text-sm text-muted tabular-nums">
              {t.dash.statLectures}: {stats.lectures} · {t.dash.statFolders}: {stats.folders} · {t.dash.statStarred}: {stats.starred}
            </p>
          )}
        </header>
      )}
      {(variant === "recent" || variant === "starred") && <h1 className="page-title">{pageTitle}</h1>}

      {variant === "home" && !q && (
        <section className="band">
          <span className="band-icon hidden sm:grid">
            <IconMonitor className="size-5" />
          </span>
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="font-semibold">{t.home.bandTitle}</h2>
            <p className="mt-0.5 text-sm text-ink-muted">{t.home.bandText}</p>
          </div>
          {/* Device role: this browser becomes a Big Screen (/display). */}
          <a href="/display" className="btn btn-signal">
            {t.home.bandAction}
          </a>
        </section>
      )}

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
                  onClick={() => {
                    setAdding((v) => !v);
                    setLinking(false);
                  }}
                  aria-expanded={adding}
                  className="btn btn-secondary flex-1 sm:flex-none"
                >
                  <IconPlus className="size-4" />
                  {t.dash.addFolder}
                </button>
              )}
              <button type="button" onClick={() => fileInput.current?.click()} className="btn btn-primary flex-1 sm:flex-none">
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

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
            {convertEnabled === true && (
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={convertWanted}
                  onChange={(e) => setConvertWanted(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span>{t.dash.convertToggle}</span>
              </label>
            )}
            <button
              type="button"
              onClick={toggleLink}
              aria-expanded={linking}
              aria-controls="paste-link"
              className="inline-flex items-center gap-1.5 font-medium text-fg underline decoration-line underline-offset-4 hover:decoration-fg"
            >
              <IconLink className="size-4" />
              {t.importLink.action}
            </button>
          </div>
          {imported && !linking && (
            <p role="status" className="text-sm text-success">
              {t.importLink.done.replace("{name}", imported)}
            </p>
          )}
          {linking && (
            <form
              id="paste-link"
              onSubmit={importLink}
              noValidate
              className="space-y-2"
              onKeyDown={(e) => e.key === "Escape" && !importing && setLinking(false)}
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  name="url"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  maxLength={MAX_LINK_LENGTH}
                  placeholder={t.importLink.field}
                  aria-label={t.importLink.field}
                  className="input min-w-0 flex-1"
                />
                <div className="flex gap-2">
                  <button disabled={importing} className="btn btn-primary flex-1 whitespace-nowrap sm:flex-none">
                    {importing ? t.importLink.working : t.importLink.submit}
                  </button>
                  <button type="button" disabled={importing} onClick={() => setLinking(false)} className="btn btn-ghost flex-1 sm:flex-none">
                    {t.dash.cancel}
                  </button>
                </div>
              </div>
              <p className="text-xs text-muted">{t.importLink.hint}</p>
              {linkError && (
                <p role="alert" className="text-sm text-danger">
                  {linkError}
                </p>
              )}
            </form>
          )}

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
              <button disabled={busy} className="btn btn-primary">
                {t.dash.create}
              </button>
              <button type="button" onClick={() => setAdding(false)} className="btn btn-ghost">
                {t.dash.cancel}
              </button>
            </form>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {q ? (
        <div className="space-y-8" aria-live="polite">
          {!results ? (
            <ListSkeleton rows={4} />
          ) : results.failed ? null : results.data.folders.length === 0 && results.data.files.length === 0 ? (
            <p className="text-sm text-muted">{t.dash.noResults}</p>
          ) : (
            <>
              {results.data.folders.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-sm font-semibold">{t.dash.folders}</h2>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {results.data.folders.map((item) => (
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
              {results.data.files.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-sm font-semibold">{t.dash.files}</h2>
                  <div className="list">
                    <ul className="divide-y">
                      {results.data.files.map((item) => (
                        <FileRow
                          key={item.id}
                          item={item}
                          {...rowProps(item)}
                          location={item.path || t.dash.allFiles}
                          locationHref={item.folder_id ? `/folder/${item.folder_id}` : "/files"}
                          onOpen={() => download(item)}
                        />
                      ))}
                    </ul>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {showFolders && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">{t.dash.folders}</h2>
              {folders.length ? (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {folders.map((item) => (
                    <FolderCard
                      key={item.id}
                      item={item}
                      actions={menuFor("folder", item)}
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
              {variant !== "recent" && (
                <h2 className="text-sm font-semibold">{variant === "home" ? t.dash.recentTitle : t.dash.files}</h2>
              )}
              {files.length ? (
                <div className="list has-cols">
                  <FileHead />
                  <ul className="divide-y">
                    {[...files, ...extraFiles].map((item) => (
                      <FileRow
                        key={item.id}
                        item={item}
                        {...(item.location !== undefined ? crossProps(item) : rowProps(item))}
                        note={pdfNote(item)}
                        onOpen={() => download(item)}
                        primary={primaryFor(item)}
                        menu={menuFor("file", item)}
                      />
                    ))}
                    {loadingMore && [0, 1, 2].map((i) => <RowSkeleton key={`more-${i}`} />)}
                  </ul>
                </div>
              ) : canUpload ? (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center text-sm text-muted transition-colors hover:border-muted hover:text-fg"
                >
                  <IconUpload className="size-6" />
                  <span className="font-medium text-fg">{emptyFiles}</span>
                  <span>{t.dash.dropEmptyHint}</span>
                </button>
              ) : (
                <p className="text-sm text-muted">{emptyFiles}</p>
              )}
              {canLoadMore && files.length > 0 && (
                <div className="flex justify-center">
                  <button type="button" onClick={loadMore} disabled={loadingMore} className="btn btn-secondary">
                    {loadingMore ? t.common.loading : t.dash.showMore}
                  </button>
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
            <p className="flex max-w-full items-center gap-2 truncate rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-fg shadow-xl">
              <IconUpload className="size-4 shrink-0" />
              <span className="truncate">{t.dash.dropHint.replace("{name}", drop.name)}</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
