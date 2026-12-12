"use client";

/**
 * Short messages at the top of the screen, for the outcome of work whose own
 * place on the page may be out of view: an upload that failed while the
 * upload panel was minimized, a rename the server refused, a PDF that could
 * not be made while the user had moved to another folder.
 *
 * The queue lives outside React (useSyncExternalStore), so `toast()` can be
 * called from anywhere — also from the upload queue, which is not a component.
 * A message is a function of the dictionary: it is shown in the language on
 * screen when it appears, and it keeps that language while it is visible.
 */

import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client";
import type { Dict } from "@/lib/i18n/dictionaries";
import { IconX } from "@/components/Icons";

/** "error": something needs the user; "info": something worked out. */
export type ToastTone = "info" | "error";
/** The text of a message, in the dictionary it is shown with. */
export type ToastText = (t: Dict) => string;
type Toast = { id: number; tone: ToastTone; text: ToastText };

/** How long a message stays unless it is closed. A failure stays longer: it may name a reason to read. */
const STAYS_MS: Record<ToastTone, number> = { info: 5000, error: 8000 };
/** At most this many on screen: when more arrive, the oldest make room. */
const AT_ONCE = 3;

const NONE: Toast[] = [];

class ToastQueue {
  private items: Toast[] = [];
  private listeners = new Set<() => void>();
  private seq = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.items;
  // Always the same (empty) list: React compares what this returns between renders.
  getServerSnapshot = (): Toast[] => NONE;

  push(tone: ToastTone, text: ToastText) {
    const id = ++this.seq;
    this.items = [...this.items.slice(-(AT_ONCE - 1)), { id, tone, text }];
    this.changed();
    setTimeout(() => this.dismiss(id), STAYS_MS[tone]);
  }

  dismiss = (id: number) => {
    if (!this.items.some((i) => i.id === id)) return;
    this.items = this.items.filter((i) => i.id !== id);
    this.changed();
  };

  private changed() {
    this.listeners.forEach((l) => l());
  }
}

const queue = new ToastQueue();

/** Shows a message for a few seconds. `text` gets the dictionary, so it can translate itself. */
export function toast(text: ToastText, tone: ToastTone = "error") {
  queue.push(tone, text);
}

/** The messages on screen. One per screen, inside the app shell. */
export function ToastHost() {
  const t = useT();
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getServerSnapshot);
  return (
    // At the top: the upload panel and the drawers own the bottom of the screen.
    <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex flex-col items-center gap-2 px-3 sm:items-end sm:pr-6">
      {items.map((i) => (
        <div
          key={i.id}
          role={i.tone === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg border bg-page py-2.5 pl-4 pr-1.5 text-sm shadow-xl ${
            i.tone === "error" ? "border-danger/40" : "border-line"
          }`}
        >
          <span className="min-w-0 flex-1 break-words py-1">{i.text(t)}</span>
          <button type="button" onClick={() => queue.dismiss(i.id)} aria-label={t.nav.close} title={t.nav.close} className="icon-btn">
            <IconX className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
