"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";

type Qr = { id: string; secret: string };

export default function QrLogin() {
  const [qr, setQr] = useState<Qr | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function start() {
      try {
        setError("");
        setQr(null);
        const response = await fetch("/api/qr/create", { method: "POST" });
        const current = await response.json();
        if (!response.ok || typeof current.id !== "string" || typeof current.secret !== "string") {
          throw new Error(current.error ?? "Could not create a sign-in QR code.");
        }
        if (stopped) return;
        setQr(current as Qr);

        const poll = async () => {
          try {
            const response = await fetch("/api/qr/status", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(current),
            });
            const result = await response.json();
            if (stopped) return;
            if (result.status === "ok") {
              window.location.assign("/");
              return;
            }
            if (result.status === "pending") {
              timer = setTimeout(poll, 2000);
              return;
            }
            await start();
          } catch {
            if (!stopped) {
              setError("Could not check this QR code. Retrying…");
              timer = setTimeout(poll, 3000);
            }
          }
        };

        void poll();
      } catch (cause) {
        if (!stopped) {
          setError(cause instanceof Error ? cause.message : "Could not create a sign-in QR code.");
          timer = setTimeout(start, 3000);
        }
      }
    }

    void start();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!qr) return <p role={error ? "alert" : undefined} className="text-sm text-neutral-600">{error || "Loading QR…"}</p>;

  return (
    <div className="space-y-3 text-center">
      <div style={{ background: "#fff", padding: 16, display: "inline-block", borderRadius: 12 }}>
        <QRCodeSVG
          value={`${window.location.origin}/qr/approve?id=${encodeURIComponent(qr.id)}`}
          size={220}
          bgColor="#ffffff"
          fgColor="#000000"
          level="M"
          marginSize={4}
        />
      </div>
      <p className="text-sm text-neutral-600">Scan with your phone while signed in to approve this sign-in.</p>
      {error && <p role="status" className="text-sm text-amber-700">{error}</p>}
    </div>
  );
}
