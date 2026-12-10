import { PAGE_SIZE } from "@/lib/limits";

/** Largest list a "Show more" chain can reach; search covers the rest. */
export const MAX_PAGE_LIMIT = 1000;

/** `?n=` -> a row limit: a multiple of PAGE_SIZE, clamped to PAGE_SIZE..MAX_PAGE_LIMIT. */
export function pageLimit(raw: string | string[] | undefined): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isFinite(n)) return PAGE_SIZE;
  const rounded = Math.floor(n / PAGE_SIZE) * PAGE_SIZE;
  return Math.min(MAX_PAGE_LIMIT, Math.max(PAGE_SIZE, rounded));
}

/** Link for the next page, or undefined once the cap is reached. */
export function moreHref(path: string, limit: number): string | undefined {
  return limit < MAX_PAGE_LIMIT ? `${path}?n=${limit + PAGE_SIZE}` : undefined;
}
