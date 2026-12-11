/**
 * What kind of document did a download return, and what may it be called?
 * No imports (tests/import.test.mjs loads this file on its own).
 *
 * The app never trusts the name or the address of a downloaded file. The
 * route checks the first bytes with sniffMatches() from lib/limits.ts (the
 * same rule as for uploads), which tells PDF, ZIP and OLE apart. This module
 * narrows that down: a ZIP is a Word or a PowerPoint file only when it holds
 * the part that makes it one, and the same for the older OLE format.
 */

export type DocumentExt = "pdf" | "pptx" | "docx" | "ppt" | "doc";

/** What the first bytes of a file told (sniffMatches in lib/limits.ts). */
export type SniffedKind = "pdf" | "zip" | "ole" | "text";

/** The extension of a sniffed kind that needs no closer look. */
const DIRECT: Partial<Record<SniffedKind, DocumentExt>> = { pdf: "pdf" };

/** Byte sequences that exist only in the matching file format. */
const MARKERS: [SniffedKind, string, DocumentExt][] = [
  // OOXML files are ZIP archives: the names of their parts are stored as plain text.
  ["zip", "word/document.xml", "docx"],
  ["zip", "ppt/presentation.xml", "pptx"],
  // Legacy Office files keep their streams under these names, as UTF-16 text.
  ["ole", "PowerPoint Document", "ppt"],
  ["ole", "WordDocument", "doc"],
];

function ascii(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) out.push(text.charCodeAt(i));
  return out;
}

function utf16le(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out.push(code & 0xff, code >> 8);
  }
  return out;
}

/** Does `needle` occur anywhere in `bytes`? */
export function containsBytes(bytes: Uint8Array, needle: readonly number[]): boolean {
  const last = bytes.length - needle.length;
  const first = needle[0];
  for (let i = 0; i <= last; i++) {
    if (bytes[i] !== first) continue;
    let j = 1;
    while (j < needle.length && bytes[i + j] === needle[j]) j++;
    if (j === needle.length) return true;
  }
  return false;
}

const COMPILED: [SniffedKind, number[], DocumentExt][] = MARKERS.map(([kind, text, ext]) => {
  const codes = kind === "zip" ? ascii(text) : utf16le(text);
  return [kind, codes, ext];
});

/**
 * The file type a downloaded document has, from its bytes.
 * null: the bytes are not a lecture this app can store (a text, a spreadsheet,
 * an archive, a renamed web page…). Nothing is then saved.
 */
export function detectDocument(kind: SniffedKind, bytes: Uint8Array): DocumentExt | null {
  if (DIRECT[kind]) return DIRECT[kind]!;
  for (const [ofKind, needle, ext] of COMPILED) {
    if (ofKind === kind && containsBytes(bytes, needle)) return ext;
  }
  return null;
}

/** Longest part of a name before the extension. */
const MAX_STEM = 100;

/**
 * The name of a file without its extension, made safe for a file name: no
 * path, no control characters, no characters that are not allowed, not
 * hidden, not longer than MAX_STEM characters. Falls back to a plain name.
 */
export function nameStem(name: string | null | undefined): string {
  // A server may send a path instead of a file name: keep the last part only.
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  // A name that is only an extension (".pptx") has no stem.
  const stem = (dot > 0 ? base.slice(0, dot) : dot === 0 ? "" : base)
    .replace(/[\u0000-\u001f\u007f]/g, "") // control characters
    .replace(/[<>:"/\\|?*]/g, "_")
    .trim()
    .replace(/^\.+/, ""); // ".file" would be hidden on Linux
  return [...stem].slice(0, MAX_STEM).join("").trim() || "Imported document";
}

/** "Lecture.pptx" for the first try, then "Lecture (2).pptx", "Lecture (3).pptx"… */
export function fileName(stem: string, ext: string, attempt: number): string {
  return attempt === 0 ? `${stem}.${ext}` : `${stem} (${attempt + 1}).${ext}`;
}
