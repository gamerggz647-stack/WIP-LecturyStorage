// Unit tests of the link import's rules, with no network: which addresses a
// server may connect to, what a pasted link means, what a downloaded file is,
// and how the download follows (or refuses to follow) redirects.
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import "./ts-loader.mjs";
import { ipLiteral, isPublicIp, parseIpv4, parseIpv6 } from "../lib/import/ip.ts";
import { containsBytes, detectDocument, fileName, nameStem } from "../lib/import/detect.ts";
import { filenameFromDisposition, hostAllowed, isSignInUrl, resolveImport } from "../lib/import/providers.ts";

const { safeFetch } = await import("../lib/import/safe-fetch.ts");
const { documentFormat } = await import("../lib/import/format.ts");

const GOOGLE_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz";

// ---------------------------------------------------------------- addresses

test("parseIpv4: four numbers from 0 to 255, nothing else", () => {
  assert.deepEqual(parseIpv4("192.0.2.1"), [192, 0, 2, 1]);
  assert.equal(parseIpv4("1.2.3"), null);
  assert.equal(parseIpv4("1.2.3.4.5"), null);
  assert.equal(parseIpv4("1.2.3.256"), null);
  assert.equal(parseIpv4("1.2.3.x"), null);
  assert.equal(parseIpv4("1.2.3.-1"), null);
  assert.equal(parseIpv4("::1"), null);
});

test("parseIpv6: full, compressed, and the form with an IPv4 address inside", () => {
  const full = parseIpv6("2001:0db8:0000:0000:0000:0000:0000:0001");
  assert.deepEqual(full, [0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(parseIpv6("2001:db8::1"), full);
  assert.deepEqual(parseIpv6("::"), new Array(16).fill(0));
  assert.deepEqual(parseIpv6("::1"), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(parseIpv6("::ffff:192.0.2.1"), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 192, 0, 2, 1]);
  assert.deepEqual(parseIpv6("fe80::1%eth0"), parseIpv6("fe80:0:0:0:0:0:0:1"));
  assert.equal(parseIpv6("1::2::3"), null); // "::" twice
  assert.equal(parseIpv6("12345::"), null);
  assert.equal(parseIpv6("gggg::1"), null);
  assert.equal(parseIpv6("1:2:3"), null); // too few groups and no "::"
  assert.equal(parseIpv6("1:2:3:4:5:6:7:8:9"), null);
  assert.equal(parseIpv6("192.0.2.1"), null);
});

test("isPublicIp: public addresses pass", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "172.15.0.1", "100.63.255.255", "100.128.0.1", "9.9.9.9"]) {
    assert.equal(isPublicIp(ip), true, ip);
  }
  for (const ip of ["2606:4700:4700::1111", "2a00:1450:4001:81b::200e", "2620:fe::fe"]) {
    assert.equal(isPublicIp(ip), true, ip);
  }
});

test("isPublicIp: private, loopback, link-local and metadata addresses are refused", () => {
  const refused = [
    "127.0.0.1",
    "127.8.8.8",
    "10.0.0.1",
    "10.255.255.255",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.1",
    "192.168.1.100",
    "169.254.169.254", // cloud metadata
    "169.254.0.1",
    "0.0.0.0",
    "0.1.2.3",
    "100.64.0.1",
    "100.127.255.254",
    "192.0.0.1",
    "192.0.2.1",
    "198.51.100.7",
    "203.0.113.5",
    "198.18.0.1",
    "198.19.255.255",
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.1",
    "255.255.255.255",
  ];
  for (const ip of refused) assert.equal(isPublicIp(ip), false, ip);
});

test("isPublicIp: IPv6 that is not global is refused", () => {
  const refused = [
    "::",
    "::1",
    "fc00::1",
    "fd12:3456:789a::1",
    "fe80::1",
    "febf::1",
    "ff02::1",
    "2001:db8::1", // documentation
    "3fff::1",
    "2001::1", // Teredo
    "100::1",
    "64:ff9b:1::1", // local NAT64
    "2001:2::1",
  ];
  for (const ip of refused) assert.equal(isPublicIp(ip), false, ip);
});

test("isPublicIp: an IPv4 address hidden inside IPv6 is judged as that IPv4 address", () => {
  for (const ip of ["::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "::ffff:192.168.1.1"]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  assert.equal(isPublicIp("64:ff9b::a00:1"), false); // NAT64 of 10.0.0.1
  assert.equal(isPublicIp("2002:7f00:0001::"), false); // 6to4 of 127.0.0.1
  assert.equal(isPublicIp("2002:c0a8:0101::"), false); // 6to4 of 192.168.1.1
  assert.equal(isPublicIp("::ffff:8.8.8.8"), true);
  assert.equal(isPublicIp("64:ff9b::808:808"), true);
  assert.equal(isPublicIp("2002:0808:0808::"), true);
});

test("isPublicIp: input that is not an address is refused", () => {
  for (const text of ["", "example.com", "999.1.1.1", "1.2.3", "not-an-ip", "0x7f.0.0.1", "2130706433", "[::1]"]) {
    assert.equal(isPublicIp(text), false, text);
  }
});

test("ipLiteral: an address written in a link is told from a name", () => {
  assert.equal(ipLiteral("127.0.0.1"), "127.0.0.1");
  assert.equal(ipLiteral("[::1]"), "::1");
  assert.equal(ipLiteral("[2606:4700::1111]"), "2606:4700::1111");
  assert.equal(ipLiteral("example.com"), null);
  assert.equal(ipLiteral("localhost"), null);
});

test("the URL parser turns the short forms of 127.0.0.1 into an address the rules catch", () => {
  for (const text of ["https://127.1/x.pdf", "https://0x7f.0.0.1/x.pdf", "https://2130706433/x.pdf", "https://0177.0.0.1/x.pdf"]) {
    const host = new URL(text).hostname;
    assert.equal(ipLiteral(host), "127.0.0.1", text);
    assert.equal(isPublicIp(host), false, text);
  }
});

// ------------------------------------------------------------------- links

const GOOGLE_HOSTS = ["drive.google.com", "docs.google.com", "googleusercontent.com"];

test("hostAllowed: the host itself or a subdomain, nothing that merely contains the name", () => {
  assert.equal(hostAllowed("drive.google.com", GOOGLE_HOSTS), true);
  assert.equal(hostAllowed("docs.google.com", GOOGLE_HOSTS), true);
  assert.equal(hostAllowed("googleusercontent.com", GOOGLE_HOSTS), true);
  assert.equal(hostAllowed("doc-0-0-docs.googleusercontent.com", GOOGLE_HOSTS), true);
  assert.equal(hostAllowed("DRIVE.GOOGLE.COM.", GOOGLE_HOSTS), true); // case and a final dot
  assert.equal(hostAllowed("evil.example", GOOGLE_HOSTS), false);
  assert.equal(hostAllowed("drive.google.com.evil.example", GOOGLE_HOSTS), false);
  assert.equal(hostAllowed("notdrive.google.com", GOOGLE_HOSTS), false);
  assert.equal(hostAllowed("googleusercontent.com.evil.example", GOOGLE_HOSTS), false);
});

test("isSignInUrl: a redirect to a sign-in page", () => {
  assert.equal(isSignInUrl(new URL("https://accounts.google.com/ServiceLogin?passive=true")), true);
  assert.equal(isSignInUrl(new URL("https://login.microsoftonline.com/common/oauth2authorize")), true);
  assert.equal(isSignInUrl(new URL("https://login.live.com/")), true);
  assert.equal(isSignInUrl(new URL("https://www.dropbox.com/login?cont=x")), true);
  assert.equal(isSignInUrl(new URL("https://www.dropbox.com/s/abc/file.pdf")), false);
  assert.equal(isSignInUrl(new URL("https://example.com/login")), false);
  assert.equal(isSignInUrl(new URL("https://dropbox.com.evil.example/login")), false);
});

test("resolveImport: text that is not a link", () => {
  assert.deepEqual(resolveImport(""), { kind: "error", code: "not_a_link" });
  assert.deepEqual(resolveImport("   "), { kind: "error", code: "not_a_link" });
  assert.deepEqual(resolveImport("hello"), { kind: "error", code: "not_a_link" });
  assert.deepEqual(resolveImport("https://"), { kind: "error", code: "not_a_link" });
  assert.deepEqual(resolveImport("https://example.com/a pdf.pdf"), { kind: "error", code: "not_a_link" });
  assert.deepEqual(resolveImport(`https://example.com/${"a".repeat(2100)}.pdf`), { kind: "error", code: "not_a_link" });
});

test("resolveImport: only https, without user, password or another port", () => {
  assert.deepEqual(resolveImport("http://example.com/a.pdf"), { kind: "error", code: "https_only" });
  assert.deepEqual(resolveImport("ftp://example.com/a.pdf"), { kind: "error", code: "https_only" });
  assert.deepEqual(resolveImport("javascript:alert(1)"), { kind: "error", code: "https_only" });
  assert.deepEqual(resolveImport("file:///etc/passwd.pdf"), { kind: "error", code: "https_only" });
  assert.deepEqual(resolveImport("https://user:password@example.com/a.pdf"), { kind: "error", code: "unsupported" });
  assert.deepEqual(resolveImport("https://example.com:8443/a.pdf"), { kind: "error", code: "unsupported" });
});

test("resolveImport: Google Drive files are downloaded by their id", () => {
  const byPath = resolveImport(`https://drive.google.com/file/d/${GOOGLE_ID}/view?usp=sharing`);
  assert.equal(byPath.kind, "fetch");
  assert.equal(byPath.url, `https://drive.google.com/uc?export=download&id=${GOOGLE_ID}`);
  assert.equal(byPath.provider, "google-drive");
  assert.deepEqual(byPath.hosts, ["drive.google.com", "docs.google.com", "googleusercontent.com"]);
  assert.equal(byPath.filename, null);

  const byId = resolveImport(`https://drive.google.com/open?id=${GOOGLE_ID}`);
  assert.equal(byId.url, byPath.url);
  assert.deepEqual(resolveImport(`https://drive.google.com/uc?export=download&id=${GOOGLE_ID}`), byPath);

  // A file shared with an access key needs it, or Google refuses.
  const keyed = resolveImport(`https://drive.google.com/file/d/${GOOGLE_ID}/view?resourcekey=0-abc_-XYZ`);
  assert.equal(keyed.url, `https://drive.google.com/uc?export=download&id=${GOOGLE_ID}&resourcekey=0-abc_-XYZ`);
});

test("resolveImport: Google Drive links that are not one file", () => {
  assert.deepEqual(resolveImport("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUv"), {
    kind: "manual",
    provider: "google-folder",
  });
  assert.deepEqual(resolveImport("https://drive.google.com/"), { kind: "error", code: "unsupported" });
  // Too short to be a file id.
  assert.deepEqual(resolveImport("https://drive.google.com/open?id=abc"), { kind: "error", code: "unsupported" });
  // An id with characters that have no place in one.
  assert.deepEqual(resolveImport("https://drive.google.com/file/d/1AbCdEfGhIj../view"), { kind: "error", code: "unsupported" });
});

test("resolveImport: Google Docs and Slides are exported as PDF", () => {
  const docs = resolveImport(`https://docs.google.com/document/d/${GOOGLE_ID}/edit?usp=sharing`);
  assert.equal(docs.kind, "fetch");
  assert.equal(docs.url, `https://docs.google.com/document/d/${GOOGLE_ID}/export?format=pdf`);
  assert.equal(docs.provider, "google-docs");

  const slides = resolveImport(`https://docs.google.com/presentation/d/${GOOGLE_ID}/edit#slide=id.p`);
  assert.equal(slides.url, `https://docs.google.com/presentation/d/${GOOGLE_ID}/export/pdf`);
  assert.equal(slides.provider, "google-slides");

  for (const type of ["spreadsheets", "forms", "drawings"]) {
    assert.deepEqual(resolveImport(`https://docs.google.com/${type}/d/${GOOGLE_ID}/edit`), {
      kind: "manual",
      provider: "google-other",
    });
  }
  assert.deepEqual(resolveImport("https://docs.google.com/"), { kind: "error", code: "unsupported" });
});

test("resolveImport: OneDrive and SharePoint", () => {
  const short = "https://1drv.ms/x/s!Axyz1234567890abc?e=AbCdEf";
  const onedrive = resolveImport(short);
  assert.equal(onedrive.kind, "fetch");
  assert.equal(onedrive.provider, "onedrive");
  const expected = `https://api.onedrive.com/v1.0/shares/u!${Buffer.from(short).toString("base64url")}/root/content`;
  assert.equal(onedrive.url, expected);
  assert.ok(onedrive.hosts.includes("api.onedrive.com"));

  const live = resolveImport("https://onedrive.live.com/redir?resid=ABC123&authkey=!xyz");
  assert.equal(live.provider, "onedrive");
  assert.match(live.url, /^https:\/\/api\.onedrive\.com\/v1\.0\/shares\/u![A-Za-z0-9_-]+\/root\/content$/);

  const share = "https://contoso-my.sharepoint.com/:x:/g/personal/user_contoso_com/EXyz123?e=AbCdEf";
  const sp = resolveImport(share);
  assert.equal(sp.kind, "fetch");
  assert.equal(sp.url, `${share}&download=1`);
  assert.equal(sp.provider, "sharepoint");
  // An existing "download" value is replaced, not doubled.
  assert.equal(resolveImport("https://contoso.sharepoint.com/:b:/g/xyz?download=0&e=a").url, "https://contoso.sharepoint.com/:b:/g/xyz?download=1&e=a");
});

test("resolveImport: Dropbox asks for the file instead of a preview page", () => {
  const plan = resolveImport("https://www.dropbox.com/s/1a2b3c4d5e/Lecture%201.pdf?dl=0");
  assert.equal(plan.kind, "fetch");
  assert.equal(plan.url, "https://www.dropbox.com/s/1a2b3c4d5e/Lecture%201.pdf?dl=1");
  assert.equal(plan.provider, "dropbox");
  assert.equal(plan.filename, "Lecture 1.pdf");
  // A link that already is a download link stays as it is.
  const direct = resolveImport("https://dl.dropboxusercontent.com/s/1a2b3c4d5e/deck.pptx");
  assert.equal(direct.url, "https://dl.dropboxusercontent.com/s/1a2b3c4d5e/deck.pptx?dl=1");
  assert.equal(direct.filename, "deck.pptx");
});

test("resolveImport: services without a public file address ask for a manual download", () => {
  assert.deepEqual(resolveImport("https://www.canva.com/design/ABC123/edit"), { kind: "manual", provider: "canva" });
  assert.deepEqual(resolveImport("https://canva.com/design/ABC123"), { kind: "manual", provider: "canva" });
  assert.deepEqual(resolveImport("https://school.instructure.com/files/12345/download?download_frd=1"), {
    kind: "manual",
    provider: "canvas",
  });
  // Canvas on the school's own address: known by its file path.
  assert.deepEqual(resolveImport("https://lms.school.edu/courses/12/files/345/download?wrap=1"), {
    kind: "manual",
    provider: "canvas",
  });
  // A Canva look-alike is nothing special.
  assert.notEqual(resolveImport("https://canva.com.evil.example/design/x").kind, "manual");
});

test("resolveImport: a direct link to a file on any site", () => {
  const plan = resolveImport("https://example.edu/materials/lecture-notes.PDF?token=abc");
  assert.equal(plan.kind, "fetch");
  assert.equal(plan.url, "https://example.edu/materials/lecture-notes.PDF?token=abc");
  assert.equal(plan.hosts, null); // any public host
  assert.equal(plan.filename, "lecture-notes.PDF");
  assert.equal(resolveImport("https://example.edu/a.pptx").provider, "direct");
  assert.equal(resolveImport("https://example.edu/a.docx").kind, "fetch");
  // Other file types and pages are not imported from an unknown site.
  assert.deepEqual(resolveImport("https://example.edu/archive.zip"), { kind: "error", code: "unsupported" });
  assert.deepEqual(resolveImport("https://example.edu/page.html"), { kind: "error", code: "unsupported" });
  assert.deepEqual(resolveImport("https://example.edu/"), { kind: "error", code: "unsupported" });
  assert.deepEqual(resolveImport("https://example.edu/files.pdf/page"), { kind: "error", code: "unsupported" });
});

test("filenameFromDisposition: both forms of the header", () => {
  assert.equal(filenameFromDisposition('attachment; filename="Lecture 1.pdf"'), "Lecture 1.pdf");
  assert.equal(filenameFromDisposition("attachment; filename=deck.pptx"), "deck.pptx");
  assert.equal(filenameFromDisposition("attachment; filename=Lecture%201.pdf"), "Lecture 1.pdf");
  assert.equal(filenameFromDisposition("attachment; filename*=UTF-8''%D0%9B%D0%B5%D0%BA%D1%86%D0%B8%D1%8F%202.pdf"), "Лекция 2.pdf");
  assert.equal(filenameFromDisposition('attachment; filename="x.pdf"; filename*=utf-8\'\'%D0%A2%D0%B5%D1%81%D1%82.pdf'), "Тест.pdf");
  assert.equal(filenameFromDisposition('attachment; filename="a\\"b.pdf"'), 'a"b.pdf');
  // Nothing usable.
  assert.equal(filenameFromDisposition(null), null);
  assert.equal(filenameFromDisposition(""), null);
  assert.equal(filenameFromDisposition("inline"), null);
  assert.equal(filenameFromDisposition("attachment; filename="), null);
  assert.equal(filenameFromDisposition('attachment; filename=""'), null);
  assert.equal(filenameFromDisposition("attachment; filename*=UTF-8''%E2%28%A1.pdf"), null); // broken encoding
});

// ------------------------------------------------------------- file content

const enc = (text) => new TextEncoder().encode(text);
const utf16 = (text) => {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i * 2] = code & 0xff;
    out[i * 2 + 1] = code >> 8;
  }
  return out;
};
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  for (let offset = 0, i = 0; i < parts.length; i++) {
    out.set(parts[i], offset);
    offset += parts[i].length;
  }
  return out;
};

test("containsBytes: a sequence inside a file, at the start, the end or not at all", () => {
  const bytes = enc("hello world");
  assert.equal(containsBytes(bytes, enc("world")), true);
  assert.equal(containsBytes(enc("world"), enc("world")), true);
  assert.equal(containsBytes(enc("wor"), enc("world")), false);
  assert.equal(containsBytes(bytes, enc("World")), false);
  assert.equal(containsBytes(bytes, enc("hello world!")), false);
  // Nothing to find is found nowhere.
  assert.equal(containsBytes(bytes, enc("")), false);
});

test("detectDocument: from the bytes, not from the name", () => {
  assert.equal(detectDocument("pdf", enc("%PDF-1.7")), "pdf");
  assert.equal(detectDocument("text", enc("hello")), null);

  const zipHead = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
  assert.equal(detectDocument("zip", join(zipHead, enc("x [Content_Types].xml y word/document.xml z"))), "docx");
  assert.equal(detectDocument("zip", join(zipHead, enc("ppt/presentation.xml"))), "pptx");
  // A ZIP that is neither (a spreadsheet, an archive) is not a lecture.
  assert.equal(detectDocument("zip", join(zipHead, enc("xl/workbook.xml"))), null);
  assert.equal(detectDocument("zip", zipHead), null);

  const oleHead = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  assert.equal(detectDocument("ole", join(oleHead, utf16("\u0001Table"), utf16("WordDocument"))), "doc");
  assert.equal(detectDocument("ole", join(oleHead, utf16("PowerPoint Document"))), "ppt");
  // The names must be UTF-16 text; the same words in 8-bit text do not count.
  assert.equal(detectDocument("ole", join(oleHead, enc("WordDocument"))), null);
  assert.equal(detectDocument("ole", oleHead), null);
  // A spreadsheet in the same container format.
  assert.equal(detectDocument("ole", join(oleHead, utf16("Workbook"))), null);
});

test("nameStem: a safe name without extension", () => {
  assert.equal(nameStem("Lecture 1.pdf"), "Lecture 1");
  assert.equal(nameStem("deck.PPTX"), "deck");
  assert.equal(nameStem("no-extension"), "no-extension");
  assert.equal(nameStem(".pptx"), "Imported document");
  assert.equal(nameStem("  Spaces  around.docx  "), "Spaces  around");
  // Only the file name of a path.
  assert.equal(nameStem("C:\\Users\\me\\lecture.pdf"), "lecture");
  assert.equal(nameStem("../../etc/passwd.pdf"), "passwd");
  // Characters a file name cannot hold.
  assert.equal(nameStem('a<b>c:d"e|f?g*h*i*j.pdf'), "a_b_c_d_e_f_g_h_i_j");
  assert.equal(nameStem("line\nbreak\u0000.pdf"), "linebreak");
  // Not hidden, not endless.
  assert.equal(nameStem("...hidden.pdf"), "hidden");
  assert.equal([...nameStem(`${"д".repeat(300)}.pdf`)].length, 100);
  // Nothing usable.
  assert.equal(nameStem(""), "Imported document");
  assert.equal(nameStem("   "), "Imported document");
  assert.equal(nameStem(null), "Imported document");
  assert.equal(nameStem("///"), "Imported document");
});

test("fileName: the first name, then a number in brackets", () => {
  assert.equal(fileName("Lecture", "pptx", 0), "Lecture.pptx");
  assert.equal(fileName("Lecture", "pptx", 1), "Lecture (2).pptx");
  assert.equal(fileName("Lecture", "pptx", 4), "Lecture (5).pptx");
});

test("documentFormat: what a download may be stored as, from its bytes alone", () => {
  const zipHead = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
  const oleHead = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  assert.deepEqual(documentFormat(enc("%PDF-1.7\n1 0 obj")), { ext: "pdf" });
  assert.deepEqual(documentFormat(join(zipHead, enc("word/document.xml"))), { ext: "docx" });
  assert.deepEqual(documentFormat(join(zipHead, enc("ppt/presentation.xml"))), { ext: "pptx" });
  assert.deepEqual(documentFormat(join(oleHead, utf16("PowerPoint Document"))), { ext: "ppt" });
  assert.deepEqual(documentFormat(join(oleHead, utf16("WordDocument"))), { ext: "doc" });

  // A sign-in page or an error page, sent with status 200 for a document's address.
  const page = enc("<html><body>Sign in to see this file</body></html>");
  assert.deepEqual(documentFormat(page), { error: "not_a_document" });
  // A page that mentions a PDF is still a page.
  assert.deepEqual(documentFormat(enc("<a href='lecture.pdf'>Download</a>")), { error: "not_a_document" });
  // An empty answer, a text, a spreadsheet in either container format.
  assert.deepEqual(documentFormat(new Uint8Array()), { error: "not_a_document" });
  assert.deepEqual(documentFormat(enc("plain text")), { error: "not_a_document" });
  assert.deepEqual(documentFormat(join(zipHead, enc("xl/workbook.xml"))), { error: "not_a_document" });
  assert.deepEqual(documentFormat(join(oleHead, utf16("Workbook"))), { error: "not_a_document" });
});

// ---------------------------------------------------------------- download

/** A network with recorded calls: `routes` by full address, `addresses` by host name. */
function fakeNetwork(routes, addresses = {}) {
  const calls = [];
  const request = (url, options, callback) => {
    const target = url instanceof URL ? url : new URL(url);
    calls.push({ url: target.href, options });
    const req = new EventEmitter();
    req.end = () => {
      const route = routes[target.href];
      queueMicrotask(() => {
        if (!route) return req.emit("error", Object.assign(new Error("no route"), { code: "ENOTFOUND" }));
        if (route.error) return req.emit("error", route.error);
        const res = Readable.from(route.chunks ?? [Buffer.from(route.body ?? "")]);
        res.statusCode = route.status ?? 200;
        res.headers = route.headers ?? {};
        callback(res);
      });
    };
    return req;
  };
  const lookup = async (hostname) => {
    if (!(hostname in addresses)) throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    return addresses[hostname];
  };
  return { deps: { request, lookup }, calls };
}

const PUBLIC = [{ address: "93.184.216.34", family: 4 }];
const OPTS = { hosts: null, maxBytes: 1024, timeoutMs: 1000, maxRedirects: 3 };
const abortError = () => Object.assign(new Error("aborted"), { name: "AbortError" });

test("safeFetch: downloads a file and connects only to the address that was checked", async () => {
  const net = fakeNetwork(
    { "https://example.com/a.pdf": { body: "%PDF-1.4", headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="a.pdf"' } } },
    { "example.com": PUBLIC },
  );
  const result = await safeFetch("https://example.com/a.pdf", OPTS, net.deps);
  assert.equal(result.ok, true);
  assert.equal(enc("%PDF-1.4").length, result.bytes.length);
  assert.equal(String.fromCharCode(...result.bytes), "%PDF-1.4");
  assert.equal(result.contentType, "application/pdf");
  assert.equal(result.disposition, 'attachment; filename="a.pdf"');

  // The connection is told which address to use, instead of looking the name up again.
  const { options } = net.calls[0];
  assert.equal(typeof options.lookup, "function");
  const single = await new Promise((resolve) => options.lookup("example.com", {}, (err, address, family) => resolve({ err, address, family })));
  assert.deepEqual(single, { err: null, address: "93.184.216.34", family: 4 });
  const all = await new Promise((resolve) => options.lookup("example.com", { all: true }, (err, list) => resolve({ err, list })));
  assert.deepEqual(all, { err: null, list: [{ address: "93.184.216.34", family: 4 }] });
  assert.equal(options.method, "GET");
  assert.equal(options.headers.accept, "*/*");
});

test("safeFetch: a private address is refused before any connection is made", async () => {
  for (const address of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "172.16.0.1", "::1", "fe80::1", "fd00::1"]) {
    const net = fakeNetwork({ "https://files.example/a.pdf": { body: "%PDF-1.4" } }, { "files.example": [{ address, family: address.includes(":") ? 6 : 4 }] });
    const result = await safeFetch("https://files.example/a.pdf", OPTS, net.deps);
    assert.deepEqual(result, { ok: false, code: "blocked_address" }, address);
    assert.equal(net.calls.length, 0, address);
  }
});

test("safeFetch: one private answer among several is enough to refuse", async () => {
  const net = fakeNetwork(
    { "https://files.example/a.pdf": { body: "%PDF-1.4" } },
    { "files.example": [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.5", family: 4 }] },
  );
  assert.deepEqual(await safeFetch("https://files.example/a.pdf", OPTS, net.deps), { ok: false, code: "blocked_address" });
  assert.equal(net.calls.length, 0);
});

test("safeFetch: an address written in the link is not resolved, only checked", async () => {
  const net = fakeNetwork({ "https://8.8.8.8/a.pdf": { body: "%PDF-1.4" } });
  assert.equal((await safeFetch("https://8.8.8.8/a.pdf", OPTS, net.deps)).ok, true);
  assert.equal(net.calls.length, 1);
  assert.deepEqual(await safeFetch("https://127.0.0.1/a.pdf", OPTS, net.deps), { ok: false, code: "blocked_address" });
  assert.deepEqual(await safeFetch("https://[::1]/a.pdf", OPTS, net.deps), { ok: false, code: "blocked_address" });
  assert.deepEqual(await safeFetch("https://169.254.169.254/latest/meta-data/a.pdf", OPTS, net.deps), { ok: false, code: "blocked_address" });
  // Still one connection: to the public address.
  assert.equal(net.calls.length, 1);
});

test("safeFetch: http, a name that does not resolve, and a wrong answer", async () => {
  const net = fakeNetwork({ "https://example.com/a.pdf": { body: "%PDF-1.4" } }, { "example.com": PUBLIC });
  assert.deepEqual(await safeFetch("http://example.com/a.pdf", OPTS, net.deps), { ok: false, code: "https_only" });
  assert.deepEqual(await safeFetch("https://user:pw@example.com/a.pdf", OPTS, net.deps), { ok: false, code: "invalid_url" });
  assert.deepEqual(await safeFetch("nonsense", OPTS, net.deps), { ok: false, code: "invalid_url" });
  assert.equal(net.calls.length, 0);
  assert.deepEqual(await safeFetch("https://nowhere.example/a.pdf", OPTS, net.deps), { ok: false, code: "dns_failed" });
  const refused = fakeNetwork({ "https://example.com/a.pdf": { body: "%PDF-1.4" } }, { "example.com": [] });
  assert.deepEqual(await safeFetch("https://example.com/a.pdf", OPTS, refused.deps), { ok: false, code: "dns_failed" });
});

test("safeFetch: every redirect is checked like the first address", async () => {
  const hosts = ["provider.example"];
  const net = fakeNetwork(
    {
      "https://provider.example/file": { status: 302, headers: { location: "https://cdn.provider.example/file.bin" } },
      "https://cdn.provider.example/file.bin": { body: "%PDF-1.4" },
    },
    { "provider.example": PUBLIC, "cdn.provider.example": PUBLIC },
  );
  const result = await safeFetch("https://provider.example/file", { ...OPTS, hosts }, net.deps);
  assert.equal(result.ok, true);
  assert.equal(net.calls.length, 2);

  // A redirect that leaves the provider's hosts.
  const away = fakeNetwork(
    { "https://provider.example/file": { status: 302, headers: { location: "https://evil.example/a.pdf" } } },
    { "provider.example": PUBLIC, "evil.example": PUBLIC },
  );
  assert.deepEqual(await safeFetch("https://provider.example/file", { ...OPTS, hosts }, away.deps), { ok: false, code: "host_not_allowed" });
  assert.equal(away.calls.length, 1);

  // The first host is public, the redirect target resolves to a private address.
  const rebind = fakeNetwork(
    {
      "https://provider.example/file": { status: 302, headers: { location: "https://inner.provider.example/a.pdf" } },
      "https://inner.provider.example/a.pdf": { body: "secret" },
    },
    { "provider.example": PUBLIC, "inner.provider.example": [{ address: "192.168.0.2", family: 4 }] },
  );
  assert.deepEqual(await safeFetch("https://provider.example/file", { ...OPTS, hosts: ["provider.example"] }, rebind.deps), {
    ok: false,
    code: "blocked_address",
  });
  assert.equal(rebind.calls.length, 1);

  // A redirect back to http.
  const downgrade = fakeNetwork(
    { "https://provider.example/file": { status: 302, headers: { location: "http://provider.example/a.pdf" } } },
    { "provider.example": PUBLIC },
  );
  assert.deepEqual(await safeFetch("https://provider.example/file", { ...OPTS, hosts }, downgrade.deps), { ok: false, code: "https_only" });
});

test("safeFetch: relative redirects and a missing location", async () => {
  const net = fakeNetwork(
    {
      "https://example.com/start": { status: 301, headers: { location: "/files/a.pdf" } },
      "https://example.com/files/a.pdf": { body: "%PDF-1.4" },
    },
    { "example.com": PUBLIC },
  );
  assert.equal((await safeFetch("https://example.com/start", OPTS, net.deps)).ok, true);
  const missing = fakeNetwork({ "https://example.com/start": { status: 302, headers: {} } }, { "example.com": PUBLIC });
  assert.deepEqual(await safeFetch("https://example.com/start", OPTS, missing.deps), { ok: false, code: "network" });
});

test("safeFetch: a redirect to a sign-in page means the file is not public", async () => {
  const net = fakeNetwork(
    { "https://drive.google.com/uc": { status: 302, headers: { location: "https://accounts.google.com/ServiceLogin?passive=true" } } },
    { "drive.google.com": PUBLIC },
  );
  const hosts = ["drive.google.com", "docs.google.com", "googleusercontent.com"];
  // Reported as private, although the sign-in host is not on the list either.
  assert.deepEqual(await safeFetch("https://drive.google.com/uc", { ...OPTS, hosts }, net.deps), { ok: false, code: "private_link" });
});

test("safeFetch: at most as many redirects as allowed", async () => {
  const routes = {};
  for (let i = 0; i <= 4; i++) routes[`https://example.com/hop${i}`] = { status: 302, headers: { location: `/hop${i + 1}` } };
  routes["https://example.com/hop5"] = { body: "%PDF-1.4" };
  const net = fakeNetwork(routes, { "example.com": PUBLIC });
  // Three redirects: hop0 -> hop1 -> hop2 -> hop3 -> file at hop4? No: the fourth request must be the file.
  assert.deepEqual(await safeFetch("https://example.com/hop0", { ...OPTS, maxRedirects: 3 }, net.deps), { ok: false, code: "too_many_redirects" });
  assert.equal(net.calls.length, 4); // the start and three redirects were followed
  const ok = fakeNetwork(routes, { "example.com": PUBLIC });
  routes["https://example.com/hop3"] = { body: "%PDF-1.4" };
  assert.equal((await safeFetch("https://example.com/hop0", { ...OPTS, maxRedirects: 3 }, ok.deps)).ok, true);
});

test("safeFetch: HTTP answers other than 200", async () => {
  const cases = [
    [401, "private_link"],
    [403, "private_link"],
    [404, "not_found"],
    [410, "network"],
    [500, "network"],
    [204, "network"],
  ];
  for (const [status, code] of cases) {
    const net = fakeNetwork({ "https://example.com/a.pdf": { status, body: "x" } }, { "example.com": PUBLIC });
    assert.deepEqual(await safeFetch("https://example.com/a.pdf", OPTS, net.deps), { ok: false, code }, String(status));
  }
});

test("safeFetch: the size limit is a hard stop, with or without a declared size", async () => {
  // Declared.
  const declared = fakeNetwork(
    { "https://example.com/a.pdf": { headers: { "content-length": "2048" }, body: "%PDF-1.4" } },
    { "example.com": PUBLIC },
  );
  assert.deepEqual(await safeFetch("https://example.com/a.pdf", OPTS, declared.deps), { ok: false, code: "too_large" });
  // Lied about: declared small, sends more.
  let pulled = 0;
  const chunk = Buffer.alloc(600, 65);
  const lying = {
    request: (url, options, callback) => {
      const req = new EventEmitter();
      req.end = () =>
        queueMicrotask(() => {
          const res = new Readable({
            read() {
              pulled++;
              if (this.destroyed || pulled > 10) this.push(null);
              else this.push(chunk);
            },
          });
          res.statusCode = 200;
          res.headers = { "content-length": "10" };
          callback(res);
        });
      return req;
    },
    lookup: async () => PUBLIC,
  };
  assert.deepEqual(await safeFetch("https://example.com/a.pdf", OPTS, lying), { ok: false, code: "too_large" });
  // No size declared: counted while reading.
  const streamed = fakeNetwork(
    { "https://example.com/a.pdf": { chunks: [Buffer.alloc(700, 65), Buffer.alloc(700, 65)] } },
    { "example.com": PUBLIC },
  );
  assert.deepEqual(await safeFetch("https://example.com/a.pdf", OPTS, streamed.deps), { ok: false, code: "too_large" });
  const fits = fakeNetwork(
    { "https://example.com/a.pdf": { chunks: [Buffer.from("%PD"), Buffer.from("F-1.4")] } },
    { "example.com": PUBLIC },
  );
  const result = await safeFetch("https://example.com/a.pdf", OPTS, fits.deps);
  assert.equal(String.fromCharCode(...result.bytes), "%PDF-1.4");
});

test("safeFetch: timeouts and connection failures", async () => {
  const timeout = fakeNetwork({ "https://example.com/a.pdf": { error: abortError() } }, { "example.com": PUBLIC });
  assert.deepEqual(await safeFetch("https://example.com/a.pdf", OPTS, timeout.deps), { ok: false, code: "timeout" });
  const refused = fakeNetwork(
    { "https://example.com/a.pdf": { error: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }) } },
    { "example.com": PUBLIC },
  );
  assert.deepEqual(await safeFetch("https://example.com/a.pdf", OPTS, refused.deps), { ok: false, code: "network" });
  // A request that never answers is cut off by the clock: the route hands the
  // request a signal, and the request ends with an error when it fires.
  const hanging = {
    request: (url, options) => {
      const req = new EventEmitter();
      req.end = () => {};
      options.signal.addEventListener("abort", () => req.emit("error", abortError()));
      return req;
    },
    lookup: async () => PUBLIC,
  };
  const started = Date.now();
  assert.deepEqual(await safeFetch("https://example.com/a.pdf", { ...OPTS, timeoutMs: 50 }, hanging), { ok: false, code: "timeout" });
  assert.ok(Date.now() - started < 5000);
});
