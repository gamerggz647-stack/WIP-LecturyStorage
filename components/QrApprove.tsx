"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";

export default function QrApprove() {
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
      const result = await response.json();
      setMessage(response.ok ? "Done. You can close this page." : (result.error ?? "Could not approve this sign-in."));
    } catch {
      setMessage("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Sign in on another device?</h1>
      <p className="text-sm text-neutral-600">Only approve if you are looking at this QR code on your own screen.</p>
      <button onClick={approve} disabled={!id || busy} className="rounded-lg bg-black px-4 py-2 text-white disabled:opacity-50">
        {busy ? "Approving…" : "Approve"}
      </button>
      {!id && <p role="alert" className="text-sm text-red-600">This sign-in link is missing its ID.</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
    </main>
  );
}
