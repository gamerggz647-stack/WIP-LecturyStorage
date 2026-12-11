import { Suspense } from "react";
import PageSkeleton from "@/components/Skeleton";
import Explorer from "@/components/Explorer";
import { loadRecent } from "@/lib/data";

export default function Recent() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { files } = await loadRecent();
  return <Explorer variant="recent" folderId={null} folders={[]} files={files} />;
}
