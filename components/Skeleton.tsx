"use client";

import { useT } from "@/lib/i18n/client";

/**
 * Placeholder pages in the shape of what is loading: grey blocks that pulse.
 * Shown while a page opens (the Suspense fallbacks of the pages), while a search
 * runs, while "Show more" reads the next rows and while the Present dialog looks
 * for screens.
 *
 * The blocks are hidden from screen readers; the container says "Loading…" instead.
 */

/** One row of a file list: its tile, its name, its details. */
export function RowSkeleton() {
  return (
    <li aria-hidden="true" className="flex animate-pulse items-center gap-3 px-4 py-3">
      <span className="size-10 shrink-0 rounded-lg bg-surface-2" />
      <span className="min-w-0 flex-1 space-y-2">
        <span className="block h-3.5 w-2/5 rounded bg-surface-2" />
        <span className="block h-3 w-1/4 rounded bg-surface-2" />
      </span>
    </li>
  );
}

/** A file list while it loads: `rows` grey rows in the border the real list has. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  const t = useT();
  return (
    <div role="status" aria-busy="true" aria-label={t.common.loading}>
      <span className="sr-only">{t.common.loading}</span>
      <ul aria-hidden="true" className="divide-y overflow-hidden rounded-xl border">
        {Array.from({ length: rows }, (_, i) => (
          <RowSkeleton key={i} />
        ))}
      </ul>
    </div>
  );
}

/** A page of the library while it opens: a title and a list. */
export default function PageSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-busy="true" aria-label={t.common.loading} className="space-y-8">
      <span className="sr-only">{t.common.loading}</span>
      <div aria-hidden="true" className="animate-pulse space-y-3">
        <div className="h-5 w-40 rounded bg-surface-2" />
        <div className="h-8 w-64 max-w-full rounded bg-surface-2" />
        <div className="h-11 w-full max-w-md rounded-lg bg-surface-2" />
      </div>
      <div aria-hidden="true" className="h-5 w-24 animate-pulse rounded bg-surface-2" />
      <ul aria-hidden="true" className="divide-y overflow-hidden rounded-xl border">
        {Array.from({ length: 6 }, (_, i) => (
          <RowSkeleton key={i} />
        ))}
      </ul>
    </div>
  );
}

/** The remote on the phone while its presentation is looked up: name, slide counter, drawing area, buttons. */
export function RemoteSkeleton() {
  const t = useT();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t.common.loading}
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 p-4"
    >
      <span className="sr-only">{t.common.loading}</span>
      <div aria-hidden="true" className="flex animate-pulse items-center justify-between gap-3">
        <span className="h-4 w-2/5 rounded bg-surface-2" />
        <span className="h-6 w-24 rounded-full bg-surface-2" />
      </div>
      <div aria-hidden="true" className="animate-pulse rounded-xl border border-line bg-surface-2 py-4">
        <span className="mx-auto block h-10 w-16 rounded bg-page" />
      </div>
      <div aria-hidden="true" className="mx-auto aspect-video w-full max-w-xs animate-pulse rounded-xl border border-line bg-surface-2" />
      <div aria-hidden="true" className="grid animate-pulse grid-cols-2 gap-3">
        <span className="h-20 rounded-[0.625rem] border border-line bg-page" />
        <span className="h-20 rounded-[0.625rem] bg-primary/20" />
      </div>
    </div>
  );
}

/** A page with one question and large answers while it opens: how long to stay signed in, approving a phone. */
export function ChoiceSkeleton() {
  const t = useT();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t.common.loading}
      className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center space-y-4 p-6"
    >
      <span className="sr-only">{t.common.loading}</span>
      <div aria-hidden="true" className="animate-pulse space-y-2">
        <span className="block h-7 w-3/5 rounded bg-surface-2" />
        <span className="block h-3.5 w-full rounded bg-surface-2" />
        <span className="block h-3.5 w-4/5 rounded bg-surface-2" />
      </div>
      <div aria-hidden="true" className="animate-pulse space-y-2 rounded-xl border p-4">
        <span className="block h-4 w-2/5 rounded bg-surface-2" />
        <span className="block h-3.5 w-3/4 rounded bg-surface-2" />
      </div>
      <div aria-hidden="true" className="animate-pulse space-y-2 rounded-xl border p-4">
        <span className="block h-4 w-1/2 rounded bg-surface-2" />
        <span className="block h-3.5 w-2/3 rounded bg-surface-2" />
      </div>
    </div>
  );
}

/** The sign-in page while it opens. */
export function LoginSkeleton() {
  const t = useT();
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <div aria-hidden="true" className="hidden items-center justify-center bg-surface p-10 lg:flex">
        <div className="h-64 w-full max-w-[560px] animate-pulse rounded-2xl bg-surface-2" />
      </div>
      <section className="flex items-center justify-center p-6">
        <div role="status" aria-busy="true" aria-label={t.common.loading} className="w-full max-w-sm">
          <span className="sr-only">{t.common.loading}</span>
          <div aria-hidden="true" className="animate-pulse space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="size-7 rounded bg-surface-2" />
              <span className="h-7 w-40 rounded bg-surface-2" />
            </div>
            <div className="space-y-2 pt-4">
              <span className="block h-4 w-16 rounded bg-surface-2" />
              <span className="block h-10 w-full rounded-lg bg-surface-2" />
            </div>
            <div className="space-y-2">
              <span className="block h-4 w-20 rounded bg-surface-2" />
              <span className="block h-10 w-full rounded-lg bg-surface-2" />
            </div>
            <span className="block h-11 w-full rounded-[0.625rem] bg-surface-2" />
          </div>
        </div>
      </section>
    </main>
  );
}

/** The Big Screen while it looks up this display. */
export function ScreenSkeleton() {
  const t = useT();
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div role="status" aria-busy="true" aria-label={t.common.loading} className="w-full max-w-md space-y-5 text-center">
        <span className="sr-only">{t.common.loading}</span>
        <div aria-hidden="true" className="animate-pulse space-y-3">
          <span className="mx-auto block size-10 rounded-xl bg-surface-2" />
          <span className="mx-auto block h-7 w-2/3 rounded bg-surface-2" />
          <span className="mx-auto block h-4 w-3/5 rounded bg-surface-2" />
        </div>
        <span aria-hidden="true" className="block h-11 w-full animate-pulse rounded-[0.625rem] bg-surface-2" />
      </div>
    </main>
  );
}
