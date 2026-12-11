"use client";

/**
 * The first page of a PDF as the picture of its row in the file list.
 *
 * The page is drawn in this browser by pdf.js, from the file itself: nothing
 * is generated or guessed in its place. A row asks for its picture only once
 * it comes near the viewport, so a long list does not open every file at once.
 * Until the page is drawn — and whenever it cannot be (no PDF, no connection,
 * a damaged file) — the row keeps the usual file-type tile.
 */

import { useEffect, useRef, useState } from "react";
import type { PdfDoc } from "@/components/PdfDisplay";
import FileTile from "@/components/FileTile";

/** Height of the picture in CSS pixels; it is drawn sharper on dense screens. */
const HEIGHT = 48;
/** Pictures drawn at the same time: each one reads a file and needs the pdf.js worker. */
const AT_ONCE = 2;
/** Pictures kept for the rest of the visit, so a list scrolled through twice draws them once. */
const REMEMBER = 200;

type Job = () => Promise<string | null>;

let drawing = 0;
/** Starts of pictures waiting for their turn. */
const waiting: (() => void)[] = [];

/** Runs `job` once fewer than AT_ONCE pictures are being drawn. */
function inTurn(job: Job): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const start = () => {
      drawing += 1;
      job()
        .then(resolve, reject)
        .finally(() => {
          drawing -= 1;
          waiting.shift()?.();
        });
    };
    if (drawing < AT_ONCE) start();
    else waiting.push(start);
  });
}

const pictures = new Map<string, Promise<string | null>>();

/** The first page of the file as a picture; null when there is none to show. */
function pictureOf(fileId: string): Promise<string | null> {
  let pending = pictures.get(fileId);
  if (!pending) {
    pending = inTurn(() => drawFirstPage(fileId))
      .catch(() => null)
      .then((url) => {
        // A picture that failed is not remembered: the next visit may have a better connection.
        if (!url) pictures.delete(fileId);
        return url;
      });
    pictures.set(fileId, pending);
    // Bound what the visit can collect.
    if (pictures.size > REMEMBER) pictures.delete(pictures.keys().next().value as string);
  }
  return pending;
}

async function drawFirstPage(fileId: string): Promise<string | null> {
  const res = await fetch(`/api/thumb?file=${fileId}`, { cache: "no-store" });
  if (!res.ok) return null;
  const d: unknown = await res.json().catch(() => null);
  const url = d && typeof d === "object" && typeof (d as { url?: unknown }).url === "string" ? (d as { url: string }).url : "";
  if (!url) return null;

  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = lib.getDocument({ url });
  try {
    const doc: PdfDoc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const sharpness = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: (HEIGHT * sharpness) / base.height });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // Paper is white: a PDF page brings no background of its own, and a transparent
    // one would disappear in the dark theme.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL("image/png");
  } finally {
    // The picture is taken: the document and its worker are not needed anymore.
    void task.destroy();
  }
}

/**
 * The tile of a file row: the first page of the PDF `fileId` names, or the
 * file-type tile. `fileId` null (not a PDF) shows the tile and reads nothing.
 */
export default function FileThumb({ fileId, name }: { fileId: string | null; name: string }) {
  const box = useRef<HTMLSpanElement>(null);
  /** null: no picture yet, or none could be made. */
  const [src, setSrc] = useState<string | null>(null);
  /** The row came near the viewport: time to ask for the picture. */
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!fileId || !el || near || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fileId, near]);

  useEffect(() => {
    if (!fileId || !near) return;
    let cancelled = false;
    void pictureOf(fileId).then((url) => {
      if (!cancelled) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [fileId, near]);

  // A row that will have a picture reserves the taller box from the start, so
  // the rows below do not jump when it arrives.
  return (
    <span ref={box} className={`grid shrink-0 place-items-center rounded-lg ${fileId ? "h-12" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-auto max-w-20 rounded-sm object-contain ring-1 ring-black/10" />
      ) : (
        <FileTile name={name} />
      )}
    </span>
  );
}
