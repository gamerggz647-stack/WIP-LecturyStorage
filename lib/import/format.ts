/**
 * The file type of a downloaded document, from its bytes.
 *
 * lib/limits.ts tells a PDF, a ZIP container and an OLE container apart (the
 * same rule as for uploads); lib/import/detect.ts tells which Word or
 * PowerPoint format a ZIP or OLE container holds. Together they are the
 * reason a login page, an error page or a renamed program returned with
 * status 200 is never stored as a lecture. The name and the address of the
 * download are not consulted.
 */
import { sniffMatches } from "@/lib/limits";
import { detectDocument, type DocumentExt, type SniffedKind } from "@/lib/import/detect";

export type DocumentFormat = { ext: DocumentExt } | { error: "not_a_document" };

/** Reads the first 8 KB for the container, the whole file for the part that names the format. */
export function documentFormat(bytes: Uint8Array): DocumentFormat {
  const head = bytes.subarray(0, 8192);
  const kind: SniffedKind | null = sniffMatches("pdf", head)
    ? "pdf"
    : sniffMatches("zip", head)
      ? "zip"
      : sniffMatches("ole", head)
        ? "ole"
        : null;
  // A web page, a picture, a text; or a ZIP or OLE container that is not a Word or PowerPoint document.
  if (!kind) return { error: "not_a_document" };
  const ext = detectDocument(kind, bytes);
  return ext ? { ext } : { error: "not_a_document" };
}
