"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { realtime, EVENT, type Caps, type Msg } from "@/lib/supabase/realtime";
import { useT } from "@/lib/i18n/client";
import { loadPptx, type Pptx } from "@/lib/pptx";
import { endSession, toggleFullscreen, usePageSave, useRemoteFullscreen, useWakeLock, type RemoteMsg } from "@/lib/display";
import PresentBar from "@/components/PresentBar";
import { gotoPage } from "@/lib/remote";
import PptxSlide from "@/components/PptxSlide";

/** `sessionId`: lets the display remember the slide itself (see lib/display.ts). */
type DisplayInfo = { channelKey: string; page: number; url: string; name: string; sessionId?: string };

/** Slide remote: navigation, blank screen, fullscreen. No pointer/drawing. */
const CAPS: Caps = { pointer: false, draw: false, blank: true, goto: true };

export default function PptxDisplay({ info, onEnded }: { info: DisplayInfo; onEnded: () => void }) {
  const t = useT();
  useWakeLock();
  const { asked, request } = useRemoteFullscreen();
  const [deck, setDeck] = useState<Pptx | null>(null);
  const [slide, setSlide] = useState(info.page);
  const [blank, setBlank] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState("");
  const [win, setWin] = useState({ w: 0, h: 0 });
  const channel = useRef<RealtimeChannel | null>(null);
  const subscribed = useRef(false);
  const slidesRef = useRef(0);
  /** One slide back (-1) or forward (1), kept inside the deck. */
  const step = useCallback((d: number) => setSlide((p) => Math.min(Math.max(1, p + d), slidesRef.current || p)), []);
  const latest = useRef({ page: info.page, pages: 0, ratio: 16 / 9, blank: false });

  const sendState = useCallback(() => {
    const s = latest.current;
    if (!subscribed.current || !s.pages) return;
    const payload: Msg = { type: "state", page: s.page, pages: s.pages, ratio: s.ratio, blank: s.blank, caps: CAPS };
    void channel.current?.send({ type: "broadcast", event: EVENT, payload });
  }, []);

  /** End session, pressed on this PC: the server first, then the phone is told. */
  const endHere = async () => {
    if (!info.sessionId || !(await endSession(info.sessionId))) return false;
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
          setSlide((p) => Math.min(Math.max(1, p + m.d), slidesRef.current || p));
          break;
        case "goto": {
          // A tile of the phone's slide strip. Checked like any other message.
          const n = gotoPage(m.page, slidesRef.current);
          if (n !== null) setSlide(n);
          break;
        }
        case "blank":
          setBlank(m.on);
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
      }
    });
    return () => {
      subscribed.current = false;
      void rt.removeChannel(ch);
    };
  }, [info.channelKey, sendState, request]);

  // Keep the controller in sync
  useEffect(() => {
    if (!deck) return;
    slidesRef.current = deck.slides.length;
    latest.current = { page: slide, pages: deck.slides.length, ratio: deck.width / deck.height, blank };
    sendState();
  }, [slide, deck, blank, sendState]);

  // Remembered for the next presentation, also when the phone is not connected.
  usePageSave(info.sessionId, slide);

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
        <PresentBar page={1} pages={0} onStep={step} onEnd={endHere} asked={asked} />
      </div>
    );

  const s = Math.min(win.w / deck.width, win.h / deck.height);
  const current = deck.slides[slide - 1];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden bg-black text-white">
      <div
        className="relative overflow-hidden"
        style={{ width: deck.width * s, height: deck.height * s, background: current?.background ?? "#fff" }}
      >
        {current && <PptxSlide slide={current} scale={s} />}

        {blank && <div className="absolute inset-0 z-10 bg-black" />}
        {ended && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-black text-xl">{t.control.ended}</div>
        )}
      </div>

      <PresentBar page={slide} pages={deck.slides.length} onStep={step} onEnd={endHere} asked={asked} />
    </div>
  );
}
