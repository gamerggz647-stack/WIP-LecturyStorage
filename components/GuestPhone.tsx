"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ControlPanel, { type RemoteHooks } from "@/components/ControlPanel";
import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import { LogoMark, Wordmark } from "@/components/Logo";
import { IconFile, IconTrash, IconUpload } from "@/components/Icons";
import { realtime } from "@/lib/supabase/realtime";
import { useT } from "@/lib/i18n/client";
import {
  GUEST_BUCKET,
  GUEST_MAX_FILES_PER_GUEST,
  GUEST_MAX_FILE_BYTES,
  GUEST_PING_MS,
  GUEST_WARN_SECONDS,
  formatCode,
  formatRemaining,
  formatSize,
  normalizeCode,
  type GuestState,
} from "@/lib/guest";
import { UPLOAD_TYPES, sniffMatches } from "@/lib/limits";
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

/**
 * A guest phone: joins a room with its code (typed, or from the QR code on the
 * screen), sends PDFs into the room's pool and presents one at a time. While
 * another phone presents, "Present" waits; this phone's turn comes when that
 * phone ends its session. The presenting phone is the same remote a signed-in
 * user has (ControlPanel).
 */
export default function GuestPhone() {
  const t = useT();
  const [booted, setBooted] = useState(false);
  const [identity, setIdentity] = useState<GuestIdentity | null>(null);
  const [closed, setClosed] = useState(false);
  const [code, setCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const wasMine = useRef(false);

  const { state, error, refresh } = useGuestState(identity);
  const left = useCountdown(state?.session.remaining ?? null);
  const token = identity?.token ?? null;
  const mine = state?.presenter?.mine === true && state.presentation !== null;

  async function join(raw: string) {
    const normalized = normalizeCode(raw);
    if (!normalized) return setProblem(errorText(t, "bad_code"));
    setJoining(true);
    setProblem(null);
    const r = await guestApi<{ sessionId: string; token: string }>("join", { body: { code: normalized } });
    setJoining(false);
    if (!r.ok || !r.data.token || !r.data.sessionId) return setProblem(errorText(t, r.data.error));
    const id: GuestIdentity = { role: "guest", token: r.data.token, sessionId: r.data.sessionId, code: normalized };
    saveIdentity(id);
    setClosed(false);
    setIdentity(id);
    window.history.replaceState(null, "", "/guest/phone"); // the code was only for joining; a reload resumes the room
  }

  // Back in a room (reload), or arriving from the QR code on the screen (?code=...).
  useEffect(() => {
    const saved = loadIdentity();
    const typed = normalizeCode(new URLSearchParams(window.location.search).get("code"));
    if (saved?.role === "guest" && (!typed || saved.code === typed)) setIdentity(saved);
    else if (typed) {
      setCode(typed);
      void join(typed);
    }
    setBooted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, []);

  // The room is over, or this phone is not in it (any more).
  useEffect(() => {
    if (error === "expired" || error === "unauthorized") {
      clearIdentity();
      setIdentity(null);
      setClosed(true);
    }
  }, [error]);

  // While this phone presents it must keep saying so: the lock is a lease that
  // runs out when a phone stops answering (a closed tab, a dead battery).
  useEffect(() => {
    if (!token || !mine) return;
    const id = setInterval(async () => {
      const r = await guestApi("presenter", { token, body: {} });
      if (r.status === 409 || r.status === 410 || r.status === 401) refresh();
    }, GUEST_PING_MS);
    return () => clearInterval(id);
  }, [token, mine, refresh]);

  // The turn is over (ended here, ended on the screen, or the lease ran out).
  useEffect(() => {
    if (wasMine.current && !mine) setNotice(t.guest.youEnded);
    wasMine.current = mine;
  }, [mine, t]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(id);
  }, [notice]);

  const hooks: RemoteHooks = {
    // The remote reports the slide and the end of the presentation to the room
    // (an end that did not get through once is tried again: a lost one would keep the lock).
    save: async (body) => {
      if (!token) return;
      const r = await guestApi("presenter", { token, body });
      if (body.end && r.status === 0) await guestApi("presenter", { token, body });
    },
    file: async () => {
      if (!token) return null;
      const r = await guestApi<GuestState>("state?url=1", { token });
      const url = r.data.presentation?.url;
      return r.ok && url ? { url, mime: UPLOAD_TYPES.pdf.mime } : null;
    },
    leave: refresh,
  };

  async function send(file: File) {
    if (!token) return;
    setProblem(null);
    setNotice(null);
    if (file.size > GUEST_MAX_FILE_BYTES) return setProblem(errorText(t, "too_big", { mb: GUEST_MAX_FILE_BYTES / 1024 / 1024 }));
    // A quick look on the phone for an instant answer; the server checks the stored file again.
    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (!sniffMatches("pdf", head)) return setProblem(errorText(t, "not_pdf"));

    setSending(true);
    try {
      const a = await guestApi<{ fileId: string; path: string; token: string }>("upload", { token, body: { name: file.name, size: file.size } });
      if (!a.ok || !a.data.fileId || !a.data.path || !a.data.token) {
        return setProblem(errorText(t, a.data.error, { mb: GUEST_MAX_FILE_BYTES / 1024 / 1024, n: GUEST_MAX_FILES_PER_GUEST }));
      }
      // The bucket only takes application/pdf, and some phones report a PDF with no type at all
      // (or as application/octet-stream): the file is labelled here, after its header was checked.
      const body = new File([file], "document.pdf", { type: UPLOAD_TYPES.pdf.mime });
      const up = await realtime().storage.from(GUEST_BUCKET).uploadToSignedUrl(a.data.path, a.data.token, body);
      if (up.error) {
        await guestApi("files", { token, method: "DELETE", body: { fileId: a.data.fileId } }); // give the place back
        return setProblem(errorText(t, "failed"));
      }
      const done = await guestApi("files", { token, body: { fileId: a.data.fileId } });
      if (!done.ok) return setProblem(errorText(t, done.data.error, { mb: GUEST_MAX_FILE_BYTES / 1024 / 1024 }));
      refresh();
    } finally {
      setSending(false);
    }
  }

  async function present(fileId: string) {
    if (!token) return;
    setProblem(null);
    setNotice(null);
    setStarting(fileId);
    const r = await guestApi("present", { token, body: { fileId } });
    setStarting(null);
    if (!r.ok) {
      if (r.data.error === "busy") setNotice(fill(t.guest.waitFor, { n: String(r.data.presenter ?? "") }));
      else setProblem(errorText(t, r.data.error));
    }
    refresh();
  }

  async function remove(fileId: string) {
    if (!token) return;
    const r = await guestApi("files", { token, method: "DELETE", body: { fileId } });
    if (!r.ok) setProblem(errorText(t, r.data.error));
    refresh();
  }

  const leave = useCallback(() => {
    clearIdentity();
    setIdentity(null);
    setClosed(false);
    setNotice(null);
    setProblem(null);
  }, []);

  // ---- my turn: the remote
  if (identity && state && mine && state.presentation?.channel_key) {
    const p = state.presentation;
    return <ControlPanel key={p.id} sessionId={p.id} channelKey={p.channel_key!} name={p.name} initialPage={p.page} hooks={hooks} />;
  }

  const frame = (children: React.ReactNode) => (
    <main className="mx-auto min-h-dvh w-full max-w-lg p-4">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-7" />
          <Wordmark />
        </div>
        <div className="flex items-center gap-2">
          <LangSwitcher />
          <ThemeToggle />
        </div>
      </header>
      <div className="pt-6">{children}</div>
    </main>
  );

  if (!booted) return frame(<p className="text-muted">{t.common.loading}</p>);

  // ---- not in a room: the code
  if (!identity) {
    return frame(
      <section className="space-y-5 pt-4">
        <p className="eyebrow">{t.guest.title}</p>
        <h1 className="page-title">{closed ? t.guest.expiredTitle : t.guest.joinTitle}</h1>
        {closed && <p className="text-muted">{t.guest.expiredHint}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void join(code);
          }}
          className="space-y-4"
        >
          <label htmlFor="room-code" className="block text-sm font-medium">
            {t.guest.codeLabel}
          </label>
          <input
            id="room-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={7}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="K7M 4PQ"
            className="input text-center font-mono text-2xl uppercase tracking-[0.3em]"
          />
          {problem && (
            <p role="alert" className="text-sm text-danger">
              {problem}
            </p>
          )}
          <button type="submit" disabled={joining || normalizeCode(code) === null} className="btn btn-primary w-full">
            {joining ? t.guest.joining : closed ? t.guest.joinAnother : t.guest.join}
          </button>
        </form>
        <Link href="/guest" className="btn btn-ghost w-full">
          {t.guest.back}
        </Link>
      </section>,
    );
  }

  if (!state) return frame(<p className="text-muted">{t.common.loading}</p>);

  // ---- in the room: the pool
  const other = state.presenter && !state.presenter.mine ? state.presenter.n : null;
  const warn = left !== null && left <= GUEST_WARN_SECONDS;
  return frame(
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 rounded-lg border bg-surface p-3">
        <div className="min-w-0">
          <p className="font-mono text-lg font-semibold tracking-[0.15em]">{formatCode(state.session.code)}</p>
          <p className={`text-sm ${warn ? "text-warning" : "text-muted"}`}>
            {fill(t.guest.phone, { n: state.me.n })} · {fill(t.guest.timeLeft, { time: formatRemaining(left ?? state.session.remaining) })}
          </p>
        </div>
        <button type="button" onClick={leave} className="btn btn-ghost btn-sm shrink-0">
          {t.guest.leave}
        </button>
      </div>

      {error === "network" && (
        <p role="status" className="text-sm text-warning">
          {t.control.reconnecting}
        </p>
      )}
      {other !== null && (
        <p role="status" className="rounded-lg border bg-surface-2 px-3 py-2 text-sm">
          {fill(t.guest.waitFor, { n: other })}
        </p>
      )}
      {notice && other === null && (
        <p role="status" className="rounded-lg border bg-surface-2 px-3 py-2 text-sm">
          {notice}
        </p>
      )}

      <div>
        <input
          ref={picker}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // the same file may be chosen again
            if (file) void send(file);
          }}
        />
        <button type="button" onClick={() => picker.current?.click()} disabled={sending} className="btn btn-primary w-full">
          <IconUpload className="size-4" />
          {sending ? t.guest.sending : t.guest.send}
        </button>
        {problem && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {problem}
          </p>
        )}
      </div>

      <section aria-live="polite">
        <h2 className="text-lg font-semibold">{t.guest.files}</h2>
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
                  onClick={() => present(f.id)}
                  disabled={other !== null || starting !== null}
                  className="btn btn-primary btn-sm shrink-0"
                >
                  {t.guest.present}
                </button>
                {f.mine && (
                  <button
                    type="button"
                    onClick={() => remove(f.id)}
                    aria-label={`${t.guest.remove}: ${f.name}`}
                    title={t.guest.remove}
                    className="icon-btn shrink-0"
                  >
                    <IconTrash className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>,
  );
}
