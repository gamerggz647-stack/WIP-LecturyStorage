import { IconFile } from "@/components/Icons";

function fileColor(name: string) {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (ext === "pdf") return "#e5484d";
  if (["ppt", "pptx", "key", "odp"].includes(ext)) return "#f08a24";
  if (["doc", "docx", "odt", "rtf", "txt"].includes(ext)) return "#2f6bf0";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "#16a37a";
  return "var(--muted)";
}

/** Colored file-type tile used in file lists and the upload panel. */
export default function FileTile({ name, small = false }: { name: string; small?: boolean }) {
  const color = fileColor(name);
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-lg ${small ? "size-8" : "size-10"}`}
      style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
    >
      <IconFile className={small ? "size-4" : "size-5"} />
    </span>
  );
}
