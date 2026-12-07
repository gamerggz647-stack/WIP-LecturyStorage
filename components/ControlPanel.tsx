"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { realtime, EVENT, type Caps, type Msg } from "@/lib/supabase/realtime";
import { useT } from "@/lib/i18n/client";

type Tool = "laser" | "hl" | "pen";
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export default function ControlPanel({
  sessionId,
  channelKey,
  name,
  initialPage,
}: {
  sessionId: string;
  channelKey: string;
  name: string;
  initialPage: number;
}) {
  const t = useT();
  const router = useRouter();
  const [page, setPage] = useState(initialPage);
  const [pages, setPages] = useState(0);
  const [ratio, setRatio] = useState(16 / 9);
  const [blank, setBlank] = useState(false);
  const [connected, setConnected] = useState(false);
  const [tool, setTool] = useState<Tool>("laser");
  const [ending, setEnding] = useState(false);
  // Renderer capabilities: PDF supports everything; slides navigate only.
  const [caps, setCaps] = useState<Caps>({ pointer: true, draw: true, blank: true });

  const channel = useRef<RealtimeChannel | null>(null);
  const subscribed = useRef(false);
  const pageRef = useRef(initialPage);
  const pad = useRef<HTMLDivElement>(null);
  const lastSent = useRef(0);
  const pressed = useRef(false);

  const send = useCallback((payload: Msg) => {
    if (!subscribed.current) return;
    void channel.current?.send({ type: "broadcast", event: EVENT, payload });
  }, []);

  const save = useCallback(
    (body: { page?: number; end?: boolean }) =>
      fetch("/api/control/update", {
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
      const m = payload as Msg;
      if (m.type !== "state") return;
      pageRef.current = m.page;
      setPage(m.page);
      setPages(m.pages);
      setRatio(m.ratio);
      setBlank(m.blank);
      if (m.caps) setCaps(m.caps);
      setConnected(true);
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") {
        subscribed.current = true;
        send({ type: "hello" });
      }
    });
    return () => {
      subscribed.current = false;
      void rt.removeChannel(ch);
    };
  }, [channelKey, send]);

  // Ask for the display's state until it answers
  useEffect(() => {
    if (connected) return;
    const id = setInterval(() => send({ type: "hello" }), 2000);
    return () => clearInterval(id);
  }, [connected, send]);

  // Remember the page (debounced) so a refreshed display comes back to it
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

  // Keep the phone screen awake while controlling
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const acquire = async () => {
      try {
        lock = (await navigator.wakeLock?.request("screen")) ?? null;
      } catch {}
    };
    const onVisible = () => document.visibilityState === "visible" && void acquire();
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => {});
    };
  }, []);

  function at(e: PointerEvent) {
    const r = pad.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  }
  function down(e: PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pressed.current = true;
    lastSent.current = Date.now();
    const { x, y } = at(e);
    send(tool === "laser" ? { type: "laser", x, y } : { type: "draw", tool, x, y, start: true });
  }
  function move(e: PointerEvent) {
    if (!pressed.current) return;
    const now = Date.now();
    if (now - lastSent.current < 40) return; // ~25 msgs/s
    lastSent.current = now;
    const { x, y } = at(e);
    send(tool === "laser" ? { type: "laser", x, y } : { type: "draw", tool, x, y, start: false });
  }
  function up(e: PointerEvent) {
    if (!pressed.current) return;
    pressed.current = false;
    const { x, y } = at(e);
    send(tool === "laser" ? { type: "laser", x: null } : { type: "draw", tool, x, y, start: false });
  }

  async function end() {
    if (!window.confirm(t.control.endConfirm)) return;
    setEnding(true);
    send({ type: "end" });
    await save({ end: true });
    router.push("/");
  }

  const tools: { id: Tool; label: string }[] = [
    { id: "laser", label: t.control.pointer },
    { id: "hl", label: t.control.highlight },
    { id: "pen", label: t.control.pen },
  ];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 p-4">
      <header className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate font-medium">{name}</p>
        <span className={`shrink-0 text-xs ${connected ? "text-success" : "text-warning"}`}>
          {connected ? t.control.connected : t.control.waiting}
        </span>
      </header>

      <p className="text-center text-4xl font-semibold tabular-nums">
        {page} <span className="text-muted">/ {pages || "–"}</span>
      </p>

      {(caps.pointer || caps.draw) && (
        <div
          ref={pad}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="mx-auto grid w-full touch-none select-none place-items-center rounded-xl border bg-surface-2 text-sm text-muted"
          style={{ aspectRatio: ratio, width: `min(100%, ${45 * ratio}dvh)` }}
        >
          {t.control.padHint}
        </div>
      )}

      {(caps.pointer || caps.draw) && (
        <div className="grid grid-cols-4 gap-2">
          {tools.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => setTool(x.id)}
              className={`btn px-2 ${tool === x.id ? "btn-primary" : "btn-secondary"}`}
            >
              {x.label}
            </button>
          ))}
          <button type="button" onClick={() => send({ type: "clear" })} className="btn btn-secondary px-2">
            {t.control.clear}
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => send({ type: "nav", d: -1 })} className="btn btn-secondary h-20 text-lg">
          ← {t.control.prev}
        </button>
        <button type="button" onClick={() => send({ type: "nav", d: 1 })} className="btn btn-primary h-20 text-lg">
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

      <footer className="mt-auto flex items-center justify-end gap-3 pt-2 text-sm text-muted">
        <button type="button" onClick={end} disabled={ending} className="btn btn-ghost text-danger">
          {t.control.end}
        </button>
      </footer>
    </main>
  );
}
