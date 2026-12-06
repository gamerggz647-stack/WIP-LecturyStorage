"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useT } from "@/lib/i18n/client";

// Client-side lifetime of one QR code. Keep it <= the server-side expiry.
const QR_TTL_MS = 120_000;

type Qr = { id: string; secret: string };
type Err = "" | "create" | "check";

export default function QrLogin() {
  const t = useT();
  const [qr, setQr] = useState<Qr | null>(null);
  const [error, setError] = useState<Err>("");

  useEffect(() => {
    let stopped = false;
    let gen = 0; // invalidates polling of older QR codes
    let expiresAt = 0;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;

    const clearTimers = () => {
      if (pollTimer) clearTimeout(pollTimer);
      if (expiryTimer) clearTimeout(expiryTimer);
    };

    async function start() {
      clearTimers();
      const my = ++gen;
      try {
        setError("");
        setQr(null);
        const response = await fetch("/api/qr/create", { method: "POST" });
        const current = await response.json();
        if (!response.ok || typeof current.id !== "string" || typeof current.secret !== "string") {
          throw new Error("create");
        }
        if (stopped || my !== gen) return;
        setQr(current as Qr);

        // auto-refresh when this QR expires
        expiresAt = Date.now() + QR_TTL_MS;
        expiryTimer = setTimeout(() => {
          if (!stopped && my === gen) void start();
        }, QR_TTL_MS);

        const poll = async () => {
          try {
            const res = await fetch("/api/qr/status", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(current),
            });
            const result = await res.json();
            if (stopped || my !== gen) return;
            setError(""); // a transient network error has recovered
            if (result.status === "ok") {
              window.location.assign("/");
              return;
            }
            if (result.status === "pending") {
              pollTimer = setTimeout(poll, 2000);
              return;
            }
            void start(); // expired / invalid on the server
          } catch {
            if (!stopped && my === gen) {
              setError("check");
              pollTimer = setTimeout(poll, 3000);
            }
          }
        };

        void poll();
      } catch {
        if (!stopped && my === gen) {
          setError("create");
          pollTimer = setTimeout(start, 3000);
        }
      }
    }

    // Tab was asleep/hidden past expiry -> refresh immediately on return
    const onVisible = () => {
      if (document.visibilityState === "visible" && expiresAt && Date.now() >= expiresAt) void start();
    };
    document.addEventListener("visibilitychange", onVisible);

    void start();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      clearTimers();
    };
  }, []);

  const errorText = error === "create" ? t.qr.createFailed : error === "check" ? t.qr.retrying : "";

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
