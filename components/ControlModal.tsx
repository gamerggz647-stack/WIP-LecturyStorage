"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import { IconMonitor } from "@/components/Icons";
import { RowSkeleton } from "@/components/Skeleton";

type DeviceRow = { id: string; name: string; role: string; online: boolean; presenting: boolean };

export default function ControlModal({
  file,
  onClose,
}: {
  file: { id: string; name: string };
  onClose: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  /** The slide the last presentation of this file stopped at; null = none to offer. */
  const [last, setLast] = useState<number | null>(null);
  /** Start at that slide (the default) or at the first one. */
  const [resume, setResume] = useState(true);

  // Where the last presentation stopped: asked once, for the "continue from" choice.
  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        const res = await fetch(`/api/control/last?file=${file.id}`, { cache: "no-store" });
        const d: unknown = await res.json().catch(() => null);
        const page = d && typeof d === "object" ? (d as { page?: unknown }).page : null;
        if (!stopped && res.ok && typeof page === "number") setLast(page);
      } catch {
        /* not known: the presentation then starts at the first slide */
      }
    })();
    return () => {
      stopped = true;
    };
  }, [file.id]);

  // Screens come and go: refresh the list while the picker is open.
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const res = await fetch("/api/devices");
        const d = await res.json().catch(() => ({}));
        if (!stopped && res.ok) {
          const all: DeviceRow[] = d.devices ?? [];
          setDevices(all.filter((x) => x.role === "screen"));
        }
      } catch {
        /* keep the last list; the next interval retries */
      }
    };
    void load();
    const id = setInterval(load, 5000);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function present(device: DeviceRow) {
    if (busy) return;
    setBusy(device.id);
    setError("");
    try {
      const res = await fetch("/api/control/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: file.id, deviceId: device.id, resume: last !== null && resume }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.id) router.push(`/control/${d.id}`);
      else if (res.status === 415) setError(t.control.unsupported);
      // A "detail" from the server names the real cause (e.g. a missing
      // control_sessions column) — the fastest way to debug from a phone.
      else setError(d.detail ? `${t.control.failed} ${d.detail}` : t.control.failed);
    } catch {
      setError(t.control.failed);
    } finally {
      setBusy(null);
    }
  }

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
            {t.devices.title}
          </h2>
          <p className="truncate text-sm text-muted">{file.name}</p>
        </div>

        {last !== null && (
          <label className="flex items-start gap-3 rounded-xl bg-surface p-3 text-sm">
            <input
              type="checkbox"
              checked={resume}
              onChange={(e) => setResume(e.target.checked)}
              className="mt-0.5 size-4 accent-primary"
            />
            <span>
              <span className="block font-medium">{t.devices.lastSlide.replace("{n}", String(last))}</span>
              <span className="block text-muted">{t.devices.resumeHint}</span>
            </span>
          </label>
        )}

        {devices === null ? (
          <ul aria-hidden="true" className="space-y-2">
            <RowSkeleton />
            <RowSkeleton />
            <RowSkeleton />
          </ul>
        ) : devices.length === 0 ? (
          <div className="rounded-xl bg-surface p-4 text-sm text-muted">
            <p>{t.devices.none}</p>
            <p className="mt-1">
              {t.devices.noneHint.replace(
                "{site}",
                typeof window !== "undefined" ? window.location.origin : "",
              )}
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {devices.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => present(d)}
                  disabled={!d.online || busy !== null}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                    d.online ? "hover:border-accent hover:bg-surface" : "cursor-not-allowed opacity-55"
                  }`}
                >
                  <IconMonitor className="size-5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{d.name}</span>
                    <span
                      className={`block text-xs ${
                        d.presenting ? "text-warning" : d.online ? "text-success" : "text-muted"
                      }`}
                    >
                      {d.presenting ? t.devices.presenting : d.online ? t.devices.online : t.devices.offline}
                    </span>
                  </span>
                  {busy === d.id && <span className="text-xs text-muted">{t.common.loading}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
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
