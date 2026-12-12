import { IconFile } from "@/components/Icons";

/** The theme colour (app/globals.css, --ft-*) that stands for this kind of file. */
function fileColor(name: string) {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (ext === "pdf") return "var(--ft-pdf)";
  if (["ppt", "pptx", "key", "odp"].includes(ext)) return "var(--ft-slides)";
  if (["doc", "docx", "odt", "rtf", "txt"].includes(ext)) return "var(--ft-doc)";
  return "var(--ft-other)";
}

/** The extension as the tile's caption, so the kind of file reads without colour. */
function extOf(name: string) {
  const ext = name.includes(".") ? name.split(".").pop()!.toUpperCase() : "";
  return ext.length > 0 && ext.length <= 4 ? ext : "";
}

/** Tinted file-type tile used in file lists and the upload panel. */
export default function FileTile({ name, small = false }: { name: string; small?: boolean }) {
  const ext = extOf(name);
  return (
    <span
      className={`ft relative grid shrink-0 place-items-center rounded-md ${small ? "size-8" : "size-10"}`}
      style={{ "--c": fileColor(name) } as React.CSSProperties}
    >
      <IconFile className={small ? "size-4" : "size-5"} />
      {ext && !small && (
        <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-[3px] bg-page px-0.5 text-[0.5625rem] font-semibold leading-3 tracking-wide text-muted ring-1 ring-line">
          {ext}
        </span>
      )}
    </span>
  );
}
