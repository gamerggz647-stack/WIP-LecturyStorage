"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { realtime, EVENT, type Caps, type Msg } from "@/lib/supabase/realtime";
import {
  createThrottle,
  DEFAULT_PEN,
  DRAW_SEND_MS,
  PEN_COLORS,
  type DrawTool,
  type PenColor,
} from "@/lib/annotate";
import { useWakeLock } from "@/lib/display";
import { UPLOAD_TYPES } from "@/lib/limits";
import { centerScroll, centerSlide, gotoPage, nearCenter, swipeStep, tileSize } from "@/lib/remote";
import type { RemoteMsg } from "@/lib/display";
import { useT } from "@/lib/i18n/client";
import type { PdfDoc } from "@/components/PdfDisplay";
import type { Pptx } from "@/lib/pptx";
import PptxSlide from "@/components/PptxSlide";

type Tool = "laser" | DrawTool;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** A display that sends no `caps.tools` is an older one: it draws these two only. */
const LEGACY_DRAW_TOOLS: DrawTool[] = ["hl", "pen"];

/**
 * One finger on the pad, from touch-down to touch-up. The tool and the colour
 * are read from here while the finger moves, not from the React state, so a
 * second finger tapping another button mid-stroke cannot change what is sent.
 */
type Drag = {
  tool: Tool;
  color: PenColor;
  /** Shape drag id: the display replaces a growing shape that keeps the same id. */
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Points of the freehand line, for the on-pad preview. */
  pts: [number, number][];
};

const isShape = (t: Tool): t is "rect" | "spot" => t === "rect" || t === "spot";
const isLine = (t: Tool): t is "hl" | "pen" => t === "hl" || t === "pen";

/** The link to the display: never answered yet, answering, or lost after it had answered. */
type Link = "waiting" | "connected" | "reconnecting";

/** The presented file, loaded on the phone for the previews of the slide strip. */
type Source = { kind: "pdf"; doc: PdfDoc } | { kind: "pptx"; deck: Pptx };

/** How often the remote asks for the state of the display. */
const HELLO_MS = 3000;
/** Without an answer for this long, the display counts as gone. */
const STALE_MS = 8000;
/** Space between two tiles of the slide strip (CSS pixels). */
const TILE_GAP = 8;

type PdfRender = ReturnType<Awaited<ReturnType<PdfDoc["getPage"]>>["render"]>;

/** One page of the PDF, drawn into its tile. Until it is drawn (or if it cannot be) the tile shows its number. */
function PdfThumb({ doc, n, w, h }: { doc: PdfDoc; n: number; w: number; h: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    let task: PdfRender | null = null;
    (async () => {
      try {
        const p = await doc.getPage(n);
        if (cancelled) return;
        const base = p.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const vp = p.getViewport({ scale: (w / base.width) * dpr });
        const c = canvas.current;
        if (!c) return;
        c.width = Math.floor(vp.width);
        c.height = Math.floor(vp.height);
        task = p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
        await task.promise;
      } catch {
        /* cancelled, or the page could not be drawn: the number stays */
      }
    })();
    return () => {
      cancelled = true;
      void task?.cancel();
    };
  }, [doc, n, w, h]);
  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />;
}

/**
 * Where the remote reports to when it is not a signed-in user's: guest mode
 * (components/GuestPhone) supplies its own. Every field is optional, and
 * without `hooks` the remote works exactly as it always did.
 */
export type RemoteHooks = {
  /** Remembers the slide / ends the presentation (default: POST /api/control/update). */
  save?: (body: { page?: number; end?: boolean }) => Promise<unknown>;
  /** The file for the slide strip (default: GET /api/control/file); null when there is none. */
  file?: () => Promise<{ url: string; mime: string } | null>;
  /** The presentation is over (ended here or on the PC): leave the remote (default: go to "/"). */
  leave?: () => void;
};

async function controlFile(sessionId: string): Promise<{ url: string; mime: string } | null> {
  const res = await fetch(`/api/control/file?session=${sessionId}`, { cache: "no-store" });
  return res.ok ? await res.json() : null;
}

export default function ControlPanel({
  sessionId,
  channelKey,
  name,
  initialPage,
  hooks,
}: {
  sessionId: string;
  channelKey: string;
  name: string;
  initialPage: number;
  hooks?: RemoteHooks;
}) {
  const t = useT();
  const router = useRouter();
  // The parent may build `hooks` anew on every render: read the latest through
  // a ref, so that nothing below restarts its timers because of it.
  const hooksRef = useRef(hooks);
  useEffect(() => {
    hooksRef.current = hooks;
  });
  const leave = useCallback(() => {
    if (hooksRef.current?.leave) hooksRef.current.leave();
    else router.push("/");
  }, [router]);
  useWakeLock();
  const [page, setPage] = useState(initialPage);
  const [pages, setPages] = useState(0);
  const [ratio, setRatio] = useState(16 / 9);
  const [blank, setBlank] = useState(false);
  const [link, setLink] = useState<Link>("waiting");
  const [tool, setTool] = useState<Tool>("laser");
  const [color, setColor] = useState<PenColor>(DEFAULT_PEN);
  const [ending, setEnding] = useState(false);
  const [fsBlocked, setFsBlocked] = useState(false);
  // Renderer capabilities. Until the display answers, assume the tools every
  // renderer has always had; what it advertises replaces this.
  const [caps, setCaps] = useState<Caps>({ pointer: true, draw: true, blank: true });
  // Copy of the current drag, for the on-pad preview.
  const [drag, setDrag] = useState<Drag | null>(null);
  // Slide strip: the file, and the slide that lies in the middle of the strip.
  const [source, setSource] = useState<Source | null>(null);
  const [center, setCenter] = useState(initialPage);

  const channel = useRef<RealtimeChannel | null>(null);
  const subscribed = useRef(false);
  const pageRef = useRef(initialPage);
  /** When the display last answered; 0 = never. */
  const lastState = useRef(0);
  /** The capabilities as last received, to replace them only when they changed. */
  const capsText = useRef("");
  const pad = useRef<HTMLDivElement>(null);
  /** Where the finger went down on the slide counter (a swipe changes the slide). */
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const dragging = useRef<Drag | null>(null);
  const shapeId = useRef(0);
  const throttle = useRef(createThrottle(DRAW_SEND_MS));
  const strip = useRef<HTMLDivElement>(null);
  const stripPlaced = useRef(false);

  // Only the tools the display supports are shown; a tool that stopped being
  // supported (a different file was presented) falls back to a valid one.
  const drawTools: DrawTool[] = caps.draw ? (caps.tools ?? LEGACY_DRAW_TOOLS) : [];
  const toolOk = tool === "laser" ? caps.pointer : drawTools.includes(tool);
  const activeTool: Tool = toolOk ? tool : caps.pointer ? "laser" : (drawTools[0] ?? "laser");
  const hasPad = caps.pointer || drawTools.length > 0;
  const connected = link === "connected";
  /** The strip is offered only to a display that can jump to a slide. */
  const showStrip = caps.goto === true && pages > 0;
  const tile = tileSize(ratio);
  const step = tile.w + TILE_GAP;

  const send = useCallback((payload: Msg | RemoteMsg) => {
    if (!subscribed.current) return;
    void channel.current?.send({ type: "broadcast", event: EVENT, payload });
  }, []);

  const save = useCallback(
    (body: { page?: number; end?: boolean }): Promise<unknown> =>
      hooksRef.current?.save
        ? hooksRef.current.save(body)
        : fetch("/api/control/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, ...body }),
            keepalive: true,
          }).catch(() => {}),
    [sessionId],
  );

  // Realtime link to the display
  useEffect(() => {
    const rt = realtime();
    const ch = rt.channel(`s:${channelKey}`, { config: { broadcast: { self: false } } });
    channel.current = ch;
    ch.on("broadcast", { event: EVENT }, ({ payload }) => {
      const m = payload as Msg | RemoteMsg;
      if (m.type === "end") {
        // Ended on the PC: leave the remote.
        setEnding(true);
        leave();
        return;
      }
      if (m.type === "fullscreen-blocked") setFsBlocked(true);
      if (m.type !== "state") return;
      lastState.current = Date.now();
      // The display is the only one that knows the slide: the remote follows
      // its answer, also after a lost connection or a clicker that was used meanwhile.
      // The payload is network input: what is not a usable number is ignored.
      const shown = gotoPage(m.page, 0);
      if (shown !== null) {
        pageRef.current = shown;
        setPage(shown);
      }
      setPages(Number.isInteger(m.pages) && m.pages >= 0 ? m.pages : 0);
      setRatio(Number.isFinite(m.ratio) && m.ratio > 0 ? m.ratio : 16 / 9);
      setBlank(m.blank === true);
      if (m.caps) {
        // The same capabilities arrive with every state: keep them only when they changed.
        const text = JSON.stringify(m.caps);
        if (text !== capsText.current) {
          capsText.current = text;
          setCaps(m.caps);
        }
      }
      setLink("connected");
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") {
        subscribed.current = true;
        // First contact, or the channel came back after a drop: ask for the
        // state again, so the remote returns to the slide that is really showing.
        send({ type: "hello" });
      } else if (subscribed.current) {
        // The channel went down (error, timeout, closed). The library connects
        // it again by itself; until then messages would be lost, so none is sent.
        subscribed.current = false;
        setLink((was) => (was === "connected" ? "reconnecting" : "waiting"));
      }
    });
    return () => {
      subscribed.current = false;
      void rt.removeChannel(ch);
    };
  }, [channelKey, send, leave]);

  // The indicator is only as good as the display's last answer: ask for its
  // state now and then, so a connection that died without a message is noticed
  // too, and keep asking until the display answers again.
  useEffect(() => {
    const ask = () => send({ type: "hello" });
    const id = setInterval(() => {
      ask();
      if (Date.now() - lastState.current > STALE_MS) {
        setLink((was) => (was === "connected" ? "reconnecting" : was));
      }
    }, HELLO_MS);
    // After the app was in the background the link may have been dropped silently.
    const onVisible = () => {
      if (document.visibilityState === "visible") ask();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [send]);

  // Remember the page (debounced) so a later presentation starts where this one stopped
  useEffect(() => {
    if (!connected) return;
    const id = setTimeout(() => void save({ page }), 800);
    return () => clearTimeout(id);
  }, [page, connected, save]);

  // Heartbeat: keeps this device's sign-in timer alive during a long lecture
  useEffect(() => {
    const id = setInterval(() => void save({ page: pageRef.current }), 120_000);
    return () => clearInterval(id);
  }, [save]);

  // The file for the previews of the slide strip. It is read on the phone, so
  // the display needs to send nothing but the page numbers. Without it (the
  // file is too big for the phone, the connection is poor, an older browser)
  // the strip simply shows numbers.
  useEffect(() => {
    if (!showStrip) return;
    let disposed = false;
    let loaded: Source | null = null;
    let loading: { destroy: () => Promise<void> } | null = null;
    (async () => {
      try {
        const d = hooksRef.current?.file ? await hooksRef.current.file() : await controlFile(sessionId);
        if (disposed || !d || typeof d.url !== "string") return;
        if (d.mime === UPLOAD_TYPES.pdf.mime) {
          const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
          lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
          // The same loading options as the Big Screen (components/PdfDisplay).
          const params = { url: d.url, isEvalSupported: false };
          const task = lib.getDocument(params);
          loading = task;
          const doc = await task.promise;
          if (disposed) return;
          loaded = { kind: "pdf", doc };
        } else if (d.mime === UPLOAD_TYPES.pptx.mime) {
          const { loadPptx } = await import("@/lib/pptx");
          const deck = await loadPptx(d.url);
          if (disposed) {
            deck.blobUrls.forEach((u) => URL.revokeObjectURL(u));
            return;
          }
          loaded = { kind: "pptx", deck };
        } else {
          return;
        }
        setSource(loaded);
      } catch {
        /* the strip keeps its numbered tiles */
      }
    })();
    return () => {
      disposed = true;
      // Still loading or loaded: stopping the task frees the document and its worker.
      loading?.destroy().catch(() => {});
      // A loaded presentation: free its image addresses.
      if (loaded?.kind === "pptx") loaded.deck.blobUrls.forEach((u) => URL.revokeObjectURL(u));
      setSource(null);
    };
  }, [showStrip, sessionId]);

  // The current slide stays in view when it changes; the first time the strip
  // appears it starts there without an animation.
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const left = centerScroll(page, step);
    const first = !stripPlaced.current;
    stripPlaced.current = true;
    if (Math.abs(el.scrollLeft - left) < 1) return;
    el.scrollTo({ left, behavior: first ? "auto" : "smooth" });
  }, [page, step, showStrip]);

  /** A short tap of the vibration motor where the browser has one (iOS Safari has none). */
  const buzz = (ms: number) => {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* not allowed: nothing to do */
    }
  };

  function nav(d: 1 | -1) {
    send({ type: "nav", d });
    buzz(12);
  }

  /** A tile of the slide strip. The display answers with its new state. */
  function jump(n: number) {
    if (n === pageRef.current) return;
    send({ type: "goto", page: n });
    buzz(12);
  }

  // Swipe on the slide counter: to the left is the next slide, to the right the previous one.
  function swipeStart(e: PointerEvent) {
    swipe.current = { x: e.clientX, y: e.clientY };
  }
  function swipeEnd(e: PointerEvent) {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const d = swipeStep(e.clientX - start.x, e.clientY - start.y);
    if (d) nav(d);
  }

  function at(e: PointerEvent) {
    const r = pad.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  }

  /** Both corners travel in every message, so the display needs no memory of the drag. */
  function sendShape(d: Drag, done: boolean) {
    if (!isShape(d.tool)) return;
    send({
      type: "shape",
      id: d.id,
      tool: d.tool,
      color: d.color,
      x1: d.x1,
      y1: d.y1,
      x2: d.x2,
      y2: d.y2,
      done,
    });
  }

  function down(e: PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = at(e);
    const d: Drag = { tool: activeTool, color, id: ++shapeId.current, x1: x, y1: y, x2: x, y2: y, pts: [[x, y]] };
    dragging.current = d;
    setDrag({ ...d, pts: [d.pts[0]] });
    throttle.current(Date.now()); // the touch-down message is the first one
    if (d.tool === "laser") send({ type: "laser", x, y });
    else if (isShape(d.tool)) sendShape(d, false);
    else send({ type: "draw", tool: d.tool, color: d.color, x, y, start: true });
  }
  function move(e: PointerEvent) {
    const d = dragging.current;
    if (!d) return;
    if (!throttle.current(Date.now())) return; // ~40 messages/s while drawing
    const { x, y } = at(e);
    d.x2 = x;
    d.y2 = y;
    d.pts.push([x, y]);
    if (d.tool === "laser") send({ type: "laser", x, y });
    else if (isShape(d.tool)) sendShape(d, false);
    else send({ type: "draw", tool: d.tool, color: d.color, x, y, start: false });
    setDrag({ ...d, pts: d.pts.slice() });
  }
  function up(e: PointerEvent) {
    const d = dragging.current;
    if (!d) return;
    dragging.current = null;
    setDrag(null);
    // The position under the finger at release always goes out, whether or
    // not the throttle would let it: a line must end where the finger left.
    const { x, y } = at(e);
    d.x2 = x;
    d.y2 = y;
    if (d.tool === "laser") send({ type: "laser", x: null });
    else if (isShape(d.tool)) sendShape(d, true);
    else send({ type: "draw", tool: d.tool, color: d.color, x, y, start: false });
  }

  async function end() {
    if (!window.confirm(t.control.endConfirm)) return;
    setEnding(true);
    send({ type: "end" });
    await save({ end: true });
    leave();
  }

  const tools: { id: Tool; label: string }[] = [
    ...(caps.pointer ? [{ id: "laser" as const, label: t.control.pointer }] : []),
    ...drawTools.map((id) => {
      const label =
        id === "hl" ? t.control.highlight : id === "pen" ? t.control.pen : id === "rect" ? t.control.rect : t.control.spot;
      return { id, label };
    }),
  ];

  const swatch = PEN_COLORS.find((c) => c.id === drag?.color)?.hex ?? "#e5484d";
  const box = drag
    ? {
        x: Math.min(drag.x1, drag.x2) * 100,
        y: Math.min(drag.y1, drag.y2) * 100,
        w: Math.abs(drag.x2 - drag.x1) * 100,
        h: Math.abs(drag.y2 - drag.y1) * 100,
      }
    : null;

  const linkText = connected ? t.control.connected : link === "reconnecting" ? t.control.reconnecting : t.control.waiting;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 p-4">
      <header className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate font-medium">{name}</p>
        <span
          role="status"
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs ${
            connected ? "bg-success/10 text-success" : "bg-warning/10 text-warning"
          }`}
        >
          <span className={`size-1.5 rounded-full ${connected ? "bg-success" : "animate-pulse bg-warning"}`} />
          {linkText}
        </span>
      </header>

      {/* The slide counter is also a swipe area: left is the next slide, right the previous one. */}
      <div
        onPointerDown={swipeStart}
        onPointerUp={swipeEnd}
        onPointerCancel={() => (swipe.current = null)}
        className="touch-pan-y select-none rounded-lg border border-line bg-surface-2 py-3 text-center"
      >
        <p className="text-4xl font-semibold tabular-nums">
          {page} <span className="text-muted">/ {pages || "–"}</span>
        </p>
        <p className="mt-1 text-xs text-muted">{t.control.swipeHint}</p>
      </div>

      {showStrip && (
        <div className="-mx-4">
          <div
            ref={strip}
            role="listbox"
            aria-label={t.control.slides}
            onScroll={(e) => setCenter(centerSlide(e.currentTarget.scrollLeft, step))}
            // Room before the first and after the last tile, so any slide can stand in the middle.
            style={{ paddingInline: `calc(50% - ${tile.w / 2}px)` }}
            className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) => {
              // Only the tiles around the middle are drawn; the others would be hundreds of small pictures.
              const live = nearCenter(n, center) ? source : null;
              const slide = live?.kind === "pptx" ? live.deck.slides[n - 1] : undefined;
              return (
                <button
                  key={n}
                  type="button"
                  role="option"
                  aria-selected={n === page}
                  aria-label={t.control.slideN.replace("{n}", String(n))}
                  onClick={() => jump(n)}
                  style={{ width: tile.w, height: tile.h }}
                  className={`relative shrink-0 snap-center overflow-hidden rounded-md border-2 bg-white ${
                    n === page ? "border-primary" : "border-line"
                  }`}
                >
                  {live?.kind === "pdf" && <PdfThumb doc={live.doc} n={n} w={tile.w} h={tile.h} />}
                  {live?.kind === "pptx" && slide && (
                    <span className="absolute inset-0 block overflow-hidden" style={{ background: slide.background ?? "#fff" }}>
                      <PptxSlide slide={slide} scale={tile.w / live.deck.width} />
                    </span>
                  )}
                  {live ? (
                    // Over the preview, the slide number stays readable.
                    <span className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-[11px] font-medium leading-5 text-white tabular-nums">
                      {n}
                    </span>
                  ) : (
                    <span className="absolute inset-0 grid place-items-center text-sm font-semibold text-gray-600 tabular-nums">{n}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {hasPad && (
        <div
          ref={pad}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="relative mx-auto grid w-full touch-none select-none place-items-center rounded-lg border bg-surface-2 text-sm text-muted"
          style={{ aspectRatio: ratio, width: `min(100%, ${45 * ratio}dvh)` }}
        >
          {!drag && t.control.padHint}
          {drag && box && (
            // Preview of the mark being made, in the same fractions the display draws.
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">
              {isLine(drag.tool) && (
                <polyline
                  points={drag.pts.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")}
                  fill="none"
                  stroke={drag.tool === "hl" ? "rgba(245, 217, 10, 0.7)" : swatch}
                  strokeWidth={drag.tool === "hl" ? 12 : 3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {drag.tool === "rect" && (
                <rect x={box.x} y={box.y} width={box.w} height={box.h} fill={`${swatch}38`} stroke={swatch} strokeWidth={2} vectorEffect="non-scaling-stroke" />
              )}
              {drag.tool === "spot" && (
                <path
                  d={`M0 0H100V100H0Z M${box.x} ${box.y}h${box.w}v${box.h}h${-box.w}z`}
                  fill="rgba(0, 0, 0, 0.5)"
                  fillRule="evenodd"
                />
              )}
            </svg>
          )}
        </div>
      )}

      {tools.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {tools.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => setTool(x.id)}
              aria-pressed={activeTool === x.id}
              className={`btn flex-1 px-2 ${activeTool === x.id ? "btn-primary" : "btn-secondary"}`}
            >
              {x.label}
            </button>
          ))}
          {caps.undo && (
            <button type="button" onClick={() => send({ type: "undo" })} className="btn btn-secondary flex-1 px-2">
              {t.control.undo}
            </button>
          )}
          {drawTools.length > 0 && (
            <button type="button" onClick={() => send({ type: "clear" })} className="btn btn-secondary flex-1 px-2">
              {t.control.clear}
            </button>
          )}
        </div>
      )}

      {caps.colors && (activeTool === "pen" || activeTool === "rect") && (
        <div role="radiogroup" aria-label={t.control.color} className="flex items-center justify-center gap-3">
          {PEN_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={color === c.id}
              aria-label={t.control.colors[c.id]}
              title={t.control.colors[c.id]}
              onClick={() => setColor(c.id)}
              className={`size-9 rounded-full border-2 transition-shadow ${
                color === c.id ? "border-fg ring-2 ring-accent ring-offset-2 ring-offset-page" : "border-line"
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => nav(-1)} className="btn btn-secondary h-20 text-lg">
          ← {t.control.prev}
        </button>
        <button type="button" onClick={() => nav(1)} className="btn btn-primary h-20 text-lg">
          {t.control.next} →
        </button>
      </div>

      {caps.blank && (
        <button
          type="button"
          onClick={() => send({ type: "blank", on: !blank })}
          className={`btn ${blank ? "btn-primary" : "btn-secondary"}`}
        >
          {t.control.black}
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          setFsBlocked(false);
          send({ type: "fullscreen" });
        }}
        className="btn btn-secondary"
      >
        {t.present.fullscreen}
      </button>
      {fsBlocked && (
        <p role="status" className="text-center text-sm text-muted">
          {t.present.fullscreenBlocked}
        </p>
      )}

      <footer className="mt-auto flex items-center justify-end gap-3 pt-2 text-sm text-muted">
        <button type="button" onClick={end} disabled={ending} className="btn btn-ghost text-danger">
          {t.control.end}
        </button>
      </footer>
    </main>
  );
}
