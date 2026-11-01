import { Suspense } from "react";
import Explorer from "@/components/Explorer";
import { loadRecent } from "@/lib/data";

export default function Recent() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { files } = await loadRecent();
  return <Explorer variant="recent" folderId={null} folders={[]} files={files} />;
}
