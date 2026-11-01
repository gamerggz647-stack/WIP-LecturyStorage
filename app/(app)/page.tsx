import { Suspense } from "react";
import Explorer from "@/components/Explorer";
import { loadHome } from "@/lib/data";

export default function Home() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { stats, recent } = await loadHome();
  return <Explorer variant="home" folderId={null} folders={[]} files={recent} stats={stats} />;
}
