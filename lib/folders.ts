/**
 * Keeps only folders whose entire ancestor chain is live.
 * A folder inside a trashed folder is itself not trashed (only the parent got
 * `deleted_at`), so without this its files kept showing up in Home, Recent,
 * Starred, search and via direct /folder/<id> links.
 * `rows` must already exclude trashed folders.
 */
export function reachableFolders<T extends { id: string; parent_id: string | null }>(rows: T[]): T[] {
  const byId = new Map(rows.map((f) => [f.id, f]));
  const visible = (start: T): boolean => {
    const seen = new Set<string>();
    let cur: T | undefined = start;
    while (cur) {
      if (seen.has(cur.id)) return false; // cycle: never reachable
      seen.add(cur.id);
      if (!cur.parent_id) return true;
      cur = byId.get(cur.parent_id); // missing => parent is trashed
    }
    return false;
  };
  return rows.filter(visible);
}
