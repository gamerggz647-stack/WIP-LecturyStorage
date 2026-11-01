import { Suspense } from "react";
import { notFound } from "next/navigation";
import Explorer from "@/components/Explorer";
import { loadView } from "@/lib/data";

export default function Files() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const view = await loadView(null);
  if (!view) notFound();
  return <Explorer folderId={null} {...view} />;
}
