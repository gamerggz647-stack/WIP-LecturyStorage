import { Suspense } from "react";
import { notFound } from "next/navigation";
import Explorer from "@/components/Explorer";
import { loadView } from "@/lib/data";
import { moreHref, pageLimit } from "@/lib/paging";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function Files({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: SearchParams }) {
  const limit = pageLimit((await searchParams).n);
  const view = await loadView(null, limit);
  if (!view) notFound();
  return <Explorer folderId={null} {...view} moreHref={moreHref("/files", limit)} />;
}
