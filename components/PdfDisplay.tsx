"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { realtime, EVENT, type Caps, type Msg } from "@/lib/supabase/realtime";
import { applyInk, createInkState, drawInk, undoInk, type InkState } from "@/lib/annotate";
import { useT } from "@/lib/i18n/client";
import { endSession, toggleFullscreen, usePageSave, useRemoteFullscreen, useWakeLock, type RemoteMsg } from "@/lib/display";
import PresentBar from "@/components/PresentBar";
import { gotoPage } from "@/lib/remote";

// Legacy build: also runs on older classroom browsers.
type PdfModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type Pdf = Awaited<ReturnType<PdfModule["getDocument"]>["promise"]>;
type Task = ReturnType<Awaited<ReturnType<Pdf["getPage"]>>["render"]>;
/** A loaded document, as the phone remote needs it for its slide strip too. */
export type PdfDoc = Pdf;

/**
 * `sessionId`: lets the display remember the slide itself (see lib/display.ts).
 * `end`: how "End session" works on this PC when there is no `sessionId` (guest
 * mode, components/GuestScreen); it answers false when the server refused.
 */
export type DisplayInfo = {
  channelKey: string;
  page: number;
  url: string;
  name: string;
  sessionId?: string;
  end?: () => Promise<boolean>;
};

/** Everything this renderer can draw; the phone shows these tools only. */
const CAPS: Caps = {
  pointer: true,
  draw: true,
  blank: true,
  tools: ["hl", "pen", "rect", "spot"],
  undo: true,
  colors: true,
  goto: true,
};

export default function PdfDisplay({ info, onEnded }: { info: DisplayInfo; onEnded: () => void }) {
  const t = useT();
  useWakeLock();
  const { asked, request } = useRemoteFullscreen();
  const pageCanvas = useRef<HTMLCanvasElement>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const pdf = useRef<Pdf | null>(null);
  const channel = useRef<RealtimeChannel | null>(null);
  const subscribed = useRef(false);
  // One list of marks per page: turning a page hides the previous page's ink
  // and brings it back unchanged. Coordinates are slide fractions, so the
  // same marks are redrawn at any canvas size.
  const inkState = useRef<InkState>(createInkState());
  const renderTask = useRef<Task | null>(null);
  const pagesRef = useRef(0);
  const latest = useRef({ page: info.page, pages: 0, blank: false, ratio: 16 / 9 });

  const [page, setPage] = useState(info.page);
  const pageRef = useRef(info.page); // the page Realtime messages apply to
  const [pages, setPages] = useState(0);
  const [blank, setBlank] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState("");
  const [win, setWin] = useState({ w: 0, h: 0 });
  /** One page back (-1) or forward (1), kept inside the document. */
  const step = useCallback((d: number) => setPage((p) => Math.min(Math.max(1, p + d), pagesRef.current || p)), []);
  const [box, setBox] = useState({ w: 0, h: 0, ratio: 16 / 9 });

  const redraw = useCallback(() => {
    const c = ink.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    drawInk(g, c.width, c.height, inkState.current, pageRef.current);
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
      caps: CAPS,
    };
    void channel.current?.send({ type: "broadcast", event: EVENT, payload });
  }, []);

  /** End session, pressed on this PC: the server first, then the phone is told. */
  const endHere = async () => {
    const ended = info.end ? await info.end() : info.sessionId ? await endSession(info.sessionId) : false;
    if (!ended) return false;
    await channel.current?.send({ type: "broadcast", event: EVENT, payload: { type: "end" } });
    onEnded();
    return true;
  };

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
      const m = payload as Msg | RemoteMsg;
      switch (m.type) {
        case "fullscreen":
          void request().then((ok) => {
            if (!ok) void ch.send({ type: "broadcast", event: EVENT, payload: { type: "fullscreen-blocked" } });
          });
          break;
        case "hello":
          sendState();
          break;
        case "nav":
          setPage((p) => Math.min(Math.max(1, p + m.d), pagesRef.current || p));
          break;
        case "goto": {
          // A tile of the phone's slide strip. Checked like any other message.
          const n = gotoPage(m.page, pagesRef.current);
          if (n !== null) setPage(n);
          break;
        }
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
        case "draw":
        case "shape":
        case "undo":
        case "clear":
          if (applyInk(inkState.current, m, pageRef.current)) redraw();
          break;
        case "end":
          setEnded(true);
          break;
      }
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") {
        // First contact, or the channel came back after a drop: the remote
        // gets the current slide again.
        subscribed.current = true;
        sendState();
        redraw(); // first subscription, or the channel came back after a drop
      }
    });
    return () => {
      subscribed.current = false;
      void rt.removeChannel(ch);
    };
  }, [info.channelKey, redraw, sendState, request]);

  // Keep the controller in sync
  useEffect(() => {
    pagesRef.current = pages;
    pageRef.current = page;
    latest.current = { page, pages, blank, ratio: box.ratio };
    sendState();
  }, [page, pages, blank, box.ratio, sendState]);

  // Remembered for the next presentation, also when the phone is not connected.
  usePageSave(info.sessionId, page);

  // New page -> that page's own ink
  useEffect(() => {
    redraw();
  }, [page, redraw]);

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
        case "z":
          // Same as Undo on the phone: remove the newest mark on this page.
          if (undoInk(inkState.current, pageRef.current)) redraw();
          break;
        case "f":
          toggleFullscreen();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [redraw]);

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
        // Sizing a canvas clears it, so the ink of this page is drawn again
        // right after: that is what keeps the marks through resizes and
        // re-renders.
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

      <PresentBar page={page} pages={pages} onStep={step} onEnd={endHere} asked={asked} />
    </div>
  );
}
