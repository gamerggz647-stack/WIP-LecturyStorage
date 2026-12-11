"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import LangSwitcher from "@/components/LangSwitcher";

export default function QrApprove() {
  const t = useT();
  const id = useSearchParams().get("id");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function approve() {
    if (!id || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/qr/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      setMessage(response.ok ? t.qr.done : t.qr.failed);
    } catch {
      setMessage(t.qr.network);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center space-y-4 p-6">
      <div className="fixed right-4 top-4 flex items-center gap-2">
        <LangSwitcher />
      </div>
      <h1 className="text-2xl font-semibold">{t.qr.approveTitle}</h1>
      <p className="text-sm text-muted">{t.qr.approveWarning}</p>
      <button onClick={approve} disabled={!id || busy} className="btn btn-primary self-start px-4">
        {busy ? t.qr.approving : t.qr.approve}
      </button>
      {!id && (
        <p role="alert" className="text-sm text-danger">
          {t.qr.missingId}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </main>
  );
}
