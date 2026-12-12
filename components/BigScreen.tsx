"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { switchRole } from "@/app/actions/role";
import { getClientId, defaultDeviceName } from "@/lib/device";
import { endSession, useFullscreen } from "@/lib/display";
import { useT } from "@/lib/i18n/client";
import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import PdfDisplay from "@/components/PdfDisplay";
import PptxDisplay from "@/components/PptxDisplay";
import { LogoMark, Wordmark } from "@/components/Logo";
import { IconExpand, IconPencil, IconShrink } from "@/components/Icons";

export const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const PDF_MIME = "application/pdf";

type Session = { id: string; channelKey: string; page: number; url: string; name: string; mime: string };
/** Poll reply: `url` is omitted for the session this screen already shows (`have`). */
type Polled = Omit<Session, "url"> & { url?: string };
type Device = { id: string; name: string };

/**
 * The PC side of the presentation system: after QR login and the Big Screen
 * choice, this page registers the browser as a Big Screen device and then
 * waits for a presentation that the phone assigns to it.
 */
export default function BigScreen({ role }: { role: "control" | "screen" | null }) {
  const t = useT();
  const router = useRouter();
  // F11 is handled here, for the waiting screen and for every presentation (lib/display.ts).
  const fullscreen = useFullscreen({ key: true });
  const [screen, setScreen] = useState(role === "screen"); // acting as a Big Screen
  const [device, setDevice] = useState<Device | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [ended, setEnded] = useState(false);
  const [busy, setBusy] = useState(false);
  // Whether the last request failed; the words for it are looked up when it is shown,
  // so they follow a change of language.
  const [failed, setFailed] = useState(false);
  const sessionRef = useRef<Session | null>(null);
  const registered = useRef(false);

  /** The presentation was ended on this PC: back to the waiting screen. */
  function closed() {
    sessionRef.current = null;
    setSession(null);
    setEnded(true);
    setTimeout(() => setEnded(false), 4000);
  }

  async function becomeScreen() {
    setBusy(true);
    setFailed(false);
    try {
      await switchRole("screen");
      setScreen(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function exit() {
    try {
      await switchRole("control");
    } catch {}
    router.push("/");
  }

  async function rename() {
    const name = window.prompt(t.screen.namePrompt, device?.name ?? "");
    if (!name || name === device?.name) return;
    try {
      const res = await fetch("/api/devices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: getClientId(), name }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.device) setDevice(d.device);
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  }

  // Register this browser as a Big Screen device, then poll for the
  // presentation assigned to it. The poll doubles as the presence heartbeat.
  useEffect(() => {
    if (!screen) return;
    let stopped = false;
    let inFlight = false;
    const clientId = getClientId();

    const tick = async (register = false) => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        if (register || !registered.current) {
          const res = await fetch("/api/devices", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ clientId, name: defaultDeviceName(), role: "screen" }),
          });
          const d = await res.json().catch(() => ({}));
          if (res.ok && d.device) {
            registered.current = true;
            setDevice(d.device);
            setFailed(false);
          } else if (!registered.current) {
            // e.g. the devices table migration has not been applied yet
            setFailed(true);
          }
        }
        const res = await fetch("/api/control/assigned", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId, have: sessionRef.current?.id ?? null }),
        });
        if (res.ok) {
          setFailed(false);
          const d = await res.json().catch(() => ({}));
          const s = (d.session ?? null) as Polled | null;
          const prev = sessionRef.current;
          if (!s) {
            // The phone ended the presentation (or it expired).
            if (prev) {
              sessionRef.current = null;
              setSession(null);
              setEnded(true);
              setTimeout(() => setEnded(false), 4000);
            }
          } else if ((!prev || prev.id !== s.id) && s.url) {
            // New assignment, or the phone presented a different file. (Always
            // carries a url: `have` named a different session or none.)
            const next: Session = { ...s, url: s.url };
            sessionRef.current = next;
            setSession(next);
          }
        } else if (res.status >= 500) {
          // e.g. the signed file URL could not be created — say so instead of
          // silently staying on the waiting screen forever.
          setFailed(true);
        }
      } catch {
        /* transient network error — the next tick retries */
      } finally {
        inFlight = false;
      }
    };

    const onVisible = () => {
      if (!document.hidden) void tick(); // catch up right away after sleep
    };
    document.addEventListener("visibilitychange", onVisible);
    void tick(true);
    const interval = setInterval(() => void tick(), 3_000);
    return () => {
      stopped = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [screen]);

  // Presenting: hand over to the format renderer. The session id lets the
  // display remember the slide itself (lib/display.ts).
  if (session) {
    const info = { channelKey: session.channelKey, page: session.page, url: session.url, name: session.name, sessionId: session.id };
    if (session.mime === PDF_MIME) return <PdfDisplay key={session.id} info={info} onEnded={closed} />;
    if (session.mime === PPTX_MIME) return <PptxDisplay key={session.id} info={info} onEnded={closed} />;
    return (
      <main className="grid min-h-dvh place-items-center bg-black p-6 text-center text-white">
        <p className="max-w-md text-sm text-white/80">{t.screen.unsupported}</p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={async () => {
            if (await endSession(session.id)) closed();
          }}
        >
          {t.control.end}
        </button>
      </main>
    );
  }

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="fixed left-4 top-4 flex items-center gap-2.5">
        <LogoMark className="size-7" />
        <Wordmark />
      </div>
      <div className="fixed right-4 top-4 flex items-center gap-2">
        <LangSwitcher />
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md">
        {!screen ? (
          <section className="space-y-5">
            <p className="eyebrow">{t.screen.title}</p>
            <h1 className="page-title">{t.screen.setup}</h1>
            <p className="text-muted">{t.screen.setupHint}</p>
            {failed && (
              <p role="alert" className="text-sm text-danger">
                {t.control.failed}
              </p>
            )}
            <button type="button" onClick={becomeScreen} disabled={busy} className="btn btn-primary w-full">
              {busy ? t.common.loading : t.screen.setupGo}
            </button>
          </section>
        ) : (
          <section className="space-y-6">
            <div>
              <p className="eyebrow">{t.screen.title}</p>
              <h1 className="page-title mt-2 flex items-center gap-1.5">
                <span className="min-w-0 truncate">{device?.name ?? t.screen.title}</span>
                {device && (
                  <button
                    type="button"
                    onClick={rename}
                    aria-label={t.screen.rename}
                    title={t.screen.rename}
                    className="icon-btn shrink-0"
                  >
                    <IconPencil className="size-4" />
                  </button>
                )}
              </h1>
              <p className="mt-3 flex items-center gap-2 text-sm text-success">
                <span aria-hidden="true" className="size-2 rounded-full bg-success" />
                {t.devices.online}
              </p>
            </div>

            <div className="rounded-lg border bg-surface p-4" aria-live="polite">
              <p className="font-medium">{ended ? t.screen.ended : t.screen.waiting}</p>
              <p className="mt-1 text-sm text-muted">{t.screen.waitingHint}</p>
            </div>

            {failed && (
              <p role="alert" className="text-sm text-danger">
                {t.control.failed}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              {fullscreen.supported && (
                <button type="button" onClick={fullscreen.toggle} aria-pressed={fullscreen.active} className="btn btn-primary">
                  {fullscreen.active ? <IconShrink className="size-4" /> : <IconExpand className="size-4" />}
                  {fullscreen.active ? t.present.exitFullscreen : t.present.fullscreen}
                  {!fullscreen.active && (
                    <kbd className="rounded border border-current/40 px-1.5 text-xs font-medium opacity-80">
                      {t.present.fullscreenKey}
                    </kbd>
                  )}
                </button>
              )}
              <button type="button" onClick={exit} className="btn btn-secondary">
                {t.screen.exit}
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
