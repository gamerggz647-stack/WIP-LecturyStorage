/**
 * Guest mode: the limits, the shapes and the small pure helpers that the
 * screen, the phone and the API routes share (see sql/007_guest_mode.sql for
 * the rules that live in the database).
 *
 * This module must stay import-free: it is bundled into client components and
 * loaded on its own by tests/guest.test.mjs.
 */

/** Private bucket for guest PDFs; the size limit lives in sql/007 too. */
export const GUEST_BUCKET = "guest-temp";

/** A room lasts this long, counted from the moment the screen opens it. */
export const GUEST_TTL_SECONDS = 2 * 60 * 60;
/** The screen warns this long before the room closes. */
export const GUEST_WARN_SECONDS = 5 * 60;

/**
 * The presenter's lock is a lease: it is renewed every GUEST_PING_MS and frees
 * itself GUEST_LEASE_SECONDS after the last renewal (a closed tab or a dead
 * battery cannot block the room). Four missed pings are tolerated.
 */
export const GUEST_LEASE_SECONDS = 60;
export const GUEST_PING_MS = 15_000;
/** How often a screen or a phone asks for the state of the room. */
export const GUEST_POLL_MS = 3_000;

// Caps. They protect the project's storage (guest files share it with the
// lectures) and keep one room from crowding out the others.
export const GUEST_MAX_ACTIVE_SESSIONS = 25;
export const GUEST_MAX_GUESTS = 20;
export const GUEST_MAX_FILES = 20;
export const GUEST_MAX_FILES_PER_GUEST = 5;
/** Same as the bucket's file size limit (10 MB). */
export const GUEST_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const GUEST_MAX_SESSION_BYTES = 60 * 1024 * 1024;
/** All rooms together. */
export const GUEST_MAX_TOTAL_BYTES = 250 * 1024 * 1024;
export const GUEST_NAME_MAX = 120;
/** An upload that is not finished after this long gives its place back (and its leftover object is removed). */
export const GUEST_PENDING_MINUTES = 15;

// ---------------------------------------------------------------- join code

/** No 0, 1, I, L or O: they look alike on a classroom screen. 31 symbols. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 6;

/**
 * A fresh join code from a source of random bytes. Bytes that would favour
 * the first symbols (256 is not a multiple of 31) are skipped, so every symbol
 * is equally likely.
 */
export function makeCode(randomBytes: (n: number) => Uint8Array): string {
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let code = "";
  while (code.length < CODE_LENGTH) {
    for (const b of randomBytes(CODE_LENGTH * 2)) {
      if (b < limit && code.length < CODE_LENGTH) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    }
  }
  return code;
}

/** What a person typed (any case, with spaces or dashes) as a code, or null when it cannot be one. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
  return code;
}

/** "K7M4PQ" -> "K7M 4PQ", for reading aloud and on the screen. */
export function formatCode(code: string): string {
  return code.length === CODE_LENGTH ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

// ---------------------------------------------------------------- names, tokens, time

/**
 * A file name that is safe to show: no folders, no control or direction
 * characters (they can make "evil.exe" look like "lexe.pdf"), at most
 * GUEST_NAME_MAX characters, always ending in .pdf (only PDFs are accepted).
 */
export function cleanFileName(raw: unknown): string {
  let s = typeof raw === "string" ? raw : "";
  s = s.split(/[\\/]/).pop() ?? "";
  s = s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  let base = s.replace(/\.pdf$/i, "").replace(/^\.+/, "").trim();
  if (!base) base = "document";
  const chars = Array.from(base);
  if (chars.length > GUEST_NAME_MAX - 4) base = chars.slice(0, GUEST_NAME_MAX - 4).join("").trim();
  return `${base}.pdf`;
}

/** The shape of a guest token: 32 random bytes, base64url (43 characters). */
export function isTokenShape(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);
}

/** 7385 -> "2:03:05", 245 -> "4:05". */
export function formatRemaining(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** 2411724 -> "2.3 MB", 3200 -> "3 KB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------------------------------------------------------------- API shapes

export type GuestFile = { id: string; name: string; size: number; by: number; mine: boolean };

export type GuestPresentation = {
  id: string;
  file_id: string;
  name: string;
  page: number;
  /** Only the screen and the presenting phone get the channel of the live presentation. */
  channel_key: string | null;
  /** A signed address of the file; the server adds it for the screen and the presenting phone. */
  url?: string;
};

/** What GET /api/guest/state returns (the room, as this screen or phone may see it). */
export type GuestState = {
  status: "ok";
  role: "host" | "guest";
  me: { id: string; n: number };
  session: { id: string; code: string; locked: boolean; remaining: number; guests: number };
  files: GuestFile[];
  presenter: { n: number; mine: boolean } | null;
  presentation: GuestPresentation | null;
};

/** The HTTP status of each answer the database functions can give. */
const STATUS_HTTP: Record<string, number> = {
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  expired: 410,
  locked: 423,
  busy: 409,
  full: 409,
  not_presenter: 409,
  limit_files: 409,
  limit_mine: 409,
  limit_bytes: 413,
  full_storage: 503,
};

export function httpFor(status: string): number {
  return STATUS_HTTP[status] ?? 500;
}
