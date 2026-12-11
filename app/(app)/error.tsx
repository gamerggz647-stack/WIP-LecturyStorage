"use client";

import ErrorView from "@/components/ErrorView";

// Shown when a page of the library fails. The menu and the top bar stay in place.
export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView reset={reset} />;
}
