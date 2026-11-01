import { Suspense } from "react";
import Explorer from "@/components/Explorer";
import { loadStarred } from "@/lib/data";

export default function Starred() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { folders, files } = await loadStarred();
  return <Explorer variant="starred" folderId={null} folders={folders} files={files} />;
}
