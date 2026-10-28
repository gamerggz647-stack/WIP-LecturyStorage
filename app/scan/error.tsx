"use client";

export default function ScanError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Scanner unavailable</h1>
      <p role="alert">The scan page hit an unexpected error. Try loading it again.</p>
      <button className="rounded-lg border px-4 py-2" onClick={reset}>Try again</button>
    </main>
  );
}
