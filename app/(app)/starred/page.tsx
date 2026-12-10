import { Suspense } from "react";
import Explorer from "@/components/Explorer";
import { loadStarred } from "@/lib/data";
import { moreHref, pageLimit } from "@/lib/paging";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function Starred({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: SearchParams }) {
  const limit = pageLimit((await searchParams).n);
  const { folders, files, hasMore } = await loadStarred(limit);
  return (
    <Explorer
      variant="starred"
      folderId={null}
      folders={folders}
      files={files}
      hasMore={hasMore}
      moreHref={moreHref("/starred", limit)}
    />
  );
}
