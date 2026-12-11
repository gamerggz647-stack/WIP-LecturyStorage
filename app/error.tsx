"use client";

import ErrorView from "@/components/ErrorView";

// Shown when a page fails outside the library (the remote, the Big Screen, signing in).
export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView reset={reset} fill />;
}
