/**
 * Minimal ZIP reader for the browser (PPTX bundles are ZIPs).
 *
 * Reads the central directory, then inflates each entry with the native
 * DecompressionStream("deflate-raw") — no dependency needed. Supported by
 * Chrome/Edge 103+, Safari 16.4+, Firefox 113+; loadPptx() reports a clear
 * error when the browser is older.
 */
export async function unzip(data: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  if (typeof DecompressionStream === "undefined") throw new Error("no-inflate");

  const buf = new Uint8Array(data);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const files = new Map<string, Uint8Array>();

  // Find the end-of-central-directory record (scan back over a possible
  // trailing comment of at most 64 KiB).
  const minEocd = Math.max(0, buf.length - 22 - 65536);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("bad-zip");

  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true); // central directory offset

  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || view.getUint32(p, true) !== 0x02014b50) throw new Error("bad-zip");
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue; // directory entry

    // Local file header: skip its (own) name + extra fields to the data.
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("bad-zip");
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(start, start + compressedSize);

    if (method === 0) {
      files.set(name, raw);
    } else if (method === 8) {
      files.set(name, await inflateRaw(raw));
    }
    // Anything else (bzip2, zstd…) is not produced by PowerPoint — skip it.
  }

  return files;
}

async function inflateRaw(raw: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
