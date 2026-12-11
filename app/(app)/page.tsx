import { Suspense } from "react";
import PageSkeleton from "@/components/Skeleton";
import Explorer from "@/components/Explorer";
import { loadHome } from "@/lib/data";

export default function Home() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { stats, recent } = await loadHome();
  return <Explorer variant="home" folderId={null} folders={[]} files={recent} stats={stats} />;
}
