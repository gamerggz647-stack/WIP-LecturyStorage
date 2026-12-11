// Run with: npm test  (Node >= 22; the .ts module is loaded with Node's built-in type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyInk,
  createInkState,
  createThrottle,
  DEFAULT_PEN,
  drawInk,
  DRAW_SEND_MS,
  isPenColor,
  pageInk,
  PEN_COLORS,
  undoInk,
} from "../lib/annotate.ts";

const line = (x, y, start = false, extra = {}) => ({ type: "draw", tool: "pen", x, y, start, ...extra });
const shape = (id, x1, y1, x2, y2, done = false, tool = "rect") => ({
  type: "shape",
  id,
  tool,
  x1,
  y1,
  x2,
  y2,
  done,
});

test("a pen stroke collects its points; `start` begins a new stroke", () => {
  const s = createInkState();
  assert.equal(applyInk(s, line(0.1, 0.2, true), 1), true);
  applyInk(s, line(0.3, 0.4), 1);
  applyInk(s, line(0.5, 0.6), 1);
  applyInk(s, line(0.7, 0.8, true), 1);
  const ink = pageInk(s, 1);
  assert.equal(ink.length, 2);
  assert.deepEqual(ink[0].pts, [
    [0.1, 0.2],
    [0.3, 0.4],
    [0.5, 0.6],
  ]);
  assert.deepEqual(ink[1].pts, [[0.7, 0.8]]);
});

test("a point that follows a shape begins a new line instead of continuing the shape", () => {
  const s = createInkState();
  applyInk(s, shape(1, 0.1, 0.1, 0.4, 0.4, true), 1);
  applyInk(s, line(0.5, 0.5), 1); // its `start` message was lost
  const ink = pageInk(s, 1);
  assert.equal(ink.length, 2);
  assert.equal(ink[0].tool, "rect");
  assert.deepEqual(ink[1].pts, [[0.5, 0.5]]);
});

test("a growing shape is replaced, never duplicated; `done` commits it once", () => {
  const s = createInkState();
  for (let i = 1; i <= 30; i++) applyInk(s, shape(7, 0.1, 0.1, i / 100, i / 100), 2);
  assert.equal(pageInk(s, 2).length, 1, "the shape being dragged is visible while it grows");
  assert.equal(s.pages.get(2), undefined, "but it is not committed yet");
  applyInk(s, shape(7, 0.1, 0.1, 0.6, 0.6, true), 2);
  assert.equal(s.live, null);
  const ink = pageInk(s, 2);
  assert.equal(ink.length, 1);
  assert.deepEqual([ink[0].x1, ink[0].y1, ink[0].x2, ink[0].y2], [0.1, 0.1, 0.6, 0.6]);
});

test("a different id keeps the last corners of a shape whose final message was lost", () => {
  const s = createInkState();
  applyInk(s, shape(1, 0.1, 0.1, 0.3, 0.3), 1); // connection drops before `done`
  applyInk(s, shape(2, 0.5, 0.5, 0.6, 0.6, true), 1);
  const ink = pageInk(s, 1);
  assert.equal(ink.length, 2);
  assert.deepEqual([ink[0].x2, ink[0].y2], [0.3, 0.3]);
  assert.equal(ink[1].tool, "rect");
});

test("ink belongs to its page: turning pages hides it, coming back restores it", () => {
  const s = createInkState();
  applyInk(s, line(0.2, 0.2, true), 1);
  applyInk(s, line(0.4, 0.4, true), 2);
  applyInk(s, shape(1, 0.1, 0.1, 0.2, 0.2, true, "spot"), 2);
  assert.equal(pageInk(s, 1).length, 1);
  assert.equal(pageInk(s, 2).length, 2);
  assert.equal(pageInk(s, 3).length, 0);
});

test("clear removes only the current page", () => {
  const s = createInkState();
  applyInk(s, line(0.2, 0.2, true), 1);
  applyInk(s, line(0.4, 0.4, true), 2);
  assert.equal(applyInk(s, { type: "clear" }, 1), true);
  assert.equal(pageInk(s, 1).length, 0);
  assert.equal(pageInk(s, 2).length, 1);
  assert.equal(applyInk(s, { type: "clear" }, 1), false, "nothing left to clear");
});

test("undo removes the newest mark of the current page", () => {
  const s = createInkState();
  applyInk(s, line(0.2, 0.2, true), 1);
  applyInk(s, shape(1, 0.1, 0.1, 0.3, 0.3, true), 1);
  applyInk(s, line(0.5, 0.5, true), 2);
  assert.equal(undoInk(s, 1), true);
  assert.deepEqual(pageInk(s, 1).map((m) => m.tool), ["pen"]);
  assert.equal(undoInk(s, 1), true);
  assert.equal(undoInk(s, 1), false, "the page is empty");
  assert.equal(pageInk(s, 2).length, 1, "other pages are not touched");
});

test("undo cancels a shape that is still growing, before anything committed", () => {
  const s = createInkState();
  applyInk(s, line(0.2, 0.2, true), 1);
  applyInk(s, shape(1, 0.1, 0.1, 0.3, 0.3), 1);
  assert.equal(undoInk(s, 1), true);
  assert.equal(s.live, null);
  assert.deepEqual(pageInk(s, 1).map((m) => m.tool), ["pen"]);
});

test("payloads are untrusted: coordinates are clamped, unknown colours and tools are ignored", () => {
  const s = createInkState();
  applyInk(s, line(5, -1, true), 1);
  applyInk(s, line("x", NaN), 1);
  assert.deepEqual(pageInk(s, 1)[0].pts, [
    [1, 0],
    [0, 0],
  ]);
  applyInk(s, line(0.1, 0.1, true, { color: "blue" }), 1);
  assert.equal(pageInk(s, 1)[1].color, undefined, "an unknown colour falls back to the default");
  applyInk(s, line(0.1, 0.1, true, { color: "green" }), 1);
  assert.equal(pageInk(s, 1)[2].color, "green");
  assert.equal(applyInk(s, { type: "draw", tool: "laser", x: 0, y: 0, start: true }, 1), false);
  assert.equal(applyInk(s, { type: "shape", id: 1, tool: "pen", x1: 0, y1: 0, x2: 0, y2: 0, done: true }, 1), false);
  assert.equal(pageInk(s, 1).length, 3);
});

test("a shape started before a page change stays on the page it was started on", () => {
  const s = createInkState();
  applyInk(s, shape(1, 0.1, 0.1, 0.2, 0.2), 3);
  applyInk(s, shape(1, 0.1, 0.1, 0.4, 0.4, true), 4); // `done` arrives after the page turned
  assert.equal(pageInk(s, 3).length, 1);
  assert.equal(pageInk(s, 4).length, 0);
});

function fakeContext() {
  const calls = [];
  const ctx = {};
  for (const name of [
    "clearRect",
    "beginPath",
    "moveTo",
    "lineTo",
    "stroke",
    "fillRect",
    "strokeRect",
    "rect",
    "fill",
  ]) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  // stroke()/fillRect() take no arguments: the colour and width are properties set just before.
  const read = (name) => () => calls.push([name, ctx.fillStyle, ctx.strokeStyle, ctx.lineWidth]);
  ctx.stroke = read("stroke");
  ctx.fillRect = read("fillRect");
  ctx.strokeRect = read("strokeRect");
  ctx.fill = (...args) => calls.push(["fill", ...args, ctx.fillStyle]);
  return { ctx, calls };
}

test("drawInk scales slide fractions to the canvas size", () => {
  const s = createInkState();
  applyInk(s, line(0.25, 0.5, true), 1);
  applyInk(s, line(0.5, 0.25), 1);
  for (const [w, h] of [
    [1000, 500],
    [400, 200],
  ]) {
    const { ctx, calls } = fakeContext();
    drawInk(ctx, w, h, s, 1);
    assert.ok(calls.some(([n, , , cw, ch]) => n === "clearRect" && cw === w && ch === h));
    assert.ok(calls.some(([n, x, y]) => n === "moveTo" && x === 0.25 * w && y === 0.5 * h));
    assert.ok(calls.some(([n, x, y]) => n === "lineTo" && x === 0.5 * w && y === 0.25 * h));
  }
});

/** Fractions times pixels are not always exact: compare with a tolerance. */
const near = (a, b) => Math.abs(a - b) < 1e-6;
const close = (actual, expected) =>
  actual.length === expected.length && actual.every((v, i) => (typeof v === "number" ? near(v, expected[i]) : v === expected[i]));

test("drawInk: highlighter, coloured pen, rectangle and spotlight", () => {
  const s = createInkState();
  applyInk(s, { type: "draw", tool: "hl", x: 0.1, y: 0.1, start: true }, 1);
  applyInk(s, line(0.1, 0.1, true, { color: "green" }), 1);
  applyInk(s, line(0.1, 0.1, true), 1); // a remote that sends no colour
  const w = 1000;
  const h = 500;
  let { ctx, calls } = fakeContext();
  drawInk(ctx, w, h, s, 1);
  assert.deepEqual(
    calls.filter(([n]) => n === "stroke").map(([, , stroke, width]) => [stroke, width]),
    [
      ["rgba(255, 214, 0, 0.42)", w * 0.03],
      ["#30a46c", 5],
      ["#e5484d", 5],
    ],
  );

  const r = createInkState();
  applyInk(r, shape(1, 0.6, 0.6, 0.1, 0.2, true), 1); // dragged bottom-right to top-left
  ({ ctx, calls } = fakeContext());
  drawInk(ctx, w, h, r, 1);
  const fill = calls.find(([n]) => n === "fillRect");
  assert.deepEqual(fill.slice(1, 3), ["rgba(229, 72, 77, 0.22)", undefined]); // translucent fill
  const outline = calls.find(([n]) => n === "strokeRect");
  assert.deepEqual(outline.slice(2), ["rgb(229, 72, 77)", 4]); // thin outline

  const p = createInkState();
  applyInk(p, shape(1, 0.2, 0.2, 0.6, 0.8, true, "spot"), 1);
  ({ ctx, calls } = fakeContext());
  drawInk(ctx, w, h, p, 1);
  const rects = calls.filter(([n]) => n === "rect");
  assert.equal(rects.length, 2);
  assert.ok(close(rects[0].slice(1), [0, 0, w, h]), "the whole slide");
  assert.ok(close(rects[1].slice(1), [200, 100, 400, 300]), "minus the dragged box");
  // one fill with a hole (evenodd), dark and translucent
  assert.deepEqual(calls.filter(([n]) => n === "fill"), [["fill", "evenodd", "rgba(0, 0, 0, 0.78)"]]);
});

test("pen colours: four ids with a hex value each; the default is red", () => {
  assert.deepEqual(
    PEN_COLORS.map((c) => c.id),
    ["red", "yellow", "green", "pink"],
  );
  for (const c of PEN_COLORS) assert.match(c.hex, /^#[0-9a-f]{6}$/);
  assert.equal(DEFAULT_PEN, "red");
  assert.equal(isPenColor("pink"), true);
  assert.equal(isPenColor("#e5484d"), false);
});

test("throttle: the first message passes, then about 40 per second", () => {
  assert.equal(DRAW_SEND_MS, 25);
  const allow = createThrottle(DRAW_SEND_MS);
  let sent = 0;
  for (let ms = 0; ms < 1000; ms += 5) if (allow(ms)) sent++; // 200 pointer events per second
  assert.equal(sent, 40);
  const late = createThrottle(DRAW_SEND_MS);
  assert.equal(late(10_000), true, "after a pause the next message is not delayed");
});
