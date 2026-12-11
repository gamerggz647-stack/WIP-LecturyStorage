"use server";

import { isUuid } from "@/lib/ids";
import { loadMoreFiles, type ListView } from "@/lib/data";
import { MAX_PAGE_LIMIT } from "@/lib/paging";

/**
 * The rows after the ones a list already shows ("Show more" in the library).
 *
 * They are appended to the page as they are, without navigating to a longer
 * address: the rows on screen keep their place and their previews. Read-only,
 * through the same signed-in client as the pages, so the access rules are the
 * same.
 */
export async function showMore(
  view: ListView,
  folderId: string | null,
  offset: number,
): Promise<{ files: Awaited<ReturnType<typeof loadMoreFiles>>["files"]; hasMore: boolean }> {
  // Anything malformed answers with an empty page instead of reaching the database.
  // A list ends at MAX_PAGE_LIMIT rows, like the paging of the pages (lib/paging.ts).
  if ((view !== "files" && view !== "starred") || !Number.isInteger(offset) || offset < 0 || offset >= MAX_PAGE_LIMIT) {
    return { files: [], hasMore: false };
  }
  if (view === "files" && folderId !== null && !isUuid(folderId)) return { files: [], hasMore: false };
  return loadMoreFiles(view, folderId, offset);
}
