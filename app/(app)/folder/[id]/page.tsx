import { Suspense } from "react";
import { notFound } from "next/navigation";
import Explorer from "@/components/Explorer";
import { loadView } from "@/lib/data";
import { moreHref, pageLimit } from "@/lib/paging";

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function FolderPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const limit = pageLimit(sp.n);
  const view = await loadView(id, limit);
  if (!view) notFound();
  return <Explorer folderId={id} {...view} moreHref={moreHref(`/folder/${encodeURIComponent(id)}`, limit)} />;
}
