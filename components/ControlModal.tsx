"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import { IconMonitor } from "@/components/Icons";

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
        body: JSON.stringify({ fileId: file.id, deviceId: device.id }),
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

        {devices === null ? (
          <p role="status" className="text-sm text-muted">
            {t.common.loading}
          </p>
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
