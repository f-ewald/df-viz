import { dirname, sep } from "node:path";
import type { DirectoryEntry, ScanResult, SizeMode, SortField } from "./types.js";

export interface EntryViewOptions {
  filterQuery: string;
  showHidden: boolean;
  sortBy: SortField;
  sizeMode?: SizeMode;
}

const SORT_CYCLE: readonly SortField[] = ["size", "name", "items"] as const;

/**
 * Return the entry size in bytes for the selected size mode (`actual` disk usage or `logical` size).
 */
export function getEntrySize(entry: DirectoryEntry, sizeMode: SizeMode): number {
  return sizeMode === "logical" ? (entry.logicalSize ?? entry.size) : entry.size;
}

/**
 * Return the scan total in bytes for the selected size mode.
 */
export function getScanTotalSize(result: ScanResult | null, sizeMode: SizeMode): number {
  if (!result) {
    return 0;
  }
  return sizeMode === "logical" ? (result.totalLogicalSize ?? result.totalSize) : result.totalSize;
}

/**
 * Return the next sort field in the `size -> name -> items` cycle.
 */
export function nextSortField(current: SortField): SortField {
  const idx = SORT_CYCLE.indexOf(current);
  return SORT_CYCLE[(idx + 1) % SORT_CYCLE.length];
}

/**
 * Filter entries by hidden-file toggle and search query, then sort by the selected field.
 */
export function filterAndSortEntries(
  entries: DirectoryEntry[],
  options: EntryViewOptions,
): DirectoryEntry[] {
  const query = options.filterQuery.trim().toLowerCase();
  const sizeMode: SizeMode = options.sizeMode ?? "actual";

  const filtered = entries.filter((entry) => {
    if (!options.showHidden && entry.name.startsWith(".")) {
      return false;
    }
    if (query.length > 0 && !entry.name.toLowerCase().includes(query)) {
      return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (options.sortBy === "name") {
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    }
    const aSize = getEntrySize(a, sizeMode);
    const bSize = getEntrySize(b, sizeMode);
    if (options.sortBy === "items") {
      if (b.itemCount !== a.itemCount) {
        return b.itemCount - a.itemCount;
      }
      if (bSize !== aSize) {
        return bSize - aSize;
      }
      return a.name.localeCompare(b.name);
    }
    if (bSize !== aSize) {
      return bSize - aSize;
    }
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });

  return sorted;
}

/**
 * Remove a trashed entry from the session scan cache and subtract its size/count from
 * every cached ancestor directory so navigating upward stays immediately accurate.
 */
export function removeEntryFromCache(
  cache: Map<string, ScanResult>,
  parentDir: string,
  removed: DirectoryEntry,
): void {
  const prefix = removed.path.endsWith(sep) ? removed.path : `${removed.path}${sep}`;
  for (const key of Array.from(cache.keys())) {
    if (key === removed.path || key.startsWith(prefix)) {
      cache.delete(key);
    }
  }

  const removedLogicalSize = removed.logicalSize ?? removed.size;
  const removedItemDelta = removed.isDirectory ? removed.itemCount + 1 : removed.itemCount;
  const parentCached = cache.get(parentDir);
  if (parentCached) {
    const nextEntries = parentCached.entries.filter((entry) => entry.path !== removed.path);
    const parentTotalLogical = parentCached.totalLogicalSize ?? parentCached.totalSize;
    cache.set(parentDir, {
      ...parentCached,
      entries: nextEntries,
      totalSize: Math.max(0, parentCached.totalSize - removed.size),
      totalLogicalSize: Math.max(0, parentTotalLogical - removedLogicalSize),
      totalItems: Math.max(0, parentCached.totalItems - removedItemDelta),
    });
  }

  let childDir = parentDir;
  let ancestorDir = dirname(childDir);
  while (ancestorDir !== childDir) {
    const ancestorCached = cache.get(ancestorDir);
    if (ancestorCached) {
      const nextEntries = ancestorCached.entries.map((entry) => {
        if (entry.path !== childDir) {
          return entry;
        }
        const entryLogical = entry.logicalSize ?? entry.size;
        return {
          ...entry,
          size: Math.max(0, entry.size - removed.size),
          logicalSize: Math.max(0, entryLogical - removedLogicalSize),
          itemCount: Math.max(0, entry.itemCount - removedItemDelta),
        };
      });
      nextEntries.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
      const ancestorTotalLogical = ancestorCached.totalLogicalSize ?? ancestorCached.totalSize;
      cache.set(ancestorDir, {
        ...ancestorCached,
        entries: nextEntries,
        totalSize: Math.max(0, ancestorCached.totalSize - removed.size),
        totalLogicalSize: Math.max(0, ancestorTotalLogical - removedLogicalSize),
        totalItems: Math.max(0, ancestorCached.totalItems - removedItemDelta),
      });
    }
    childDir = ancestorDir;
    ancestorDir = dirname(childDir);
  }
}
