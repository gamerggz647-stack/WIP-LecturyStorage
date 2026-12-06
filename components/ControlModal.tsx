"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useT } from "@/lib/i18n/client";

type Created = { id: string; code: string };

export default function ControlModal({
  file,
  onClose,
}: {
  file: { id: string; name: string };
  onClose: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const [session, setSession] = useState<Created | null>(null);
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // React strict mode runs effects twice in dev
    started.current = true;
    fetch("/api/control/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId: file.id }),
    })
      .then(async (res) => {
        const d = await res.json().catch(() => ({}));
        if (res.ok) setSession(d);
        else setError(t.control.failed);
      })
      .catch(() => setError(t.control.failed));
  }, [file.id, t]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="control-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-5 rounded-2xl border bg-page p-6 shadow-xl"
      >
        <div>
          <h2 id="control-title" className="text-lg font-semibold">
            {t.control.title}
          </h2>
          <p className="truncate text-sm text-muted">{file.name}</p>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : !session ? (
          <p role="status" className="text-sm text-muted">
            {t.control.creating}
          </p>
        ) : (
          <>
            <div className="rounded-xl bg-surface p-4 text-center">
              <p className="text-xs text-muted">{t.control.code}</p>
              <p className="text-3xl font-semibold tracking-[0.3em]">{session.code}</p>
              <p className="mt-2 text-xs text-muted">{t.control.bigScreen.replace("{url}", `${origin}/display`)}</p>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => window.open(`/display?code=${session.code}`, "_blank")}
              >
                {t.control.showHere}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => router.push(`/control/${session.id}`)}>
                {t.control.controlHere}
              </button>
            </div>

            <div className="flex items-center gap-4">
              <div className="shrink-0 rounded-lg bg-white p-2">
                <QRCodeSVG value={`${origin}/control/${session.id}`} size={112} />
              </div>
              <p className="text-sm text-muted">{t.control.scanRemote}</p>
            </div>
          </>
        )}

        <div className="flex justify-end">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t.control.close}
          </button>
        </div>
      </div>
    </div>
  );
}
