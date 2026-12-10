"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { realtime, EVENT, type Msg } from "@/lib/supabase/realtime";
import { useT } from "@/lib/i18n/client";

// Legacy build: also runs on older classroom browsers.
type PdfModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type Pdf = Awaited<ReturnType<PdfModule["getDocument"]>["promise"]>;
type Task = ReturnType<Awaited<ReturnType<Pdf["getPage"]>>["render"]>;
type Stroke = { tool: "hl" | "pen"; pts: [number, number][] };

export type DisplayInfo = { channelKey: string; page: number; url: string; name: string };

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

export default function PdfDisplay({ info }: { info: DisplayInfo }) {
  const t = useT();
  const pageCanvas = useRef<HTMLCanvasElement>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const pdf = useRef<Pdf | null>(null);
  const channel = useRef<RealtimeChannel | null>(null);
  const subscribed = useRef(false);
  const strokes = useRef<Stroke[]>([]);
  const renderTask = useRef<Task | null>(null);
  const pagesRef = useRef(0);
  const latest = useRef({ page: info.page, pages: 0, blank: false, ratio: 16 / 9 });

  const [page, setPage] = useState(info.page);
  const [pages, setPages] = useState(0);
  const [blank, setBlank] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState("");
  const [win, setWin] = useState({ w: 0, h: 0 });
  const [box, setBox] = useState({ w: 0, h: 0, ratio: 16 / 9 });

  const redraw = useCallback(() => {
    const c = ink.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    g.clearRect(0, 0, c.width, c.height);
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const s of strokes.current) {
      g.beginPath();
      s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * c.width, y * c.height) : g.moveTo(x * c.width, y * c.height)));
      if (s.pts.length === 1) g.lineTo(s.pts[0][0] * c.width + 0.01, s.pts[0][1] * c.height);
      g.strokeStyle = s.tool === "hl" ? "rgba(255, 214, 0, 0.42)" : "#e5484d";
      g.lineWidth = s.tool === "hl" ? c.width * 0.03 : Math.max(3, c.width * 0.005);
      g.stroke(); // one path per stroke: no alpha build-up inside a highlight
    }
  }, []);

  const sendState = useCallback(() => {
    const s = latest.current;
    if (!subscribed.current || !s.pages) return;
    const payload: Msg = {
      type: "state",
      page: s.page,
      pages: s.pages,
      ratio: s.ratio,
      blank: s.blank,
      caps: { pointer: true, draw: true, blank: true },
    };
    void channel.current?.send({ type: "broadcast", event: EVENT, payload });
  }, []);

  // Window size
  useEffect(() => {
    const on = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  // Load the PDF
  useEffect(() => {
    let cancelled = false;
    let loadingTask: ReturnType<PdfModule["getDocument"]> | null = null;

    (async () => {
      try {
        const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");

        lib.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();

        // No eval()-compiled font glyphs (CVE-2024-4367 class). pdf.js <= 5.4
        // honours this option; later versions dropped that code path and the
        // option with it. Passed via a variable so it type-checks on both.
        const params = { url: info.url, isEvalSupported: false };
        loadingTask = lib.getDocument(params);

        const doc = await loadingTask.promise;

        if (cancelled) {
          void loadingTask.destroy();
          return;
        }

        pdf.current = doc;
        pagesRef.current = doc.numPages;
        setPages(doc.numPages);
        setPage((p) => Math.min(Math.max(1, p), doc.numPages));
      } catch {
        if (!cancelled) setError(t.control.failed);
      }
    })();

    return () => {
      cancelled = true;
      void loadingTask?.destroy();
      pdf.current = null;
    };
  }, [info.url, t]);


  // Realtime: commands from the controller
  useEffect(() => {
    const rt = realtime();
    const ch = rt.channel(`s:${info.channelKey}`, { config: { broadcast: { self: false } } });
    channel.current = ch;
    ch.on("broadcast", { event: EVENT }, ({ payload }) => {
      const m = payload as Msg;
      switch (m.type) {
        case "hello":
          sendState();
          break;
        case "nav":
          setPage((p) => Math.min(Math.max(1, p + m.d), pagesRef.current || p));
          break;
        case "blank":
          setBlank(m.on);
          break;
        case "laser": {
          const d = dot.current;
          if (!d) break;
          if (m.x == null || m.y == null) d.style.display = "none";
          else {
            d.style.display = "block";
            d.style.left = `${m.x * 100}%`;
            d.style.top = `${m.y * 100}%`;
          }
          break;
        }
        case "draw": {
          const list = strokes.current;
          if (m.start || !list.length) list.push({ tool: m.tool, pts: [[m.x, m.y]] });
          else list[list.length - 1].pts.push([m.x, m.y]);
          redraw();
          break;
        }
        case "clear":
          strokes.current = [];
          redraw();
          break;
        case "end":
          setEnded(true);
          break;
      }
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") {
        subscribed.current = true;
        sendState();
      }
    });
    return () => {
      subscribed.current = false;
      void rt.removeChannel(ch);
    };
  }, [info.channelKey, redraw, sendState]);

  // Keep the controller in sync
  useEffect(() => {
    pagesRef.current = pages;
    latest.current = { page, pages, blank, ratio: box.ratio };
    sendState();
  }, [page, pages, blank, box.ratio, sendState]);

  // New page -> fresh ink
  useEffect(() => {
    strokes.current = [];
  }, [page]);

  // Physical clickers send PageUp/PageDown or arrow keys
  useEffect(() => {
    const go = (d: number) => setPage((p) => Math.min(Math.max(1, p + d), pagesRef.current || p));
    const onKey = (e: KeyboardEvent) => {
      switch (e.key) {
        case "ArrowRight":
        case "ArrowDown":
        case "PageDown":
        case " ":
        case "Enter":
          e.preventDefault();
          go(1);
          break;
        case "ArrowLeft":
        case "ArrowUp":
        case "PageUp":
        case "Backspace":
          e.preventDefault();
          go(-1);
          break;
        case "Home":
          setPage(1);
          break;
        case "End":
          setPage(pagesRef.current || 1);
          break;
        case "b":
        case ".":
          setBlank((v) => !v);
          break;
        case "f":
          toggleFullscreen();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Render the current page, fitted to the window
  useEffect(() => {
    const doc = pdf.current;
    if (!doc || !pages || !win.w) return;
    let cancelled = false;
    let task: Task | null = null;
    (async () => {
      try {
        const p = await doc.getPage(page);
        if (cancelled) return;

        // pdf.js throws "Cannot use the same canvas during multiple render() operations"
        // if the previous render hasn't finished cancelling (fast page flips, resizes).
        const prev = renderTask.current;
        if (prev) {
          prev.cancel();
          await prev.promise.catch(() => {});
          if (cancelled) return;
        }

        const base = p.getViewport({ scale: 1 });
        const fit = Math.min(win.w / base.width, win.h / base.height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const vp = p.getViewport({ scale: fit * dpr });
        const c = pageCanvas.current;
        const k = ink.current;
        if (!c || !k) return;
        c.width = k.width = Math.floor(vp.width);
        c.height = k.height = Math.floor(vp.height);
        setBox({ w: vp.width / dpr, h: vp.height / dpr, ratio: base.width / base.height });
        redraw();
        task = p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
        renderTask.current = task;
        try {
          await task.promise;
        } catch {
          /* cancelled */
        } finally {
          if (renderTask.current === task) renderTask.current = null;
        }
      } catch {
        /* document destroyed while loading the page */
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [page, pages, win, redraw]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden bg-black text-white">
      <div className="relative" style={{ width: box.w, height: box.h }}>
        <canvas ref={pageCanvas} className="absolute inset-0 size-full bg-white" />
        <canvas ref={ink} className="pointer-events-none absolute inset-0 size-full" />
        <div
          ref={dot}
          className="pointer-events-none absolute rounded-full bg-red-500"
          style={{
            display: "none",
            width: "1.8vmin",
            height: "1.8vmin",
            transform: "translate(-50%, -50%)",
            boxShadow: "0 0 2vmin 0.6vmin rgba(255, 0, 0, 0.6)",
          }}
        />
      </div>

      {!pages && !error && <p className="absolute text-sm text-white/70">{t.common.loading}</p>}
      {error && <p className="absolute text-sm text-red-300">{error}</p>}
      {blank && <div className="absolute inset-0 z-10 bg-black" />}
      {ended && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black text-xl">{t.control.ended}</div>
      )}

      <button
        type="button"
        onClick={toggleFullscreen}
        aria-label="Fullscreen"
        className="absolute right-3 top-3 z-30 grid size-9 place-items-center rounded-lg bg-white/10 text-white opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
        </svg>
      </button>
    </div>
  );
}
