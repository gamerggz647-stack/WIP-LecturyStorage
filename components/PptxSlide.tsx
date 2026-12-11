"use client";

import type { PptxImage, PptxShape, PptxSlide as Slide } from "@/lib/pptx";

const EMU_PER_PT = 12700;
const TEXT_INSET = 91440; // PowerPoint's default text inset (EMU)

/** Default text color: contrast against the slide background. */
export function textColor(background: string | undefined): string {
  if (!background) return "#000";
  const r = parseInt(background.slice(1, 3), 16);
  const g = parseInt(background.slice(3, 5), 16);
  const b = parseInt(background.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55 ? "#fff" : "#000";
}

/**
 * One parsed slide, drawn with `scale` pixels per EMU inside a box of the
 * slide's size (`deck.width * scale` by `deck.height * scale`). The Big Screen
 * (components/PptxDisplay) and the slide strip of the phone remote
 * (components/ControlPanel) draw the same thing at their own scale.
 */
export default function PptxSlide({ slide, scale: s }: { slide: Slide; scale: number }) {
  const fg = textColor(slide.background);
  const shapeBox = (o: PptxImage | PptxShape) => ({
    position: "absolute" as const,
    left: o.x * s,
    top: o.y * s,
    width: o.w * s,
    height: o.h * s,
  });
  return (
    <>
      {slide.images.map((img, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`i${i}`} src={img.url} alt="" draggable={false} style={shapeBox(img)} />
      ))}

      {slide.shapes.map((sh, i) => (
        <div
          key={`s${i}`}
          style={{
            ...shapeBox(sh),
            background: sh.fill,
            borderRadius: sh.oval ? "50%" : sh.round ? 0.15 * Math.min(sh.w, sh.h) * s : undefined,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            justifyContent: sh.center ? "center" : "flex-start",
            padding: `${(TEXT_INSET / 2) * s}px ${TEXT_INSET * s}px`,
            color: fg,
            fontFamily: "Calibri, Arial, sans-serif",
          }}
        >
          {sh.paras.map((p, pi) => (
            <p
              key={pi}
              style={{
                margin: 0,
                textAlign: p.align ?? "left",
                fontSize: 18 * EMU_PER_PT * s,
                lineHeight: 1.2,
              }}
            >
              {p.runs.map((r, ri) => (
                <span
                  key={ri}
                  style={{
                    fontSize: (r.size ?? 18) * EMU_PER_PT * s,
                    fontWeight: r.bold ? 700 : undefined,
                    fontStyle: r.italic ? "italic" : undefined,
                    color: r.color,
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {r.text}
                </span>
              ))}
            </p>
          ))}
        </div>
      ))}
    </>
  );
}
