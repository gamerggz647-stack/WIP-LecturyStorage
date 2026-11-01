import { Suspense } from "react";
import TrashView from "@/components/TrashView";
import { loadTrash } from "@/lib/data";

export default function Trash() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { folders, files } = await loadTrash();
  return <TrashView folders={folders} files={files} />;
}
