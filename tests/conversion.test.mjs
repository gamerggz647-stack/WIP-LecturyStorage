// Unit tests of the pure conversion helpers (no database, no network):
// the PDF file name, the "which documents can be converted" rule and the
// settings the app reads for the conversion service.
import test from "node:test";
import assert from "node:assert/strict";
import { convertAuthHeaders, convertEndpoint, convertReady, pdfNameFor } from "../lib/conversion.ts";
import { CONVERTIBLE_MIME, convertibleExt, isTooLarge, MAX_UPLOAD_BYTES, sniffMatches } from "../lib/limits.ts";

test("pdfNameFor: replaces the extension with .pdf", () => {
  assert.equal(pdfNameFor("Lecture 1.pptx"), "Lecture 1.pdf");
  assert.equal(pdfNameFor("deck.PPTX"), "deck.pdf");
  assert.equal(pdfNameFor("notes.docx"), "notes.pdf");
  assert.equal(pdfNameFor("slides.ppt"), "slides.pdf");
  assert.equal(pdfNameFor("report.doc"), "report.pdf");
});

test("pdfNameFor: names without a usable stem", () => {
  assert.equal(pdfNameFor("README"), "README.pdf");
  assert.equal(pdfNameFor(".pptx"), "document.pdf"); // extension, but no stem
  assert.equal(pdfNameFor("   .docx"), "document.pdf");
  assert.equal(pdfNameFor("Lecture  .pptx"), "Lecture.pdf"); // no space before .pdf
});

test("pdfNameFor: suffixes for a name that is already taken", () => {
  assert.equal(pdfNameFor("Lecture 1.pptx", 1), "Lecture 1 (PDF).pdf");
  assert.equal(pdfNameFor("Lecture 1.pptx", 2), "Lecture 1 (PDF 2).pdf");
  assert.equal(pdfNameFor("Lecture 1.pptx", 5), "Lecture 1 (PDF 5).pdf");
});

test("pdfNameFor: never longer than 200 characters, always a .pdf name", () => {
  const long = `${"a".repeat(250)}.pptx`;
  for (const n of [0, 1, 2, 12]) {
    const name = pdfNameFor(long, n);
    assert.ok(name.length <= 200, `${n}: ${name.length}`);
    assert.ok(name.endsWith(".pdf"));
  }
  // The suffix survives the cut, the stem gives way.
  assert.equal(pdfNameFor(long, 2).endsWith(" (PDF 2).pdf"), true);
  assert.equal(pdfNameFor(long).length, 200);
});

test("convertibleExt: Office documents only, whatever the letter case", () => {
  assert.equal(convertibleExt("deck.pptx"), "pptx");
  assert.equal(convertibleExt("SLIDES.PPT"), "ppt");
  assert.equal(convertibleExt("notes.Docx"), "docx");
  assert.equal(convertibleExt("report.DOC"), "doc");
  // Not converted: already a PDF, plain text, no extension, only an extension.
  assert.equal(convertibleExt("book.pdf"), null);
  assert.equal(convertibleExt("notes.txt"), null);
  assert.equal(convertibleExt("deck"), null);
  assert.equal(convertibleExt("pptx"), null);
  // Object keys are not extensions.
  assert.equal(convertibleExt("x.constructor"), null);
  assert.equal(convertibleExt("x.hasOwnProperty"), null);
  assert.equal(convertibleExt("x.__proto__"), null);
  assert.equal(convertibleExt(""), null);
});

test("convertibleExt: every extension it returns has a MIME type", () => {
  for (const name of ["a.pptx", "b.ppt", "c.docx", "d.doc"]) {
    const ext = convertibleExt(name);
    assert.ok(ext);
    assert.ok(CONVERTIBLE_MIME[ext].startsWith("application/"));
  }
});

test("isTooLarge: the ways Storage reports a file size limit", () => {
  assert.equal(isTooLarge({ status: 413 }), true);
  assert.equal(isTooLarge({ statusCode: "413" }), true);
  assert.equal(isTooLarge({ code: "EntityTooLarge" }), true);
  assert.equal(isTooLarge({ message: "The object exceeds the maximum allowed size" }), true);
  assert.equal(isTooLarge({ error: "Payload too large" }), true);
  // Other failures are not about the size.
  assert.equal(isTooLarge({ status: 400 }), false);
  assert.equal(isTooLarge({ code: "Duplicate" }), false);
  assert.equal(isTooLarge({ message: "new row violates row-level security policy" }), false);
  assert.equal(isTooLarge({}), false);
});

test("sniffMatches: the conversion service must answer with a PDF", () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.equal(sniffMatches("pdf", enc("%PDF-1.7\n")), true);
  assert.equal(sniffMatches("pdf", enc("%PDF-")), true);
  // An HTML error page, JSON, or nothing at all is not stored.
  assert.equal(sniffMatches("pdf", enc("<html>")), false);
  assert.equal(sniffMatches("pdf", enc('{"error":1}')), false);
  assert.equal(sniffMatches("pdf", new Uint8Array(0)), false);
  assert.equal(sniffMatches("pdf", enc("PDF-")), false);
});

test("sniffMatches: the document formats the conversion accepts", () => {
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 20, 0, 0, 0]); // docx, pptx
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]); // doc, ppt
  assert.equal(sniffMatches("zip", zip), true);
  assert.equal(sniffMatches("ole", ole), true);
  assert.equal(sniffMatches("ole", zip), false);
  assert.equal(sniffMatches("zip", ole), false);
  assert.equal(sniffMatches("zip", zip.subarray(0, 3)), false); // too short to tell
});

test("MAX_UPLOAD_BYTES: the limit the upload size cap documents (10 MB)", () => {
  assert.equal(MAX_UPLOAD_BYTES, 10 * 1024 * 1024);
});

test("convertReady: only a complete http(s) address switches the conversion on", () => {
  const saved = process.env.GOTENBERG_URL;
  try {
    for (const value of [undefined, "", "   ", "localhost:3000", "ftp://x.example", "https://"]) {
      if (value === undefined) delete process.env.GOTENBERG_URL;
      else process.env.GOTENBERG_URL = value;
      assert.equal(convertReady(), false, JSON.stringify(value));
    }
    process.env.GOTENBERG_URL = "http://localhost:3000";
    assert.equal(convertReady(), true);
    process.env.GOTENBERG_URL = "https://gotenberg.example/";
    assert.equal(convertReady(), true);
  } finally {
    if (saved === undefined) delete process.env.GOTENBERG_URL;
    else process.env.GOTENBERG_URL = saved;
  }
});

test("convertEndpoint: the LibreOffice route, without a doubled slash", () => {
  const saved = process.env.GOTENBERG_URL;
  try {
    process.env.GOTENBERG_URL = "https://gotenberg.example";
    assert.equal(convertEndpoint(), "https://gotenberg.example/forms/libreoffice/convert");
    process.env.GOTENBERG_URL = "https://gotenberg.example/";
    assert.equal(convertEndpoint(), "https://gotenberg.example/forms/libreoffice/convert");
    process.env.GOTENBERG_URL = "  https://gotenberg.example/// ";
    assert.equal(convertEndpoint(), "https://gotenberg.example/forms/libreoffice/convert");
  } finally {
    if (saved === undefined) delete process.env.GOTENBERG_URL;
    else process.env.GOTENBERG_URL = saved;
  }
});

test("convertAuthHeaders: the header is sent as configured, or not at all", () => {
  const saved = process.env.GOTENBERG_AUTH;
  try {
    delete process.env.GOTENBERG_AUTH;
    assert.deepEqual(convertAuthHeaders(), {});
    process.env.GOTENBERG_AUTH = "  ";
    assert.deepEqual(convertAuthHeaders(), {});
    process.env.GOTENBERG_AUTH = "Basic dXNlcjpwYXNz";
    assert.deepEqual(convertAuthHeaders(), { Authorization: "Basic dXNlcjpwYXNz" });
  } finally {
    if (saved === undefined) delete process.env.GOTENBERG_AUTH;
    else process.env.GOTENBERG_AUTH = saved;
  }
});
