"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useT } from "@/lib/i18n/client";

// Client-side lifetime of one QR code. Keep it <= the server-side expiry.
const QR_TTL_MS = 120_000;

type Qr = { id: string; secret: string };
type Err = "" | "create" | "check" | "limited";

/** Back-off for a 429: the server's Retry-After (seconds), default 5, clamped to 1–60. */
function retryAfterMs(res: Response): number {
  const raw = res.headers.get("Retry-After");
  const n = raw !== null && raw.trim() !== "" ? Number(raw) : NaN;
  const seconds = Number.isFinite(n) ? n : 5;
  return Math.min(60, Math.max(1, seconds)) * 1000;
}

/** Parsed JSON object, or null for anything else (e.g. an HTML error page from a proxy). */
async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const v: unknown = await res.json();
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export default function QrLogin() {
  const t = useT();
  const [qr, setQr] = useState<Qr | null>(null);
  const [error, setError] = useState<Err>("");

  useEffect(() => {
    let stopped = false;
    let gen = 0; // invalidates work that belongs to older QR codes
    let expiresAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined; // next poll / retry
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    // Work that came due while the tab was hidden; the visibilitychange
    // handler resumes it. A forgotten background tab must neither poll nor
    // keep minting new QR rows.
    let paused: (() => void) | null = null;

    const clearTimers = () => {
      if (timer) clearTimeout(timer);
      if (expiryTimer) clearTimeout(expiryTimer);
    };

    const run = (fn: () => void) => {
      if (stopped) return;
      if (document.hidden) paused = fn;
      else fn();
    };

    const later = (fn: () => void, ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => run(fn), ms);
    };

    async function start() {
      clearTimers();
      paused = null;
      const my = ++gen;
      expiresAt = 0;
      setQr(null);

      const retry = (kind: Err, ms: number) => {
        if (stopped || my !== gen) return;
        setError(kind);
        later(() => {
          if (my === gen) void start();
        }, ms);
      };

      let res: Response;
      try {
        res = await fetch("/api/qr/create", { method: "POST" });
      } catch {
        return retry("create", 3000);
      }
      if (stopped || my !== gen) return;
      if (res.status === 429) return retry("limited", retryAfterMs(res));

      const body = await readJson(res);
      if (stopped || my !== gen) return;
      if (!res.ok || !body || typeof body.id !== "string" || typeof body.secret !== "string") {
        return retry("create", 3000);
      }

      const current: Qr = { id: body.id, secret: body.secret };
      setError("");
      setQr(current);

      // auto-refresh when this QR expires (deferred while the tab is hidden)
      expiresAt = Date.now() + QR_TTL_MS;
      expiryTimer = setTimeout(() => {
        if (my === gen) run(() => void start());
      }, QR_TTL_MS);

      const poll = async () => {
        const again = (ms: number) =>
          later(() => {
            if (my === gen) void poll();
          }, ms);

        let r: Response;
        try {
          r = await fetch("/api/qr/status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(current),
          });
        } catch {
          if (stopped || my !== gen) return;
          setError("check");
          return again(3000);
        }
        if (stopped || my !== gen) return;

        // Rate limited: wait and ask again about the SAME code. Creating a new
        // QR here would only add load.
        if (r.status === 429) return again(retryAfterMs(r));

        const result = await readJson(r);
        if (stopped || my !== gen) return;
        if (!result) {
          setError("check"); // non-JSON reply: transient
          return again(3000);
        }
        setError(""); // a transient error has recovered
        if (result.status === "ok") {
          window.location.assign("/");
          return;
        }
        if (result.status === "pending") return again(2000);
        run(() => void start()); // expired / used / invalid on the server
      };

      void poll();
    }

    const onVisible = () => {
      if (stopped || document.hidden) return;
      // Asleep/hidden past expiry -> a fresh code right away.
      if (expiresAt && Date.now() >= expiresAt) {
        void start();
        return;
      }
      const fn = paused;
      paused = null;
      fn?.();
    };
    document.addEventListener("visibilitychange", onVisible);

    run(() => void start());
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      clearTimers();
    };
  }, []);

  const errorText =
    error === "create"
      ? t.qr.createFailed
      : error === "limited"
        ? t.qr.tooMany
        : error === "check"
          ? t.qr.retrying
          : "";

  if (!qr)
    return (
      <p role={error ? "alert" : undefined} className="text-center text-sm text-muted">
        {errorText || t.qr.loading}
      </p>
    );

  return (
    <div className="space-y-3 text-center">
      <div style={{ background: "#fff", padding: 16, display: "inline-block", borderRadius: 12, border: "1px solid var(--line)" }}>
        <QRCodeSVG
          value={`${window.location.origin}/qr/approve?id=${encodeURIComponent(qr.id)}`}
          size={220}
          bgColor="#ffffff"
          fgColor="#000000"
          level="M"
          marginSize={4}
        />
      </div>
      <p className="text-sm text-muted">{t.qr.scanHint}</p>
      {errorText && <p role="status" className="text-sm text-warning">{errorText}</p>}
    </div>
  );
}
