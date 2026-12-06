"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import PdfDisplay, { type DisplayInfo } from "@/components/PdfDisplay";
import { useT } from "@/lib/i18n/client";

export default function DisplayEntry() {
  const t = useT();
  const params = useSearchParams();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState<DisplayInfo | null>(null);
  const auto = useRef(false);

  async function join(c: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/control/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: c }),
      });
      if (res.status === 429) setError(t.control.tooMany);
      else if (res.status === 404 || res.status === 400) setError(t.control.badCode);
      else if (!res.ok) setError(t.control.failed);
      else {
        const d = await res.json();
        setInfo({ channelKey: d.channelKey, page: d.page, url: d.url, name: d.name });
        window.history.replaceState(null, "", "/display"); // keep the code out of the address bar
      }
    } catch {
      setError(t.control.failed);
    } finally {
      setBusy(false);
    }
  }

  // /display?code=123456 connects straight away
  useEffect(() => {
    const c = params.get("code");
    if (c && /^\d{6}$/.test(c) && !auto.current) {
      auto.current = true;
      setCode(c);
      void join(c);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (code.length !== 6 || busy) return;
    void document.documentElement.requestFullscreen?.().catch(() => {}); // allowed: user gesture
    void join(code);
  }

  if (info) return <PdfDisplay info={info} />;

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-xs space-y-4 text-center">
        <h1 className="text-lg font-semibold">{t.control.enterCode}</h1>
        <input
          className="input text-center text-2xl tracking-[0.4em]"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={6}
          placeholder="••••••"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || code.length !== 6} className="btn btn-primary w-full">
          {busy ? t.common.loading : t.control.connect}
        </button>
      </form>
    </main>
  );
}
