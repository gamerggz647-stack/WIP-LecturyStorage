"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import PdfDisplay from "@/components/PdfDisplay";
import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import { LogoMark, Wordmark } from "@/components/Logo";
import { IconFile, IconLock, IconTrash } from "@/components/Icons";
import { useT } from "@/lib/i18n/client";
import { useWakeLock } from "@/lib/display";
import { GUEST_WARN_SECONDS, formatCode, formatRemaining, formatSize } from "@/lib/guest";
import {
  clearIdentity,
  errorText,
  fill,
  guestApi,
  loadIdentity,
  saveIdentity,
  useCountdown,
  useGuestState,
  type GuestIdentity,
} from "@/lib/guest-client";

/** What the screen is showing of the live presentation (the file's address and the channel arrive once). */
type Shown = { id: string; url: string; channelKey: string; name: string; page: number };

/**
 * The Big Screen of a guest room: opens the room, shows its code and QR, lists
 * the PDFs the phones have sent, and shows the one a phone presents (with the
 * same viewer the signed-in Big Screen uses; the phone steers it as usual).
 */
export default function GuestScreen() {
  const t = useT();
  useWakeLock();
  const [booted, setBooted] = useState(false);
  const [identity, setIdentity] = useState<GuestIdentity | null>(null);
  const [closed, setClosed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const have = useRef("");

  // This browser may already have a room (reload, or the tab was closed by mistake).
  useEffect(() => {
    const saved = loadIdentity();
    if (saved?.role === "host") setIdentity(saved);
    setBooted(true);
  }, []);

  const { state, error, refresh } = useGuestState(identity, () => (have.current ? `?have=${have.current}` : ""));
  const left = useCountdown(state?.session.remaining ?? null);

  // The room is over (time ran out, or it was closed): forget it.
  useEffect(() => {
    if (error === "expired" || error === "unauthorized") {
      clearIdentity();
      setIdentity(null);
      setClosed(true);
    }
  }, [error]);

  // The live presentation. The file's address comes with the first answer that
  // names it; later answers leave it out (`have`), so it is kept here.
  useEffect(() => {
    const p = state?.presentation;
    if (!p) {
      have.current = "";
      setShown(null);
      return;
    }
    if (p.url && p.channel_key && p.id !== have.current) {
      have.current = p.id;
      setShown({ id: p.id, url: p.url, channelKey: p.channel_key, name: p.name, page: p.page });
    }
  }, [state]);

  useEffect(() => {
    if (!confirmClose) return;
    const id = setTimeout(() => setConfirmClose(false), 3000);
    return () => clearTimeout(id);
  }, [confirmClose]);

  async function open() {
    setStarting(true);
    setProblem(null);
    const r = await guestApi<{ sessionId: string; code: string; token: string }>("session", { method: "POST", body: {} });
    setStarting(false);
    if (!r.ok || !r.data.token || !r.data.sessionId || !r.data.code) return setProblem(errorText(t, r.data.error));
    const id: GuestIdentity = { role: "host", token: r.data.token, sessionId: r.data.sessionId, code: r.data.code };
    saveIdentity(id);
    setClosed(false);
    setIdentity(id);
  }

  async function closeRoom() {
    if (!identity) return;
    if (!confirmClose) return setConfirmClose(true);
    setConfirmClose(false);
    const r = await guestApi("session", { token: identity.token, method: "DELETE" });
    if (r.ok || r.status === 410 || r.status === 401) {
      clearIdentity();
      setIdentity(null);
      setClosed(true);
    }
  }

  async function toggleLock() {
    if (!identity || !state) return;
    await guestApi("session", { token: identity.token, method: "PATCH", body: { locked: !state.session.locked } });
    refresh();
  }

  async function removeFile(fileId: string) {
    if (!identity) return;
    const r = await guestApi("files", { token: identity.token, method: "DELETE", body: { fileId } });
    if (!r.ok) setProblem(errorText(t, r.data.error));
    refresh();
  }

  // ---- a presentation is live: the viewer takes the whole screen
  if (state && shown && identity) {
    return (
      <PdfDisplay
        key={shown.id}
        info={{
          channelKey: shown.channelKey,
          page: shown.page,
          url: shown.url,
          name: shown.name,
          // "End session" on this PC frees the lock for the next phone.
          end: async () => (await guestApi("presenter", { token: identity.token, body: { end: true } })).ok,
        }}
        onEnded={refresh}
      />
    );
  }

  const frame = (children: React.ReactNode) => (
    <main className="min-h-dvh p-6 lg:p-10">
      <div className="fixed left-4 top-4 z-10 flex items-center gap-2.5">
        <LogoMark className="size-7" />
        <Wordmark />
      </div>
      <div className="fixed right-4 top-4 z-10 flex items-center gap-2">
        <LangSwitcher />
        <ThemeToggle />
      </div>
      <div className="mx-auto w-full max-w-5xl pt-14">{children}</div>
    </main>
  );

  if (!booted) return frame(<p className="text-muted">{t.common.loading}</p>);

  // ---- no room yet, or the last one is over
  if (!identity || !state) {
    if (identity && !closed) return frame(<p className="text-muted">{t.common.loading}</p>);
    return frame(
      <section className="mx-auto max-w-md space-y-5 pt-10">
        <p className="eyebrow">{t.guest.title}</p>
        <h1 className="page-title">{closed ? t.guest.expiredTitle : t.guest.start}</h1>
        <p className="text-muted">{closed ? t.guest.expiredHint : t.guest.startHint}</p>
        {problem && (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        )}
        <button type="button" onClick={open} disabled={starting} className="btn btn-primary w-full">
          {starting ? t.guest.starting : closed ? t.guest.newRoom : t.guest.start}
        </button>
        <Link href="/guest" className="btn btn-ghost w-full">
          {t.guest.back}
        </Link>
      </section>,
    );
  }

  // ---- the room
  const warn = left !== null && left <= GUEST_WARN_SECONDS;
  const joinUrl = `${window.location.origin}/guest/phone?code=${state.session.code}`;
  return frame(
    <div className="grid gap-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section className="space-y-5">
        <div>
          <p className="eyebrow">{t.guest.title}</p>
          <p className="mt-2 font-mono text-5xl font-semibold tracking-[0.18em]" aria-label={t.guest.codeLabel}>
            {formatCode(state.session.code)}
          </p>
        </div>

        <div className="inline-block rounded-lg border bg-white p-3">
          <QRCodeSVG value={joinUrl} size={200} bgColor="#ffffff" fgColor="#000000" level="M" marginSize={0} />
        </div>
        <p className="text-sm text-muted">{fill(t.guest.joinHere, { site: window.location.host })}</p>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`rounded-full border px-3 py-1 font-medium ${warn ? "border-warning text-warning" : ""}`}>
            {fill(t.guest.timeLeft, { time: formatRemaining(left ?? state.session.remaining) })}
          </span>
          <span className="rounded-full border px-3 py-1 text-muted">{fill(t.guest.phones, { n: state.session.guests })}</span>
        </div>
        {warn && (
          <p role="status" className="text-sm text-warning">
            {fill(t.guest.closingSoon, { time: formatRemaining(left ?? 0) })}
          </p>
        )}
        {error === "network" && (
          <p role="status" className="text-sm text-warning">
            {t.control.reconnecting}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={toggleLock} aria-pressed={state.session.locked} className="btn btn-secondary">
            <IconLock className="size-4" />
            {state.session.locked ? t.guest.unlock : t.guest.lock}
          </button>
          <button type="button" onClick={closeRoom} className="btn btn-ghost">
            {confirmClose ? t.guest.closeConfirm : t.guest.closeRoom}
          </button>
        </div>
        {state.session.locked && <p className="text-sm text-muted">{t.guest.locked}</p>}
      </section>

      <section aria-live="polite">
        <h2 className="text-lg font-semibold">{t.guest.files}</h2>
        {problem && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {problem}
          </p>
        )}
        {state.files.length === 0 ? (
          <p className="mt-3 rounded-lg border bg-surface p-4 text-muted">{t.guest.noFiles}</p>
        ) : (
          <ul className="mt-3 divide-y rounded-lg border bg-surface">
            {state.files.map((f) => (
              <li key={f.id} className="flex items-center gap-3 p-3">
                <IconFile className="size-5 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{f.name}</p>
                  <p className="text-sm text-muted">
                    {formatSize(f.size)} · {fill(t.guest.phone, { n: f.by })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeFile(f.id)}
                  aria-label={`${t.guest.remove}: ${f.name}`}
                  title={t.guest.remove}
                  className="icon-btn shrink-0"
                >
                  <IconTrash className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-sm text-muted">{t.screen.waitingHint}</p>
      </section>
    </div>,
  );
}
