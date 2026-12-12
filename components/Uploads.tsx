"use client";

/**
 * Upload queue + floating progress panel.
 *
 * Lives in AppShell, so uploads keep going (and stay visible) while the user
 * moves between folders. Files are uploaded one at a time, browser ->
 * Supabase Storage directly, with an XHR so we get progress events (the
 * supabase-js upload has none). The raw body is sent with the MIME type we
 * validated: supabase-js wraps a File in multipart form data, where the
 * browser's own (often empty) file.type wins and the bucket's MIME allowlist
 * can then reject a perfectly valid .doc/.ppt/.pptx.
 *
 * Validation and messages are the same as before (T4); the bucket and the
 * DB trigger `files_quota` remain the real enforcement.
 */

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { browserClient } from "@/lib/supabase/client";
import { convertibleExt, isTooLarge, MAX_UPLOAD_BYTES, QUOTA_BYTES, UPLOAD_TYPES, sniffMatches } from "@/lib/limits";
import { formatSize } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { Dict } from "@/lib/i18n/dictionaries";
import FileTile from "@/components/FileTile";
import { toast } from "@/components/Toasts";
import { IconCheck, IconChevronRight, IconRestore, IconX } from "@/components/Icons";

type Status = "queued" | "uploading" | "saving" | "done" | "error" | "canceled";
/** What became of the PDF made from an uploaded Office document (absent: none was asked for). */
export type ConvertState = "queued" | "running" | "done" | "error" | "in_trash";
type ErrKey =
  | "emptyFile"
  | "tooLarge"
  | "invalidName"
  | "badType"
  | "badContent"
  | "parentNotFound"
  | "quotaExceeded"
  | "nameExists"
  | "uploadFailed"
  | "folderNotSupported";

export type UploadItem = {
  key: string;
  /** null for a dropped folder (rejected) */
  file: File | null;
  name: string;
  size: number;
  folderId: string | null;
  status: Status;
  loaded: number;
  error?: ErrKey;
  /** id of the `files` row, once it exists */
  fileId?: string;
  /** set at enqueue time for .pptx/.ppt/.doc/.docx when "Also create a PDF" is on */
  convert?: ConvertState;
};

/** Is the PDF conversion offered on this deployment, and did the user ask for it? */
type ConvertChoice = { enabled: boolean | null; wanted: boolean };

const ACTIVE: Status[] = ["queued", "uploading", "saving"];
const BUCKET = "lectures";
/** "Also create a PDF": remembered on this device; absent means on (the default). */
const CONVERT_PREF = "lecture-storage:convert-pdf";
const SERVER_CHOICE: ConvertChoice = { enabled: null, wanted: true };

/** Still working: an upload in flight, or a PDF being made from an uploaded file. */
const isBusy = (i: UploadItem) => ACTIVE.includes(i.status) || i.convert === "queued" || i.convert === "running";
/** The PDF of this row is being made (queued behind another conversion, or running now). */
const converting = (i: UploadItem) => i.convert === "queued" || i.convert === "running";

/** Checks that need no network: run at enqueue time so bad files fail instantly. */
function precheck(file: File): { name: string; error?: ErrKey } {
  const name = file.name.trim().replace(/[\/\\]/g, "_");
  if (file.size === 0) return { name, error: "emptyFile" };
  if (file.size > MAX_UPLOAD_BYTES) return { name, error: "tooLarge" };
  if (!name || name.length > 200) return { name: name || file.name, error: "invalidName" };
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!UPLOAD_TYPES[ext]) return { name, error: "badType" };
  return { name };
}

type Sent = { ok: true } | { ok: false; canceled: true } | { ok: false; canceled?: false; tooLarge: boolean };

/** Queue state lives outside React (useSyncExternalStore): no refs read during render. */
const NO_ITEMS: UploadItem[] = [];

class UploadStore {
  private items: UploadItem[] = [];
  private listeners = new Set<() => void>();
  private xhrs = new Map<string, XMLHttpRequest>();
  private running = false;
  private seq = 0;
  private uploadedListeners = new Set<() => void>();
  /** null until the server answered whether it converts to PDF. */
  private choice: ConvertChoice = SERVER_CHOICE;
  private converting = false;
  /** The provider listens here: every row that fails is said on screen (components/Toasts). */
  private failureListeners = new Set<(item: UploadItem, what: "upload" | "convert") => void>();

  onFailure = (listener: (item: UploadItem, what: "upload" | "convert") => void) => {
    this.failureListeners.add(listener);
    return () => {
      this.failureListeners.delete(listener);
    };
  };

  constructor() {
    // Runs in the browser only (the server renders with SERVER_CHOICE).
    try {
      if (typeof window !== "undefined" && window.localStorage.getItem(CONVERT_PREF) === "0") {
        this.choice = { enabled: null, wanted: false };
      }
    } catch {}
    /* private storage blocked: keep the default */
  }

  /** Called after each upload lands (the provider refreshes server components). */
  onUploaded = (l: () => void) => {
    this.uploadedListeners.add(l);
    return () => {
      this.uploadedListeners.delete(l);
    };
  };

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.items;
  // Always the same (empty) list: React compares what this returns between renders.
  getServerSnapshot = (): UploadItem[] => NO_ITEMS;
  getConvertChoice = () => this.choice;
  getServerConvertChoice = (): ConvertChoice => SERVER_CHOICE;

  private set(items: UploadItem[]) {
    this.items = items;
    this.listeners.forEach((l) => l());
  }
  private get(key: string) {
    return this.items.find((i) => i.key === key);
  }
  private update(key: string, patch: Partial<UploadItem>) {
    this.set(this.items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  /** The upload toolbar's "Also create a PDF" checkbox; the choice is remembered on this device. */
  setConvertOn = (wanted: boolean) => {
    try {
      window.localStorage.setItem(CONVERT_PREF, wanted ? "1" : "0");
    } catch {}
    this.choice = { ...this.choice, wanted };
    this.listeners.forEach((l) => l());
  };

  /** Asks the server once whether conversion is available (it decides if the checkbox is shown). */
  probeConvert = async () => {
    if (this.choice.enabled !== null) return;
    try {
      const res = await fetch("/api/convert", { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      this.choice = { ...this.choice, enabled: res.ok && d.enabled === true };
    } catch {
      return; // offline: the next finished upload asks again
    }
    this.listeners.forEach((l) => l());
  };

  /** Files to upload into `folderId`; `folders` = names of dropped directories (rejected with a hint). */
  enqueue = (files: File[], folderId: string | null, folders: string[] = []) => {
    const added: UploadItem[] = [];
    for (const name of folders) {
      added.push({ key: `u${++this.seq}`, file: null, name, size: 0, folderId, status: "error", loaded: 0, error: "folderNotSupported" });
    }
    for (const file of files) {
      const { name, error } = precheck(file);
      added.push({
        key: `u${++this.seq}`,
        file,
        name,
        size: file.size,
        folderId,
        status: error ? "error" : "queued",
        loaded: 0,
        error,
        // An Office document becomes a PDF after it is uploaded (if the server can do it).
        convert: !error && this.choice.wanted && convertibleExt(name) ? "queued" : undefined,
      });
    }
    if (!added.length) return;
    this.set([...this.items, ...added]);
    // Files refused on the spot are failures too: the panel may be minimized.
    for (const item of added) if (item.status === "error") this.report(item.key, "upload");
    void this.pump();
  };

  /** Tells the provider that a row failed; the message is made there, where the language is known. */
  private report(key: string, what: "upload" | "convert") {
    const item = this.get(key);
    if (item) this.failureListeners.forEach((l) => l(item, what));
  }

  cancel = (key: string) => {
    const item = this.get(key);
    if (!item) return;
    const xhr = this.xhrs.get(key);
    if (xhr) xhr.abort(); // onabort marks it canceled
    else if (item.status === "queued" || item.status === "uploading") this.update(key, { status: "canceled" });
  };

  retry = (key: string) => {
    const item = this.get(key);
    if (!item?.file || (item.status !== "error" && item.status !== "canceled")) return;
    const { error } = precheck(item.file);
    this.update(key, { status: error ? "error" : "queued", error, loaded: 0, convert: item.convert ? "queued" : undefined });
    if (error) this.report(key, "upload");
    void this.pump();
  };

  /** "Create the PDF again" after a failed conversion; the upload itself stays done. */
  retryConvert = (key: string) => {
    const item = this.get(key);
    if (!item?.fileId || item.status !== "done") return;
    this.update(key, { convert: "queued" });
    void this.convertNext();
  };

  /** Drops finished rows (uploaded, converted where asked, failed or canceled). */
  clear = () => this.set(this.items.filter(isBusy));

  get active() {
    return this.items.some(isBusy);
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const next = this.items.find((i) => i.status === "queued");
        if (!next) break;
        try {
          await this.run(next.key);
        } catch (e) {
          console.error("upload:", e);
          if (this.get(next.key)?.status !== "canceled") {
            this.update(next.key, { status: "error", error: "uploadFailed" });
            this.report(next.key, "upload");
          }
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async run(key: string) {
    const item = this.get(key);
    if (!item?.file) return;
    const file = item.file;
    const alive = () => this.get(key)?.status === "uploading";
    const fail = (error: ErrKey) => {
      if (!alive()) return;
      this.update(key, { status: "error", error });
      this.report(key, "upload");
    };
    this.update(key, { status: "uploading", loaded: 0, error: undefined });

    const ext = item.name.split(".").pop()!.toLowerCase();
    const type = UPLOAD_TYPES[ext];
    const head = new Uint8Array(await file.slice(0, 8192).arrayBuffer());
    if (!sniffMatches(type.kind, head)) return fail("badContent");

    const supabase = browserClient();
    if (item.folderId) {
      const { data: folder } = await supabase
        .from("folders")
        .select("id")
        .eq("id", item.folderId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!folder) return fail("parentNotFound");
    }
    const { data: used } = await supabase.rpc("storage_used");
    if (typeof used === "number" && used + file.size > QUOTA_BYTES) return fail("quotaExceeded");

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) return fail("uploadFailed");
    if (!alive()) return; // canceled while preparing

    const id = crypto.randomUUID();
    const path = `${session.user.id}/${id}`;
    const sent = await this.send(key, path, file, type.mime, session.access_token);
    if (!sent.ok) {
      if (sent.canceled) this.update(key, { status: "canceled" });
      else fail(sent.tooLarge ? "tooLarge" : "uploadFailed");
      return;
    }

    this.update(key, { status: "saving", loaded: file.size });
    const { error: dbErr } = await supabase.from("files").insert({
      id,
      folder_id: item.folderId,
      name: item.name,
      storage_path: path,
      size_bytes: file.size,
      mime_type: type.mime,
    });
    if (dbErr) {
      // Never leave an orphaned storage object behind a failed row.
      await supabase.storage.from(BUCKET).remove([path]);
      console.error("upload: files row", dbErr);
      this.update(key, {
        status: "error",
        error: dbErr.code === "23505" ? "nameExists" : /quota/i.test(dbErr.message ?? "") ? "quotaExceeded" : "uploadFailed",
      });
      this.report(key, "upload");
      return;
    }
    this.update(key, { status: "done", fileId: id });
    if (item.convert) {
      await this.probeConvert();
      // The original is uploaded either way: its PDF is an extra, never a condition.
      if (this.choice.enabled) {
        this.update(key, { convert: "queued" });
        void this.convertNext();
      } else {
        this.update(key, { convert: undefined });
      }
    }
    this.uploadedListeners.forEach((l) => l());
  }

  /** Conversions run one at a time in the background: they never hold up the uploads. */
  private async convertNext() {
    if (this.converting) return;
    this.converting = true;
    try {
      for (;;) {
        const next = this.items.find((i) => i.convert === "queued" && i.status === "done" && i.fileId);
        if (!next?.fileId) break;
        await this.convertOne(next.key, next.fileId);
      }
    } finally {
      this.converting = false;
    }
  }

  private async convertOne(key: string, fileId: string) {
    this.update(key, { convert: "running" });
    let state: ConvertState = "error";
    try {
      const res = await fetch("/api/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) state = "done";
      else if (d.error === "in_trash") state = "in_trash";
      else if (d.error === "in_progress") state = "running"; // another request is converting it
    } catch {
      /* network error: the row stays "error", the user can retry */
    }
    this.update(key, { convert: state });
    if (state === "error") this.report(key, "convert");
    if (state === "done") this.uploadedListeners.forEach((l) => l()); // show the new PDF row
  }

  private send(key: string, path: string, file: File, mime: string, token: string): Promise<Sent> {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      this.xhrs.set(key, xhr);
      const done = (r: Sent) => {
        this.xhrs.delete(key);
        resolve(r);
      };
      xhr.open("POST", `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`);
      xhr.setRequestHeader("authorization", `Bearer ${token}`);
      xhr.setRequestHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "");
      xhr.setRequestHeader("x-upsert", "false");
      xhr.setRequestHeader("content-type", mime);
      xhr.setRequestHeader("cache-control", "max-age=3600");
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) this.update(key, { loaded: Math.min(e.loaded, file.size) });
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return done({ ok: true });
        let body: { statusCode?: string; error?: string; message?: string; code?: string } = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {}
        console.error("upload: storage", xhr.status, body);
        done({ ok: false, tooLarge: isTooLarge({ status: xhr.status, ...body }) });
      };
      xhr.onerror = () => done({ ok: false, tooLarge: false });
      xhr.onabort = () => done({ ok: false, canceled: true });
      xhr.send(file);
    });
  }
}

const Ctx = createContext<UploadStore | null>(null);

/** enqueue(files, folderId, droppedFolderNames?) */
export function useUploads() {
  const store = useContext(Ctx);
  if (!store) throw new Error("UploadProvider is missing");
  return { enqueue: store.enqueue };
}

/**
 * "Also create a PDF" for the upload toolbar: `enabled` is null until the
 * server answered, then whether this deployment converts documents;
 * `wanted` is the user's choice, remembered on this device.
 */
export function useConvertChoice() {
  const store = useContext(Ctx);
  if (!store) throw new Error("UploadProvider is missing");
  const { enabled, wanted } = useSyncExternalStore(store.subscribe, store.getConvertChoice, store.getServerConvertChoice);
  return { enabled, wanted, setWanted: store.setConvertOn };
}

export function UploadProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [store] = useState(() => new UploadStore());

  // Is this deployment able to make PDFs? Asked once, decides the toolbar checkbox.
  useEffect(() => {
    void store.probeConvert();
  }, [store]);

  // A row that failed is also said on screen (components/Toasts): the panel
  // may be minimized, or the user on another page. Uploads that fail together
  // — a handful of files dropped at once — become one message; the panel
  // lists each of them with its reason.
  useEffect(() => {
    const failed: UploadItem[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = store.onFailure((item, what) => {
      if (what === "convert") {
        toast((t) => t.dash.toastConvertFailed.replace("{name}", item.name));
        return;
      }
      failed.push(item);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        const batch = failed.splice(0);
        if (batch.length === 1) {
          const [one] = batch;
          toast((t) => t.dash.toastUploadFailed.replace("{name}", one.name).replace("{reason}", errorText(t, one.error)));
        } else if (batch.length > 1) {
          toast((t) => t.dash.toastUploadFailedMany.replace("{n}", String(batch.length)));
        }
      }, 1500);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [store]);

  // Show new files as they land; batched so a queue of 10 is not 10 refreshes at once.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = store.onUploaded(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 400);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [store, router]);

  // Pages without a drop zone (Trash, Recent, Starred…): a file dropped there
  // must not make the browser navigate away to open it. Explorer's own
  // handlers call preventDefault first where dropping is supported.
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
      e.preventDefault();
      if (e.type === "dragover") e.dataTransfer.dropEffect = "none";
    };
    document.addEventListener("dragover", guard);
    document.addEventListener("drop", guard);
    return () => {
      document.removeEventListener("dragover", guard);
      document.removeEventListener("drop", guard);
    };
  }, []);

  // Closing the tab mid-upload loses it: ask first.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!store.active) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [store]);

  return (
    <Ctx.Provider value={store}>
      {children}
      <UploadPanel store={store} />
    </Ctx.Provider>
  );
}

function errorText(t: Dict, e: ErrKey | undefined): string {
  switch (e) {
    case "emptyFile":
      return t.dash.emptyFile;
    case "tooLarge":
      return t.dash.tooLarge.replace("{n}", formatSize(MAX_UPLOAD_BYTES));
    case "invalidName":
      return t.errors.invalidName;
    case "badType":
      return t.dash.badType;
    case "badContent":
      return t.dash.badContent;
    case "parentNotFound":
      return t.errors.parentNotFound;
    case "quotaExceeded":
      return t.dash.quotaExceeded;
    case "nameExists":
      return t.errors.nameExists;
    case "folderNotSupported":
      return t.dash.folderNotSupported;
    default:
      return t.dash.uploadFailed;
  }
}

function UploadPanel({ store }: { store: UploadStore }) {
  const t = useT();
  const items = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const [minimized, setMinimized] = useState(false);
  if (!items.length) return null;

  const uploading = items.some((i) => ACTIVE.includes(i.status));
  const active = items.some(isBusy);
  // "x of y uploaded" counts what is (or was) actually going up: not rejected or canceled rows.
  const counted = items.filter((i) => ACTIVE.includes(i.status) || i.status === "done");
  const done = counted.filter((i) => i.status === "done").length;
  const title = uploading
    ? t.dash.uploadsProgress.replace("{done}", String(done)).replace("{total}", String(counted.length))
    : active
      ? t.dash.converting // only PDFs are still being made
      : t.dash.uploadsTitle;

  return (
    <section
      aria-label={t.dash.uploadsTitle}
      className="fixed inset-x-3 bottom-3 z-30 overflow-hidden rounded-xl border bg-page shadow-xl sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-96"
    >
      <div className="flex items-center gap-1 border-b bg-surface px-4 py-2.5">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" aria-live="polite">
          {title}
        </h2>
        <button
          type="button"
          onClick={() => setMinimized((v) => !v)}
          aria-expanded={!minimized}
          aria-label={minimized ? t.dash.expand : t.dash.minimize}
          title={minimized ? t.dash.expand : t.dash.minimize}
          className="icon-btn"
        >
          <IconChevronRight className={`size-4 transition-transform ${minimized ? "-rotate-90" : "rotate-90"}`} />
        </button>
        {!active && (
          <button type="button" onClick={store.clear} aria-label={t.nav.close} title={t.nav.close} className="icon-btn">
            <IconX className="size-4" />
          </button>
        )}
      </div>
      {!minimized && (
        <ul className="max-h-72 divide-y overflow-y-auto">
          {items.map((i) => (
            <UploadRow
              key={i.key}
              item={i}
              t={t}
              onCancel={() => store.cancel(i.key)}
              onRetry={() => store.retry(i.key)}
              onRetryConvert={() => store.retryConvert(i.key)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** What the row says about the PDF of an uploaded Office document ("" when none was asked for). */
function convertText(t: Dict, state: ConvertState | undefined): string {
  switch (state) {
    case "queued":
    case "running":
      return t.dash.converting;
    case "done":
      return t.dash.convertDone;
    case "error":
      return t.dash.convertFailed;
    case "in_trash":
      return t.dash.convertInTrash;
    default:
      return "";
  }
}

function UploadRow({
  item,
  t,
  onCancel,
  onRetry,
  onRetryConvert,
}: {
  item: UploadItem;
  t: Dict;
  onCancel: () => void;
  onRetry: () => void;
  onRetryConvert: () => void;
}) {
  const pct = item.size ? Math.round((item.loaded / item.size) * 100) : 0;
  const sending = item.status === "uploading" || item.status === "saving";
  const pdf = convertText(t, item.convert);
  const status =
    item.status === "queued"
      ? t.dash.uploadWaiting
      : sending
        ? `${pct}% · ${formatSize(item.loaded)} / ${formatSize(item.size)}`
        : item.status === "done"
          ? `${t.dash.uploadDone} · ${formatSize(item.size)}${pdf ? ` · ${pdf}` : ""}`
          : item.status === "canceled"
            ? t.dash.uploadCanceled
            : errorText(t, item.error);
  const canRetry = !!item.file && (item.status === "canceled" || (item.status === "error" && item.error === "uploadFailed"));
  const pdfFailed = item.status === "done" && item.convert === "error";

  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <FileTile name={item.name} small />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={item.name}>
          {item.name}
        </p>
        {(sending || item.status === "queued") && (
          <div
            role="progressbar"
            aria-label={item.name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            className="mt-1 h-1 overflow-hidden rounded-sm bg-surface-2"
          >
            <div className="h-full rounded-sm bg-primary transition-[width] duration-200" style={{ width: `${pct}%` }} />
          </div>
        )}
        <p
          className={`mt-0.5 truncate text-xs ${
            item.status === "error" || item.convert === "error" || item.convert === "in_trash" ? "text-danger" : "text-muted"
          }`}
          title={status}
        >
          {status}
        </p>
      </div>
      {item.status === "done" && item.convert !== "error" && (
        // A document whose PDF is still being made shows the work in progress, not a finished tick.
        converting(item) ? (
          <IconRestore className="size-4 shrink-0 animate-spin text-muted" aria-hidden="true" />
        ) : (
          <IconCheck className="size-4 shrink-0 text-success" />
        )
      )}
      {pdfFailed && (
        <button
          type="button"
          onClick={onRetryConvert}
          aria-label={t.dash.retryConvert}
          title={t.dash.retryConvert}
          className="icon-btn"
        >
          <IconRestore className="size-4" />
        </button>
      )}
      {(item.status === "queued" || item.status === "uploading") && (
        <button type="button" onClick={onCancel} aria-label={t.dash.cancelUpload} title={t.dash.cancelUpload} className="icon-btn">
          <IconX className="size-4" />
        </button>
      )}
      {canRetry && (
        <button type="button" onClick={onRetry} aria-label={t.dash.retryUpload} title={t.dash.retryUpload} className="icon-btn">
          <IconRestore className="size-4" />
        </button>
      )}
    </li>
  );
}
