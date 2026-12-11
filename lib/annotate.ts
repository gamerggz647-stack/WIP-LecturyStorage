/**
 * Annotation model shared by the phone remote and the Big Screen renderer.
 *
 * This module is imported by client components and by the Node test runner
 * (tests/annotate.test.mjs), so it must stay import-free: no "@/..." aliases,
 * no React, no Supabase.
 *
 * Every coordinate is a fraction of the slide (0..1), which is what travels on
 * the Realtime channel. Ink is therefore redrawn at any window size, on a
 * page change, after a PDF re-render and after a reconnection.
 */

export type PenColor = "red" | "yellow" | "green" | "pink";

const PEN_HEX: Record<PenColor, string> = {
  red: "#e5484d",
  yellow: "#f5d90a",
  green: "#30a46c",
  pink: "#d6409f",
};

/** Ids travel on the wire; `hex` is what the canvas draws. Order = colour picker. */
export const PEN_COLORS: { id: PenColor; hex: string }[] = (Object.keys(PEN_HEX) as PenColor[]).map(
  (id) => ({ id, hex: PEN_HEX[id] }),
);

export const DEFAULT_PEN: PenColor = "red";

export function isPenColor(v: unknown): v is PenColor {
  return typeof v === "string" && (Object.keys(PEN_HEX) as string[]).includes(v);
}

function penRgb(color: PenColor | undefined): string {
  const n = parseInt(PEN_HEX[color ?? DEFAULT_PEN].slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

/** Freehand line: the translucent highlighter or the opaque pen. */
export type Ink = { tool: "hl" | "pen"; color?: PenColor; pts: [number, number][] };
/** Two-corner shape. A `spot` dims everything outside; a `rect` tints the inside. */
export type Shape = {
  tool: "rect" | "spot";
  color?: PenColor;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};
export type Stroke = Ink | Shape;
export type DrawTool = Stroke["tool"];

/** One Realtime message. `color` is optional so an older remote (which never sends it) still works. */
export type DrawMsg = { type: "draw"; tool: "hl" | "pen"; color?: PenColor; x: number; y: number; start: boolean };
/**
 * A shape message carries both corners every time: the display can draw it
 * from any single message, with no memory of the earlier ones. `id` tells a
 * growing shape (same id, replaced) from a new drag; `done` commits it.
 */
export type ShapeMsg = {
  type: "shape";
  id: number;
  tool: "rect" | "spot";
  color?: PenColor;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  done: boolean;
};
export type InkMsg = DrawMsg | ShapeMsg | { type: "undo" } | { type: "clear" };

/** Ink that lives on the Big Screen while a finger is still on the pad. */
export type LiveShape = { id: number; page: number; shape: Shape };

export type InkState = { pages: Map<number, Stroke[]>; live: LiveShape | null };

export function createInkState(): InkState {
  return { pages: new Map(), live: null };
}

function isInk(s: Stroke): s is Ink {
  return s.tool === "hl" || s.tool === "pen";
}

/** Realtime payloads are untrusted input: a missing or non-finite coordinate becomes 0, the rest is clamped. */
function unit(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

function listOf(state: InkState, page: number): Stroke[] {
  let list = state.pages.get(page);
  if (!list) {
    list = [];
    state.pages.set(page, list);
  }
  return list;
}

function commit(state: InkState, live: LiveShape) {
  listOf(state, live.page).push(live.shape);
}

/**
 * Applies one annotation message received while `page` is showing. Returns
 * whether the picture changed (the caller then redraws).
 */
export function applyInk(state: InkState, m: InkMsg, page: number): boolean {
  switch (m.type) {
    case "draw": {
      if (m.tool !== "hl" && m.tool !== "pen") return false;
      const pt: [number, number] = [unit(m.x), unit(m.y)];
      const list = listOf(state, page);
      const last = list[list.length - 1];
      // A point continues the last stroke only if that stroke is a line: a
      // message after a lost `start` (or after a shape) begins a new line.
      if (m.start || !last || !isInk(last)) {
        list.push({
          tool: m.tool,
          color: m.tool === "pen" && isPenColor(m.color) ? m.color : undefined,
          pts: [pt],
        });
      } else last.pts.push(pt);
      return true;
    }
    case "shape": {
      if (m.tool !== "rect" && m.tool !== "spot") return false;
      const prev = state.live;
      // A different id means the previous drag's final message never arrived
      // (the connection dropped mid-drag): keep its last seen corners
      // instead of losing the shape the audience is already looking at.
      if (prev && prev.id !== m.id) commit(state, prev);
      const shape: Shape = {
        tool: m.tool,
        color: isPenColor(m.color) ? m.color : undefined,
        x1: unit(m.x1),
        y1: unit(m.y1),
        x2: unit(m.x2),
        y2: unit(m.y2),
      };
      const live: LiveShape = { id: m.id, page: prev && prev.id === m.id ? prev.page : page, shape };
      if (m.done) {
        commit(state, live);
        state.live = null;
      } else {
        state.live = live;
      }
      return true;
    }
    case "undo": {
      // A shape that is still growing is the newest mark: undo cancels it.
      if (state.live) {
        state.live = null;
        return true;
      }
      const list = state.pages.get(page);
      if (!list?.length) return false;
      list.pop();
      return true;
    }
    case "clear": {
      const hadLive = state.live !== null;
      state.live = null;
      return state.pages.delete(page) || hadLive;
    }
  }
}

/** Removes the newest mark of `page`; returns whether anything was removed. */
export function undoInk(state: InkState, page: number): boolean {
  return applyInk(state, { type: "undo" }, page);
}

/** The marks to draw for `page`: its committed ink plus the shape still growing on it. */
export function pageInk(state: InkState, page: number): Stroke[] {
  const list = state.pages.get(page) ?? [];
  return state.live && state.live.page === page ? [...list, state.live.shape] : list;
}

function drawStroke(g: CanvasRenderingContext2D, w: number, h: number, s: Stroke) {
  if (isInk(s)) {
    g.beginPath();
    s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h)));
    if (s.pts.length === 1) g.lineTo(s.pts[0][0] * w + 0.01, s.pts[0][1] * h);
    // The highlighter keeps its own translucent yellow: a pen colour would
    // make it indistinguishable from the pen.
    g.strokeStyle = s.tool === "hl" ? "rgba(255, 214, 0, 0.42)" : PEN_HEX[s.color ?? DEFAULT_PEN];
    g.lineWidth = s.tool === "hl" ? w * 0.03 : Math.max(3, w * 0.005);
    g.stroke(); // one path per stroke: no alpha build-up inside a highlight
    return;
  }

  const x = Math.min(s.x1, s.x2) * w;
  const y = Math.min(s.y1, s.y2) * h;
  const bw = Math.abs(s.x2 - s.x1) * w;
  const bh = Math.abs(s.y2 - s.y1) * h;
  if (s.tool === "rect") {
    const rgb = penRgb(s.color);
    g.fillStyle = `rgba(${rgb}, 0.22)`; // translucent fill: the slide stays readable
    g.fillRect(x, y, bw, bh);
    g.strokeStyle = `rgb(${rgb})`;
    g.lineWidth = Math.max(2, w * 0.004); // thin outline
    g.strokeRect(x, y, bw, bh);
    return;
  }
  // Spot: fill the whole slide but leave the dragged box clear.
  g.beginPath();
  g.rect(0, 0, w, h);
  g.rect(x, y, bw, bh);
  g.fillStyle = "rgba(0, 0, 0, 0.78)";
  g.fill("evenodd");
}

/** Clears the ink canvas and draws everything that belongs to `page` at its current pixel size. */
export function drawInk(g: CanvasRenderingContext2D, w: number, h: number, state: InkState, page: number) {
  g.clearRect(0, 0, w, h);
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const s of pageInk(state, page)) drawStroke(g, w, h, s);
}

/**
 * Minimum gap between two drawing broadcasts. Pointer events arrive at up to
 * 120 per second; sending each one would be ~120 messages/s from one phone,
 * above what Supabase Realtime allows per project. 25 ms gives ~40 messages/s.
 */
export const DRAW_SEND_MS = 25;

/** Leading-edge throttle: the first call passes, then at most one call per `ms`. */
export function createThrottle(ms: number) {
  let last = -Infinity;
  return (now: number) => {
    if (now - last < ms) return false;
    last = now;
    return true;
  };
}
