/**
 * Minimal ZIP reader for the browser (PPTX bundles are ZIPs).
 *
 * Reads the central directory, then inflates each entry with the native
 * DecompressionStream("deflate-raw") — no dependency needed. Supported by
 * Chrome/Edge 103+, Safari 16.4+, Firefox 113+; loadPptx() reports a clear
 * error when the browser is older.
 *
 * Hardened against hostile archives: every offset is bounds-checked, the
 * entry count and the uncompressed sizes are capped (declared sizes are
 * rejected before inflating, real sizes are enforced while inflating), and
 * entries the caller does not need are skipped without being inflated.
 * Limit violations throw Error("zip-limit"); malformed archives Error("bad-zip").
 */

export type UnzipLimits = {
  /** entries in the central directory (all of them, kept or not) */
  maxEntries: number;
  /** uncompressed bytes of one kept entry */
  maxEntryBytes: number;
  /** uncompressed bytes of all kept entries together */
  maxTotalBytes: number;
};

export type UnzipOptions = {
  /** Return false to skip an entry (it is never inflated). */
  filter?: (name: string) => boolean;
  limits?: Partial<UnzipLimits>;
};

export const DEFAULT_UNZIP_LIMITS: UnzipLimits = {
  maxEntries: 2000,
  maxEntryBytes: 40 * 1024 * 1024,
  maxTotalBytes: 150 * 1024 * 1024,
};

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

const bad = () => new Error("bad-zip");
const tooBig = () => new Error("zip-limit");

export async function unzip(data: ArrayBuffer, opts: UnzipOptions = {}): Promise<Map<string, Uint8Array>> {
  if (typeof DecompressionStream === "undefined") throw new Error("no-inflate");
  const limits: UnzipLimits = { ...DEFAULT_UNZIP_LIMITS, ...opts.limits };

  const buf = new Uint8Array(data);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const files = new Map<string, Uint8Array>();
  if (buf.length < 22) throw bad();

  // Find the end-of-central-directory record (scan back over a possible
  // trailing comment of at most 64 KiB).
  const minEocd = Math.max(0, buf.length - 22 - 65535);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw bad();

  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (count > limits.maxEntries) throw tooBig();
  // The central directory lies before the EOCD record (ZIP64 is not supported:
  // its 0xFFFFFFFF markers fail these checks).
  if (cdOffset > eocd || cdSize > eocd - cdOffset) throw bad();
  const cdEnd = cdOffset + cdSize;

  let total = 0;
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cdEnd || view.getUint32(p, true) !== SIG_CENTRAL) throw bad();
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const declaredSize = view.getUint32(p + 24, true); // uncompressed
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const nameEnd = p + 46 + nameLen;
    if (nameEnd > cdEnd) throw bad();
    const name = new TextDecoder().decode(buf.subarray(p + 46, nameEnd));
    p = nameEnd + extraLen + commentLen;
    if (p > cdEnd) throw bad();

    if (name.endsWith("/")) continue; // directory entry
    if (opts.filter && !opts.filter(name)) continue; // not needed: never inflated
    if (method !== 0 && method !== 8) continue; // bzip2, zstd… are not produced by PowerPoint
    if (flags & 0x1) continue; // encrypted

    // Reject on the declared size before doing any work.
    if (declaredSize > limits.maxEntryBytes || total + declaredSize > limits.maxTotalBytes) throw tooBig();

    // Local file header: skip its (own) name + extra fields to the data.
    if (localOffset + 30 > buf.length || view.getUint32(localOffset, true) !== SIG_LOCAL) throw bad();
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    if (start > buf.length || compressedSize > buf.length - start) throw bad();
    const raw = buf.subarray(start, start + compressedSize);

    // The declared size may lie: enforce the real one as well.
    const room = Math.min(limits.maxEntryBytes, limits.maxTotalBytes - total);
    let bytes: Uint8Array;
    if (method === 0) {
      if (raw.length > room) throw tooBig();
      bytes = raw;
    } else {
      bytes = await inflateRaw(raw, room);
    }
    total += bytes.length;
    files.set(name, bytes);
  }

  return files;
}

/** Inflates `raw`, aborting as soon as the output would exceed `limit` bytes. */
async function inflateRaw(raw: Uint8Array, limit: number): Promise<Uint8Array> {
  const stream = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      throw tooBig();
    }
    parts.push(value);
  }
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}
