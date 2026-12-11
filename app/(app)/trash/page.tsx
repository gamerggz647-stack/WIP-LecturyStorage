import { Suspense } from "react";
import { connection } from "next/server";
import PageSkeleton from "@/components/Skeleton";
import TrashView from "@/components/TrashView";
import { loadTrash } from "@/lib/data";

export default function Trash() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  // The rows are read for one request at a time (the cutoff moves with the
  // clock), so the reading starts once the request is underway. Preparing the
  // page ahead of time (a link prefetch) stops at the frame above.
  await connection();
  const { folders, files } = await loadTrash();
  return <TrashView folders={folders} files={files} />;
}
