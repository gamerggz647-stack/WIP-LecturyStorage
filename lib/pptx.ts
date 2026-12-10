/**
 * Dependency-free PPTX reader: unzip (lib/unzip) + XML parsing via DOMParser.
 *
 * Produces a simple slide model (positions in EMU) that PptxDisplay renders.
 * Scope of the initial implementation — honest limitations:
 *   - text boxes (position/size, bold/italic/size/color/align), solid fills,
 *     rounded/oval shapes, slide background color, embedded raster images;
 *   - no groups, tables, charts, SmartArt, animations, transitions,
 *     theme-inherited colors or master/layout-only shapes.
 */
import { unzip } from "./unzip";

export type PptxRun = { text: string; bold?: boolean; italic?: boolean; size?: number /* pt */; color?: string };
export type PptxPara = { align?: "left" | "center" | "right" | "justify"; runs: PptxRun[] };
export type PptxShape = {
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
  round?: boolean;
  oval?: boolean;
  /** text of a placeholder is vertically centered, like PowerPoint shows it */
  center?: boolean;
  paras: PptxPara[];
};
export type PptxImage = { x: number; y: number; w: number; h: number; url: string };
export type PptxSlide = { background?: string; shapes: PptxShape[]; images: PptxImage[] };
export type Pptx = { width: number; height: number; slides: PptxSlide[]; blobUrls: string[] };

/** Anything with childNodes/getElementsByTagName: a parsed XML root (Document) or an element. */
type DomNode = Element | Document;

/** Element children (childNodes, so older DOM implementations work too). */
function children(el: DomNode): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const n = el.childNodes[i];
    if (n.nodeType === 1 /* ELEMENT_NODE */) out.push(n as Element);
  }
  return out;
}

/** Direct children with the given qualified tag name. */
function kids(el: DomNode, name: string): Element[] {
  return children(el).filter((c) => c.tagName === name);
}

/** All descendants with the given qualified tag name (prefixed names are stable in OOXML). */
function all(el: DomNode | null | undefined, name: string): Element[] {
  if (!el) return [];
  const list = el.getElementsByTagName(name);
  const out: Element[] = [];
  for (let i = 0; i < list.length; i++) out.push(list[i]);
  return out;
}

function first(el: DomNode | null | undefined, name: string): Element | null {
  if (!el) return null;
  return kids(el, name)[0] ?? null;
}

function attr(el: Element | null, name: string): string | null {
  return el ? el.getAttribute(name) : null;
}

/** "ppt/slides/slide1.xml" + "../media/image1.png" -> "ppt/media/image1.png" */
function resolvePath(base: string, target: string): string {
  const parts = base.split("/").slice(0, -1).concat(target.split("/"));
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === ".") continue;
    if (p === "..") out.pop();
    else out.push(p);
  }
  return out.join("/");
}

function hexColor(el: Element | null): string | undefined {
  // Only explicit sRGB colors; theme colors would need the theme palette (out of scope).
  if (!el) return undefined;
  const v = attr(first(el, "a:srgbClr"), "val");
  return v ? `#${v}` : undefined;
}

function parseRuns(p: Element): PptxPara {
  const pPr = first(p, "a:pPr");
  const algn = attr(pPr, "algn");
  const align =
    algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : undefined;

  const runs: PptxRun[] = [];
  for (const c of children(p)) {
    if (c.tagName === "a:br") {
      runs.push({ text: "\n" });
      continue;
    }
    if (c.tagName !== "a:r" && c.tagName !== "a:fld") continue;
    const text = all(c, "a:t").map((t) => t.textContent ?? "").join("");
    if (!text) continue;
    const rPr = first(c, "a:rPr");
    const sz = attr(rPr, "sz");
    runs.push({
      text,
      bold: attr(rPr, "b") === "1",
      italic: attr(rPr, "i") === "1",
      size: sz ? Number(sz) / 100 : undefined,
      color: hexColor(first(rPr, "a:solidFill")),
    });
  }
  return { align, runs };
}

function parseXfrm(el: Element | null): { x: number; y: number; w: number; h: number } | null {
  const xfrm = first(el, "a:xfrm");
  if (!xfrm) return null;
  const off = first(xfrm, "a:off");
  const ext = first(xfrm, "a:ext");
  const x = Number(attr(off, "x") ?? NaN);
  const y = Number(attr(off, "y") ?? NaN);
  const w = Number(attr(ext, "cx") ?? NaN);
  const h = Number(attr(ext, "cy") ?? NaN);
  if ([x, y, w, h].some((n) => !Number.isFinite(n))) return null;
  return { x, y, w, h };
}

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  webp: "image/webp",
  tif: "image/tiff",
  tiff: "image/tiff",
  emf: "image/emf", // unrenderable in <img> on most browsers; kept for completeness
  wmf: "image/wmf",
};

/** Largest .pptx we download for the Big Screen (the bucket itself caps uploads at 10 MB). */
const MAX_PPTX_BYTES = 20 * 1024 * 1024;
const MAX_SLIDES = 500;

/** The parts the parser below actually reads (verified: nothing else is looked up in the zip). */
const PPTX_PARTS =
  /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/[^/]+\.xml|slides\/_rels\/[^/]+\.rels)$/;
const MEDIA_PART = /^ppt\/media\/[^/]+\.([A-Za-z0-9]+)$/;

/** unzip() filter: everything else (layouts, masters, themes, fonts, video…) is never inflated. */
function keepPart(name: string): boolean {
  if (PPTX_PARTS.test(name)) return true;
  const m = MEDIA_PART.exec(name);
  return !!m && Object.prototype.hasOwnProperty.call(IMAGE_MIME, m[1].toLowerCase());
}

function imageMime(path: string): string {
  const ext = path.includes(".") ? path.split(".").pop()!.toLowerCase() : "";
  return IMAGE_MIME[ext] ?? "application/octet-stream";
}

function parseSlide(doc: Document, slidePath: string, zip: Map<string, Uint8Array>, blobs: Map<string, string>, blobUrls: string[]): PptxSlide {
  // Relationships of this slide (r:embed / r:id -> part path).
  const relsPath = `${slidePath.split("/").slice(0, -1).join("/")}/_rels/${slidePath.split("/").pop()}.rels`;
  const rels = new Map<string, string>();
  const relsDoc = zip.get(relsPath);
  if (relsDoc) {
    for (const rel of all(new DOMParser().parseFromString(new TextDecoder().decode(relsDoc), "application/xml"), "Relationship")) {
      const id = rel.getAttribute("Id");
      const target = rel.getAttribute("Target");
      if (id && target) rels.set(id, resolvePath(slidePath, target));
    }
  }

  const mediaUrl = (rId: string | null): string | null => {
    const path = rId ? rels.get(rId) : null;
    if (!path || !zip.has(path)) return null;
    if (!blobs.has(path)) {
      const blob = new Blob([zip.get(path)! as BlobPart], { type: imageMime(path) });
      const url = URL.createObjectURL(blob);
      blobs.set(path, url);
      blobUrls.push(url);
    }
    return blobs.get(path) ?? null;
  };

  const cSld = all(doc, "p:cSld")[0];
  const spTree = cSld ? all(cSld, "p:spTree")[0] : null;
  const slide: PptxSlide = { background: undefined, shapes: [], images: [] };
  if (!spTree) return slide;

  slide.background = hexColor(all(first(cSld, "p:bg"), "a:solidFill")[0] ?? null);

  // Only direct children: group members would need the group transform applied.
  for (const el of children(spTree)) {

    if (el.tagName === "p:pic") {
      const box = parseXfrm(first(el, "p:spPr"));
      const url = mediaUrl(attr(all(el, "a:blip")[0] ?? null, "r:embed"));
      if (box && url) slide.images.push({ ...box, url });
      continue;
    }

    if (el.tagName !== "p:sp") continue;
    const spPr = first(el, "p:spPr");
    const box = parseXfrm(spPr);
    if (!box) continue; // inherits position from the layout — out of scope

    const prst = attr(first(spPr, "a:prstGeom"), "prst");
    const txBody = first(el, "p:txBody");
    slide.shapes.push({
      ...box,
      fill: hexColor(first(spPr, "a:solidFill")),
      round: prst === "roundRect",
      oval: prst === "ellipse",
      center: all(el, "p:ph").length > 0, // placeholder text is vertically centered
      paras: txBody ? all(txBody, "a:p").map(parseRuns) : [],
    });
  }

  return slide;
}

export async function loadPptx(url: string): Promise<Pptx> {
  if (typeof DecompressionStream === "undefined") throw new Error("no-inflate");

  const res = await fetch(url);
  if (!res.ok) throw new Error("fetch");
  if (Number(res.headers.get("content-length") ?? 0) > MAX_PPTX_BYTES) throw new Error("zip-limit");
  const data = await res.arrayBuffer();
  if (data.byteLength > MAX_PPTX_BYTES) throw new Error("zip-limit");
  const zip = await unzip(data, { filter: keepPart });

  const parser = new DOMParser();
  const xml = (name: string): Document => {
    const bytes = zip.get(name);
    if (!bytes) throw new Error("bad-file");
    const doc = parser.parseFromString(new TextDecoder().decode(bytes), "application/xml");
    if (all(doc, "parsererror").length > 0) throw new Error("bad-file");
    return doc;
  };

  const pres = xml("ppt/presentation.xml");
  const presRels = xml("ppt/_rels/presentation.xml.rels");
  const relMap = new Map<string, string>();
  for (const rel of all(presRels, "Relationship")) {
    const id = rel.getAttribute("Id");
    const target = rel.getAttribute("Target");
    if (id && target) relMap.set(id, resolvePath("ppt/presentation.xml", target));
  }

  const sldSz = all(pres, "p:sldSz")[0];
  const width = Number(attr(sldSz, "cx") ?? NaN);
  const height = Number(attr(sldSz, "cy") ?? NaN);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new Error("bad-file");

  // Slide order comes from p:sldIdLst; keep it exactly as authored.
  const blobs = new Map<string, string>();
  const blobUrls: string[] = [];
  const slideIds = all(pres, "p:sldId");
  if (slideIds.length > MAX_SLIDES) throw new Error("zip-limit");
  const slides = slideIds
    .map((sldId) => relMap.get(attr(sldId, "r:id") ?? ""))
    .filter((p): p is string => !!p)
    .map((path) => parseSlide(xml(path), path, zip, blobs, blobUrls));

  if (!slides.length) throw new Error("bad-file");
  return { width, height, slides, blobUrls };
}
