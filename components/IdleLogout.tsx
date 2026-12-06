"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { endSession } from "@/app/session/actions";
import { useT } from "@/lib/i18n/client";

const WARN_MS = 60_000;
const PING_MS = 60_000;
const KEY = "sl_last_active"; // shared across tabs
const EVENTS = ["mousemove", "keydown", "click", "scroll", "touchstart"] as const;

function readShared() {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}
function writeShared(n: number) {
  try {
    localStorage.setItem(KEY, String(n));
  } catch {}
}

export default function IdleLogout({ minutes }: { minutes: number }) {
  const t = useT();
  // Presenting (/display) or remote-controlling (/control/...) counts as activity.
  const pathname = usePathname();
  const exempt = /^\/(display|control)(\/|$)/.test(pathname);
  const exemptRef = useRef(exempt);
  useEffect(() => {
    exemptRef.current = exempt;
  }, [exempt]);
  const limit = minutes * 60_000;
  const last = useRef(0);
  const lastPing = useRef(0);
  const warning = useRef(false);
  const ended = useRef(false);
  const [left, setLeft] = useState<number | null>(null);

  const touch = useCallback(() => {
    const now = Date.now();
    last.current = now;
    writeShared(now);
    if (now - lastPing.current > PING_MS) {
      lastPing.current = now;
      fetch("/api/session/ping", { method: "POST", keepalive: true }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    touch();
    const onActivity = () => {
      if (warning.current) return; // during warning only the button counts
      if (Date.now() - last.current < 1000) return;
      touch();
    };
    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));

    const id = setInterval(() => {
      if (ended.current) return;
      if (exemptRef.current) {
        if (Date.now() - last.current > 15_000) touch();
        if (warning.current) {
          warning.current = false;
          setLeft(null);
        }
        return;
      }
      const lastActive = Math.max(last.current, readShared());
      const remaining = limit - (Date.now() - lastActive);
      if (remaining <= 0) {
        ended.current = true;
        endSession("timeout");
        return;
      }
      if (remaining <= WARN_MS) {
        warning.current = true;
        setLeft(Math.ceil(remaining / 1000));
      } else if (warning.current) {
        warning.current = false; // another tab was active
        setLeft(null);
      }
    }, 1000);

    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      clearInterval(id);
    };
  }, [limit, touch]);

  function stay() {
    warning.current = false;
    setLeft(null);
    lastPing.current = 0; // force ping
    touch();
  }

  if (left === null) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-title"
        className="w-full max-w-sm rounded-xl bg-white p-6 text-neutral-900 shadow-xl"
      >
        <h2 id="idle-title" className="text-lg font-semibold">
          {t.idle.title}
        </h2>
        <p className="mt-2 text-sm text-neutral-600">{t.idle.body.replace("{s}", String(left))}</p>
        <div className="mt-5 flex gap-2">
          <button autoFocus onClick={stay} className="flex-1 rounded-lg bg-black px-4 py-2 text-white">
            {t.idle.stay}
          </button>
          <button
            onClick={() => {
              ended.current = true;
              endSession();
            }}
            className="rounded-lg border px-4 py-2"
          >
            {t.idle.logout}
          </button>
        </div>
      </div>
    </div>
  );
}
