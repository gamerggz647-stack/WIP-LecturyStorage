"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { realtime, EVENT, type Msg } from "@/lib/supabase/realtime";
import { useT } from "@/lib/i18n/client";
import { loadPptx, type Pptx } from "@/lib/pptx";

type DisplayInfo = { channelKey: string; page: number; url: string; name: string };

/** Slide remote: navigation, blank screen, fullscreen. No pointer/drawing. */
const CAPS = { pointer: false, draw: false, blank: true };
const EMU_PER_PT = 12700;
const TEXT_INSET = 91440; // PowerPoint's default text inset (EMU)

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

/** Default text color: contrast against the slide background. */
function textColor(background: string | undefined): string {
  if (!background) return "#000";
  const r = parseInt(background.slice(1, 3), 16);
  const g = parseInt(background.slice(3, 5), 16);
  const b = parseInt(background.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55 ? "#fff" : "#000";
}

export default function PptxDisplay({ info }: { info: DisplayInfo }) {
  const t = useT();
  const [deck, setDeck] = useState<Pptx | null>(null);
  const [slide, setSlide] = useState(info.page);
  const [blank, setBlank] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState("");
  const [win, setWin] = useState({ w: 0, h: 0 });
  const channel = useRef<RealtimeChannel | null>(null);
  const subscribed = useRef(false);
  const slidesRef = useRef(0);
  const latest = useRef({ page: info.page, pages: 0, ratio: 16 / 9, blank: false });

  const sendState = useCallback(() => {
    const s = latest.current;
    if (!subscribed.current || !s.pages) return;
    const payload: Msg = { type: "state", page: s.page, pages: s.pages, ratio: s.ratio, blank: s.blank, caps: CAPS };
    void channel.current?.send({ type: "broadcast", event: EVENT, payload });
  }, []);

  // Window size
  useEffect(() => {
    const on = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  // Load and parse the deck
  useEffect(() => {
    let cancelled = false;
    let loaded: Pptx | null = null;
    (async () => {
      try {
        loaded = await loadPptx(info.url);
        if (cancelled) return;
        setDeck(loaded);
        setSlide((p) => Math.min(Math.max(1, p), loaded!.slides.length));
      } catch (e) {
        if (!cancelled) {
          // "zip-limit": too many slides/entries or content that inflates past the limits
          setError(e instanceof Error && e.message === "zip-limit" ? t.screen.tooComplex : t.screen.loadFailed);
        }
      }
    })();
    return () => {
      cancelled = true;
      loaded?.blobUrls.forEach((u) => URL.revokeObjectURL(u));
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
          setSlide((p) => Math.min(Math.max(1, p + m.d), slidesRef.current || p));
          break;
        case "blank":
          setBlank(m.on);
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
  }, [info.channelKey, sendState]);

  // Keep the controller in sync
  useEffect(() => {
    if (!deck) return;
    slidesRef.current = deck.slides.length;
    latest.current = { page: slide, pages: deck.slides.length, ratio: deck.width / deck.height, blank };
    sendState();
  }, [slide, deck, blank, sendState]);

  // Physical clickers send PageUp/PageDown or arrow keys
  useEffect(() => {
    const go = (d: number) => setSlide((p) => Math.min(Math.max(1, p + d), slidesRef.current || p));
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
          setSlide(1);
          break;
        case "End":
          setSlide(slidesRef.current || 1);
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

  if (!deck)
    return (
      <div className="fixed inset-0 z-[60] grid place-items-center overflow-hidden bg-black text-white">
        {error ? (
          <p className="px-6 text-center text-sm text-red-300">{error}</p>
        ) : (
          <p className="text-sm text-white/70">{t.common.loading}</p>
        )}
      </div>
    );

  const s = Math.min(win.w / deck.width, win.h / deck.height);
  const current = deck.slides[slide - 1];
  const fg = textColor(current?.background);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden bg-black text-white">
      <div
        className="relative overflow-hidden"
        style={{ width: deck.width * s, height: deck.height * s, background: current?.background ?? "#fff" }}
      >
        {current?.images.map((img, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={i}
            src={img.url}
            alt=""
            draggable={false}
            style={{ position: "absolute", left: img.x * s, top: img.y * s, width: img.w * s, height: img.h * s }}
          />
        ))}

        {current?.shapes.map((sh, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: sh.x * s,
              top: sh.y * s,
              width: sh.w * s,
              height: sh.h * s,
              background: sh.fill,
              borderRadius: sh.oval ? "50%" : sh.round ? 0.15 * Math.min(sh.w, sh.h) * s : undefined,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              justifyContent: sh.center ? "center" : "flex-start",
              padding: `${(TEXT_INSET / 2) * s}px ${TEXT_INSET * s}px`,
              color: fg,
              fontFamily: "Calibri, Arial, sans-serif",
            }}
          >
            {sh.paras.map((p, pi) => (
              <p
                key={pi}
                style={{
                  margin: 0,
                  textAlign: p.align ?? "left",
                  fontSize: 18 * EMU_PER_PT * s,
                  lineHeight: 1.2,
                }}
              >
                {p.runs.map((r, ri) => (
                  <span
                    key={ri}
                    style={{
                      fontSize: (r.size ?? 18) * EMU_PER_PT * s,
                      fontWeight: r.bold ? 700 : undefined,
                      fontStyle: r.italic ? "italic" : undefined,
                      color: r.color,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {r.text}
                  </span>
                ))}
              </p>
            ))}
          </div>
        ))}

        {blank && <div className="absolute inset-0 z-10 bg-black" />}
        {ended && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-black text-xl">{t.control.ended}</div>
        )}
      </div>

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
