// Pure helpers of guest mode (lib/guest.ts). Run: node --test tests/guest.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  GUEST_NAME_MAX,
  cleanFileName,
  formatCode,
  formatRemaining,
  formatSize,
  httpFor,
  isTokenShape,
  makeCode,
  normalizeCode,
} from "../lib/guest.ts";

test("the alphabet has 31 symbols and none of the look-alikes", () => {
  assert.equal(CODE_ALPHABET.length, 31);
  assert.equal(new Set(CODE_ALPHABET).size, 31);
  for (const bad of "01ILO") assert.ok(!CODE_ALPHABET.includes(bad), bad);
});

test("makeCode: right length, only alphabet symbols", () => {
  for (let i = 0; i < 200; i++) {
    const c = makeCode((n) => randomBytes(n));
    assert.equal(c.length, CODE_LENGTH);
    for (const ch of c) assert.ok(CODE_ALPHABET.includes(ch));
  }
});

test("makeCode skips biased bytes (>= 248) and maps the rest evenly", () => {
  // 255 and 248 are rejected; 0 -> '2', 30 -> 'Z', 31 -> '2' again
  const feed = [Uint8Array.from([255, 248, 0, 30, 31, 61, 62, 7, 9, 9, 9, 9])];
  const code = makeCode(() => feed[0]);
  assert.equal(code, CODE_ALPHABET[0] + CODE_ALPHABET[30] + CODE_ALPHABET[0] + CODE_ALPHABET[30] + CODE_ALPHABET[0] + CODE_ALPHABET[7]);
});

test("makeCode: every symbol is about equally likely (no modulo bias)", () => {
  const counts = new Map();
  const runs = 40_000;
  for (let i = 0; i < runs; i++) for (const ch of makeCode((n) => randomBytes(n))) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  const expected = (runs * CODE_LENGTH) / 31;
  for (const ch of CODE_ALPHABET) {
    const dev = Math.abs(counts.get(ch) - expected) / expected;
    assert.ok(dev < 0.05, `${ch} off by ${(dev * 100).toFixed(1)}%`);
  }
});

test("normalizeCode accepts what people type and rejects the rest", () => {
  assert.equal(normalizeCode("k7m 4pq"), "K7M4PQ");
  assert.equal(normalizeCode(" K7M-4PQ "), "K7M4PQ");
  assert.equal(normalizeCode("K7M4P"), null); // too short
  assert.equal(normalizeCode("K7M4PQ2"), null); // too long
  assert.equal(normalizeCode("K7M4P0"), null); // 0 is not a symbol
  assert.equal(normalizeCode("K7M4PO"), null); // nor is O
  assert.equal(normalizeCode(null), null);
  assert.equal(normalizeCode(123456), null);
  assert.equal(normalizeCode("K7М4PQ"), null); // Cyrillic М
});

test("formatCode groups in threes", () => {
  assert.equal(formatCode("K7M4PQ"), "K7M 4PQ");
  assert.equal(formatCode("ABC"), "ABC");
});

test("cleanFileName: no folders, no control or direction characters, always .pdf", () => {
  assert.equal(cleanFileName("lecture 1.pdf"), "lecture 1.pdf");
  assert.equal(cleanFileName("Lecture.PDF"), "Lecture.pdf");
  assert.equal(cleanFileName("notes"), "notes.pdf");
  assert.equal(cleanFileName("..\\..\\etc/passwd"), "passwd.pdf");
  assert.equal(cleanFileName("C:\\Users\\me\\slides.pdf"), "slides.pdf");
  assert.equal(cleanFileName("a\u0000b\u0007c.pdf"), "abc.pdf");
  assert.equal(cleanFileName("evil\u202Efdp.exe"), "evilfdp.exe.pdf"); // direction override removed
  assert.equal(cleanFileName("  many   spaces \n here.pdf "), "many spaces here.pdf");
  assert.equal(cleanFileName(""), "document.pdf");
  assert.equal(cleanFileName(".pdf"), "document.pdf");
  assert.equal(cleanFileName("...hidden.pdf"), "hidden.pdf");
  assert.equal(cleanFileName(undefined), "document.pdf");
  assert.equal(cleanFileName({}), "document.pdf");
});

test("cleanFileName: long names are cut to GUEST_NAME_MAX characters (not bytes) and keep .pdf", () => {
  const long = cleanFileName("x".repeat(500) + ".pdf");
  assert.equal(Array.from(long).length, GUEST_NAME_MAX);
  assert.ok(long.endsWith(".pdf"));
  const emoji = cleanFileName("😀".repeat(300) + ".pdf");
  assert.equal(Array.from(emoji).length, GUEST_NAME_MAX);
  assert.ok(!emoji.includes("\ufffd"), "no split surrogate pair");
});

test("isTokenShape", () => {
  assert.ok(isTokenShape(randomBytes(32).toString("base64url")));
  assert.ok(!isTokenShape("short"));
  assert.ok(!isTokenShape("a".repeat(44)));
  assert.ok(!isTokenShape("a".repeat(42) + "+"));
  assert.ok(!isTokenShape(undefined));
});

test("formatRemaining", () => {
  assert.equal(formatRemaining(7385), "2:03:05");
  assert.equal(formatRemaining(7200), "2:00:00");
  assert.equal(formatRemaining(245), "4:05");
  assert.equal(formatRemaining(59), "0:59");
  assert.equal(formatRemaining(-5), "0:00");
  assert.equal(formatRemaining(61.9), "1:01");
});

test("httpFor maps every database answer, and unknown ones to 500", () => {
  assert.equal(httpFor("unauthorized"), 401);
  assert.equal(httpFor("expired"), 410);
  assert.equal(httpFor("busy"), 409);
  assert.equal(httpFor("not_presenter"), 409);
  assert.equal(httpFor("limit_bytes"), 413);
  assert.equal(httpFor("full_storage"), 503);
  assert.equal(httpFor("something-new"), 500);
});

test("formatSize", () => {
  assert.equal(formatSize(2411724), "2.3 MB");
  assert.equal(formatSize(10 * 1024 * 1024), "10.0 MB");
  assert.equal(formatSize(3200), "3 KB");
  assert.equal(formatSize(10), "1 KB");
});
