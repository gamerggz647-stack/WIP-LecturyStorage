/**
 * Which links can be imported, and where the file behind such a link can be
 * downloaded. Pure functions: no network, no database, so every rule can be
 * unit tested on its own (tests/import.test.mjs).
 *
 * The user's link is never fetched as it is. It is read as a description of
 * where a file is ("a Google Drive file with this id"), and from that the
 * app builds the address it will request itself. What comes back from the
 * network is checked again by the route: every redirect, the size, and the
 * bytes of the file themselves.
 */

export type Provider = "google-drive" | "google-docs" | "google-slides" | "onedrive" | "sharepoint" | "dropbox" | "direct";

/** Links that cannot be fetched: the user has to download the file by hand. */
export type ManualProvider = "canva" | "canvas" | "google-other" | "google-folder";

export type ImportPlan =
  /** Fetch `url`; on every hop the host must be one of `hosts` (null: any public host). */
  | { kind: "fetch"; url: string; hosts: readonly string[] | null; filename: string | null; provider: Provider }
  /** Tell the user how to get the file without a link. */
  | { kind: "manual"; provider: ManualProvider }
  | { kind: "error"; code: "not_a_link" | "https_only" | "unsupported" };

/**
 * Hosts each provider may redirect to while it hands out a file. A host is
 * allowed when it is in the list or ends with "." + a list entry. Keep these
 * lists short: they are what stops a link that looks like a Google link from
 * sending the server somewhere else.
 */
const HOSTS: Record<Provider, readonly string[]> = {
  "google-drive": ["drive.google.com", "docs.google.com", "googleusercontent.com"],
  "google-docs": ["docs.google.com", "drive.google.com", "googleusercontent.com"],
  "google-slides": ["docs.google.com", "drive.google.com", "googleusercontent.com"],
  onedrive: ["api.onedrive.com", "onedrive.live.com", "onedrive.com", "live.com", "1drv.ms", "1drv.com", "svc.ms"],
  sharepoint: ["sharepoint.com", "sharepoint-df.com", "1drv.ms", "1drv.com", "svc.ms"],
  dropbox: ["dropbox.com", "dropboxusercontent.com"],
  direct: [],
};

/** Is `hostname` one of `allowed` (or a subdomain of a list entry)? */
export function hostAllowed(hostname: string, allowed: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return allowed.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

/**
 * A redirect to a sign-in page: the file exists, but only for its owner.
 * Detected by host, and for Dropbox by the path (it signs in on the same host).
 */
export function isSignInUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (["accounts.google.com", "login.microsoftonline.com", "login.live.com", "login.microsoft.com"].includes(host)) {
    return true;
  }
  return hostAllowed(host, ["dropbox.com"]) && /^\/login\b/.test(url.pathname);
}

/** Longest link the app reads. */
export const MAX_LINK_LENGTH = 2048;

/** A file id of Google Drive or an Office document id (letters, digits, "-", "_"). */
const ID = "[A-Za-z0-9_-]{10,200}";
const DRIVE_FILE = new RegExp(`^/file/d/(${ID})(?:/|$)`);
const DRIVE_ID_PAGE = /^\/(open|uc|view)$/;
const DRIVE_EXPORT = new RegExp(`^/(document|presentation|spreadsheets|forms|drawings)/d/(${ID})(?:/|$)`);
/** "/drive/folders/<id>" in a link, "/folders/<id>" inside the app. */
const DRIVE_FOLDER = /^\/(?:drive\/)?folders\//;
/** A link to a file itself: the address ends with the file's extension. */
const DIRECT_FILE = /\.(pdf|pptx|docx)$/i;
/**
 * Canvas LMS can run on a school's own address; its file links have this path
 * (not at the start: "/courses/12/files/345/download").
 */
const CANVAS_FILE = /\/files\/\d+\/download(?:$|\/)/;
/** Base64 for a URL: "+" and "/" replaced, "=" padding removed (RFC 4648, section 5). */
const URL_SAFE = (text: string) => text.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Base64 of a text, in the form that is safe inside a URL. */
function base64Url(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return URL_SAFE(btoa(binary));
}

function isId(value: string | null): value is string {
  return !!value && new RegExp(`^${ID}$`).test(value);
}

/** The last part of a path, decoded; null when the path has no name. */
export function lastPathSegment(pathname: string): string | null {
  const last = pathname.split("/").filter(Boolean).pop();
  if (!last) return null;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** Reads the plan for one link pasted by the user. */
export function resolveImport(raw: string): ImportPlan {
  const text = raw.trim();
  // A link with spaces or line breaks inside, or a novel-length one, is not a link.
  if (!text || text.length > MAX_LINK_LENGTH || /\s/.test(text)) return { kind: "error", code: "not_a_link" };

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { kind: "error", code: "not_a_link" };
  }
  if (url.protocol !== "https:") return { kind: "error", code: "https_only" };
  // User name or password in a link, or another port than the standard one.
  if (url.username || url.password || url.port) return { kind: "error", code: "unsupported" };

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const path = url.pathname;
  const fetch = (address: string, provider: Provider, filename: string | null): ImportPlan => ({
    kind: "fetch",
    url: address,
    // A direct link may point at any site; its address is still checked for where it leads.
    hosts: provider === "direct" ? null : HOSTS[provider],
    filename,
    provider,
  });
  // A file shared with an access key ("resourcekey"): without it Google answers 403/404.
  const resourceKey = url.searchParams.get("resourcekey");

  // Google Drive: a file by id.
  if (host === "drive.google.com") {
    const byPath = DRIVE_FILE.exec(path);
    const id = byPath ? byPath[1] : DRIVE_ID_PAGE.test(path) ? url.searchParams.get("id") : null;
    if (isId(id)) {
      const download = new URL("https://drive.google.com/uc");
      download.searchParams.set("export", "download");
      download.searchParams.set("id", id);
      if (resourceKey) download.searchParams.set("resourcekey", resourceKey);
      return fetch(download.href, "google-drive", null);
    }
    if (DRIVE_FOLDER.test(path)) return { kind: "manual", provider: "google-folder" };
    return { kind: "error", code: "unsupported" };
  }

  // Google Docs and Google Slides: a public document can be exported as a PDF.
  if (host === "docs.google.com") {
    const doc = DRIVE_EXPORT.exec(path);
    if (!doc) return { kind: "error", code: "unsupported" };
    const [, type, id] = doc;
    if (type !== "document" && type !== "presentation") return { kind: "manual", provider: "google-other" };
    // The export address of each editor type.
    const exportUrl = new URL(
      type === "document" ? `https://docs.google.com/document/d/${id}/export?format=pdf` : `https://docs.google.com/presentation/d/${id}/export/pdf`,
    );
    if (resourceKey) exportUrl.searchParams.set("resourcekey", resourceKey);
    return fetch(exportUrl.href, type === "document" ? "google-docs" : "google-slides", null);
  }

  // OneDrive: the sharing link itself addresses the file ("shares" interface).
  if (host === "1drv.ms" || host.endsWith(".1drv.ms") || host === "onedrive.live.com" || host.endsWith(".onedrive.com")) {
    return fetch(`https://api.onedrive.com/v1.0/shares/u!${base64Url(text)}/root/content`, "onedrive", null);
  }

  // SharePoint and OneDrive for Business: "download=1" returns the file.
  if (host.endsWith(".sharepoint.com") || host.endsWith(".sharepoint-df.com")) {
    url.searchParams.set("download", "1");
    return fetch(url.href, "sharepoint", null);
  }

  // Dropbox: "dl=1" returns the file instead of a preview page.
  if (hostAllowed(host, HOSTS.dropbox)) {
    url.searchParams.set("dl", "1");
    return fetch(url.href, "dropbox", lastPathSegment(path));
  }

  // Services that need the user's own login, or that have no public file address.
  if (hostAllowed(host, ["canva.com", "canva.cn"])) return { kind: "manual", provider: "canva" };
  if (hostAllowed(host, ["instructure.com", "canvaslms.com"]) || CANVAS_FILE.test(path)) {
    return { kind: "manual", provider: "canvas" };
  }

  // A direct link to a file on any other site.
  if (DIRECT_FILE.test(path)) return fetch(url.href, "direct", lastPathSegment(path));

  return { kind: "error", code: "unsupported" };
}

/** The file name a server sends in its "Content-Disposition" header, or null. */
export function filenameFromDisposition(value: string | null | undefined): string | null {
  if (!value) return null;
  const clean = (name: string) => name.trim().replace(/^"+|"+$/g, "").trim();
  // "filename*=UTF-8''Lecture%201.pdf": the standard form for names outside ASCII.
  const extended = /filename\*\s*=\s*[^']*'[^']*'([^;]*)/i.exec(value);
  if (extended) {
    try {
      const name = clean(decodeURIComponent(extended[1]));
      if (name) return name;
    } catch {
      /* not UTF-8 percent-encoding: try the plain form */
    }
  }
  const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(value);
  if (!plain) return null;
  const raw = clean(plain[1] ?? plain[2] ?? "").replace(/\\(.)/g, "$1");
  if (!raw) return null;
  // Some servers percent-encode the plain form as well.
  try {
    return /%[0-9a-fA-F]{2}/.test(raw) ? clean(decodeURIComponent(raw)) || raw : raw;
  } catch {
    return raw;
  }
}
