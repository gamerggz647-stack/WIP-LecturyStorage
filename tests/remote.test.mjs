// Unit tests of the phone remote's rules that need no browser: the swipe
// gesture, the geometry of the slide strip and the "goto" message.
import test from "node:test";
import assert from "node:assert/strict";
import { centerScroll, centerSlide, gotoPage, nearCenter, startPage, swipeStep, tileSize, TILE_WIDTH } from "../lib/remote.ts";

test("startPage: where a new presentation starts, from what the last one remembered", () => {
  assert.equal(startPage(12), 12);
  assert.equal(startPage(1), 1);
  // Never presented, or a number no display could have written.
  for (const bad of [0, -3, 1.5, NaN, Infinity, "7", null, undefined, {}, true]) assert.equal(startPage(bad), 1, String(bad));
});

test("swipeStep: left is the next slide, right the previous one, anything else nothing", () => {
  assert.equal(swipeStep(-48, 0), 1);
  assert.equal(swipeStep(-300, 20), 1);
  assert.equal(swipeStep(48, 0), -1);
  assert.equal(swipeStep(120, -10), -1);
  // A tap, or a movement that is too short to mean anything.
  assert.equal(swipeStep(0, 0), null);
  assert.equal(swipeStep(-47, 0), null);
  assert.equal(swipeStep(30, 2), null);
  // A mostly vertical movement is a scroll, not a swipe.
  assert.equal(swipeStep(-60, 80), null);
  assert.equal(swipeStep(100, 100), null);
  // Diagonal: 1.5 times more sideways than up or down is still a swipe, just under is not.
  assert.equal(swipeStep(-150, 99), 1);
  assert.equal(swipeStep(-150, 100), 1);
  assert.equal(swipeStep(-150, 101), null);
  // A touch that reports no usable position asks for nothing.
  assert.equal(swipeStep(NaN, 0), null);
  assert.equal(swipeStep(-100, Infinity), null);
});

test("tileSize: the shape of the slide, inside sensible bounds", () => {
  // Wide screens: the height is the minimum, so the strip stays small.
  assert.deepEqual(tileSize(16 / 9), { w: 78, h: 44 });
  // Square and tall pages are limited in height instead.
  assert.deepEqual(tileSize(1), { w: TILE_WIDTH, h: TILE_WIDTH });
  assert.deepEqual(tileSize(0.5), { w: 48, h: 96 });
  // Far outside: clamped, so one page cannot blow up the strip.
  assert.deepEqual(tileSize(3), { w: 132, h: 44 });
  for (const ratio of [0.5, 0.6, 0.75, 1, 4 / 3, 16 / 9, 3]) {
    const { w, h } = tileSize(ratio);
    assert.ok(h >= 44 && h <= 96, `height of ${ratio}`);
    assert.ok(Math.abs(w / h - ratio) < 0.06, `shape kept for ${ratio}: ${w}x${h}`);
  }
  // A broken ratio falls back to the shape of a screen.
  assert.deepEqual(tileSize(NaN), tileSize(16 / 9));
  assert.deepEqual(tileSize(0), tileSize(16 / 9));
  assert.deepEqual(tileSize(-4), tileSize(16 / 9));
});

test("nearCenter: the tiles around the middle of the strip, and only those", () => {
  assert.equal(nearCenter(10, 10), true);
  assert.equal(nearCenter(18, 10), true);
  assert.equal(nearCenter(19, 10), false);
  assert.equal(nearCenter(2, 10), true);
  assert.equal(nearCenter(1, 10), false);
  assert.equal(nearCenter(3, 1, 2), true);
  assert.equal(nearCenter(4, 1, 2), false);
});

test("gotoPage: the page asked for, checked and limited to the document", () => {
  assert.equal(gotoPage(5, 10), 5);
  assert.equal(gotoPage(1, 10), 1);
  // Beyond the last page: the last page.
  assert.equal(gotoPage(50, 10), 10);
  // Before the document is loaded the number is passed on as it is.
  assert.equal(gotoPage(50, 0), 50);
  // Not whole numbers are whole pages.
  assert.equal(gotoPage(2.9, 10), 2);
  assert.equal(gotoPage(7.0001, 10), 7);
});

test("gotoPage: what is not a page number is refused", () => {
  for (const bad of [0, -1, -50, 0.5, NaN, Infinity, -Infinity, "5", "abc", null, undefined, {}, [], true]) {
    assert.equal(gotoPage(bad, 10), null, String(bad));
  }
});

test("the slide strip: scrolling to a slide and reading the slide back", () => {
  const step = 86;
  assert.equal(centerScroll(1, step), 0);
  assert.equal(centerScroll(2, step), step);
  assert.equal(centerScroll(30, step), 29 * step);
  // The slide in the middle of what is visible.
  assert.equal(centerSlide(0, step), 1);
  assert.equal(centerSlide(step - 1, step), 1);
  assert.equal(centerSlide(step, step), 2);
  assert.equal(centerSlide(-20, step), 1);
  // Whatever slide is scrolled to is the one read back.
  for (let n = 1; n <= 120; n++) assert.equal(centerSlide(centerScroll(n, step), step), n);
});
