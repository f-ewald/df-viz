import { lstat, readdir, statfs } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { DirectoryEntry, DiskInfo, ScanProgress, ScanResult, SizeMode } from "./types.js";

export interface ScanOptions {
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
  progressIntervalMs?: number;
  /** Stay on the same filesystem device as the target directory (like `du -x`). */
  oneFileSystem?: boolean;
  /** Size mode reported in live scan progress telemetry (`actual` by default). */
  sizeMode?: SizeMode;
  /** Maximum number of subdirectory ScanResults to retain in `result.subtrees`. */
  maxCachedSubtrees?: number;
}

const DF_LINE_RE = /^(.*?)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%\s+(.+)$/;
const BLOCK_SIZE_BYTES = 512;
const MAX_CONCURRENT_DIRS = 24;
const YIELD_EVERY_OPS = 80;
const DEFAULT_MAX_CACHED_SUBTREES = 10_000;

/**
 * Compute actual allocated disk bytes from `lstat` metadata (`st_blocks * 512`),
 * falling back to logical `st_size` when block counts are unavailable.
 */
export function getAllocatedBytes(stats: { size: number; blocks?: number }): number {
  if (typeof stats.blocks === "number" && Number.isFinite(stats.blocks) && stats.blocks >= 0) {
    return stats.blocks * BLOCK_SIZE_BYTES;
  }
  return stats.size;
}

/**
 * Parse POSIX `df -kP` stdout into structured filesystem usage metrics.
 */
export function parseDfOutput(stdout: string): DiskInfo | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    return null;
  }

  const dataLine = lines[lines.length - 1];
  const match = DF_LINE_RE.exec(dataLine);
  if (!match) {
    return null;
  }

  const [, filesystem, blocksStr, usedStr, availStr, pctStr, mountedOn] = match;
  return {
    filesystem: filesystem.trim(),
    sizeBytes: Number(blocksStr) * 1024,
    usedBytes: Number(usedStr) * 1024,
    availBytes: Number(availStr) * 1024,
    usePercent: Number(pctStr),
    mountedOn: mountedOn.trim(),
  };
}

/**
 * Query filesystem usage (`df -h` equivalent) for the volume containing `targetPath`.
 */
export async function getDiskInfo(targetPath: string): Promise<DiskInfo | null> {
  const resolved = resolve(targetPath);

  try {
    const proc = Bun.spawn(["df", "-kP", resolved], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const stdout = await new Response(proc.stdout).text();
    const exitCode = await proc.exited;
    if (exitCode === 0) {
      const parsed = parseDfOutput(stdout);
      if (parsed) {
        return parsed;
      }
    }
  } catch {
    // Fall back to statfs below when `df` is unavailable.
  }

  try {
    const stats = await statfs(resolved);
    const sizeBytes = Number(stats.blocks) * Number(stats.bsize);
    const availBytes = Number(stats.bavail) * Number(stats.bsize);
    const freeBytes = Number(stats.bfree) * Number(stats.bsize);
    const usedBytes = Math.max(0, sizeBytes - freeBytes);
    const usePercent = sizeBytes > 0 ? Math.round((usedBytes / sizeBytes) * 100) : 0;

    return {
      filesystem: "local",
      sizeBytes,
      usedBytes,
      availBytes,
      usePercent,
      mountedOn: "/",
    };
  } catch {
    return null;
  }
}

function createAbortError(): Error {
  const err = new Error("Directory scan aborted");
  err.name = "AbortError";
  return err;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolveYield) => setTimeout(resolveYield, 0));
}

interface SharedScanState {
  progress: ScanProgress;
  seenHardLinks: Set<string>;
  opsSinceYield: number;
  lastReportAt: number;
  progressIntervalMs: number;
  rootDev: number | null;
  sizeMode: SizeMode;
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
}

interface MutableDirNode {
  path: string;
  name: string;
  childDirPaths: string[];
  directFiles: DirectoryEntry[];
  directErrors: number;
  totalSize: number;
  totalLogicalSize: number;
  totalItems: number;
  totalErrors: number;
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function maybeEmitProgress(state: SharedScanState, force = false): void {
  if (!state.onProgress) {
    return;
  }
  const now = Date.now();
  if (!force && now - state.lastReportAt < state.progressIntervalMs) {
    return;
  }
  state.lastReportAt = now;
  state.onProgress({ ...state.progress });
}

async function maybeYield(state: SharedScanState): Promise<void> {
  state.opsSinceYield++;
  if (state.opsSinceYield >= YIELD_EVERY_OPS) {
    state.opsSinceYield = 0;
    await yieldToEventLoop();
  }
}

function sortBySizeDesc(entries: DirectoryEntry[]): void {
  entries.sort((a, b) => {
    if (b.size !== a.size) {
      return b.size - a.size;
    }
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

/**
 * Recursively calculate disk usage for `targetPath` and every nested subdirectory.
 * Populates `result.subtrees` so drilling into any scanned child folder is instant.
 */
export async function scanDirectory(
  targetPath: string,
  options: ScanOptions = {},
): Promise<ScanResult> {
  const startedAt = Date.now();
  const resolvedPath = resolve(targetPath);

  let rootDev: number | null = null;
  if (options.oneFileSystem) {
    const rootStat = await lstat(resolvedPath);
    rootDev = rootStat.dev;
  }

  const state: SharedScanState = {
    progress: {
      currentPath: resolvedPath,
      scannedEntries: 0,
      scannedDirs: 0,
      totalBytes: 0,
      errors: 0,
    },
    seenHardLinks: new Set<string>(),
    opsSinceYield: 0,
    lastReportAt: 0,
    progressIntervalMs: options.progressIntervalMs ?? 45,
    rootDev,
    sizeMode: options.sizeMode ?? "actual",
    signal: options.signal,
    onProgress: options.onProgress,
  };

  checkAbort(state.signal);
  maybeEmitProgress(state, true);

  const nodes = new Map<string, MutableDirNode>();
  const visitOrder: string[] = [];

  const getOrCreateNode = (dirPath: string): MutableDirNode => {
    let node = nodes.get(dirPath);
    if (!node) {
      node = {
        path: dirPath,
        name: basename(dirPath) || dirPath,
        childDirPaths: [],
        directFiles: [],
        directErrors: 0,
        totalSize: 0,
        totalLogicalSize: 0,
        totalItems: 0,
        totalErrors: 0,
      };
      nodes.set(dirPath, node);
    }
    return node;
  };

  const rootDirents = await readdir(resolvedPath, { withFileTypes: true });
  getOrCreateNode(resolvedPath);

  const queue: { dirPath: string; preloaded?: typeof rootDirents }[] = [
    { dirPath: resolvedPath, preloaded: rootDirents },
  ];
  let active = 0;

  const processDir = async (dirPath: string, preloaded?: typeof rootDirents): Promise<void> => {
    checkAbort(state.signal);
    const node = getOrCreateNode(dirPath);
    visitOrder.push(dirPath);
    state.progress.currentPath = dirPath;
    state.progress.scannedDirs++;
    maybeEmitProgress(state);

    let dirents = preloaded;
    if (!dirents) {
      try {
        dirents = await readdir(dirPath, { withFileTypes: true });
      } catch {
        node.directErrors++;
        state.progress.errors++;
        return;
      }
    }

    for (const dirent of dirents) {
      checkAbort(state.signal);
      await maybeYield(state);

      const fullPath = join(dirPath, dirent.name);
      if (dirent.isDirectory()) {
        if (state.rootDev !== null) {
          try {
            const dirStats = await lstat(fullPath);
            if (dirStats.dev !== state.rootDev) {
              continue;
            }
          } catch {
            node.directErrors++;
            state.progress.errors++;
            continue;
          }
        }
        node.childDirPaths.push(fullPath);
        getOrCreateNode(fullPath);
        queue.push({ dirPath: fullPath });
        state.progress.scannedEntries++;
        continue;
      }

      try {
        const stats = await lstat(fullPath);
        state.progress.scannedEntries++;

        let actualSize = getAllocatedBytes(stats);
        let logicalSize = stats.size;
        if (stats.nlink > 1) {
          const inodeKey = `${stats.dev}:${stats.ino}`;
          if (state.seenHardLinks.has(inodeKey)) {
            actualSize = 0;
            logicalSize = 0;
          } else {
            state.seenHardLinks.add(inodeKey);
          }
        }

        state.progress.totalBytes += state.sizeMode === "logical" ? logicalSize : actualSize;
        node.directFiles.push({
          name: dirent.name,
          path: fullPath,
          size: actualSize,
          logicalSize,
          isDirectory: false,
          itemCount: 1,
          errorCount: 0,
        });
      } catch {
        node.directErrors++;
        state.progress.errors++;
        node.directFiles.push({
          name: dirent.name,
          path: fullPath,
          size: 0,
          logicalSize: 0,
          isDirectory: false,
          itemCount: 0,
          errorCount: 1,
        });
      }
    }

    maybeEmitProgress(state);
  };

  await new Promise<void>((resolveAll, rejectAll) => {
    let settled = false;

    const fail = (err: unknown): void => {
      if (settled) {
        return;
      }
      settled = true;
      rejectAll(err);
    };

    const schedule = (): void => {
      if (settled) {
        return;
      }
      if (state.signal?.aborted) {
        fail(createAbortError());
        return;
      }
      while (active < MAX_CONCURRENT_DIRS && queue.length > 0) {
        const next = queue.shift()!;
        active++;
        processDir(next.dirPath, next.preloaded)
          .then(() => {
            active--;
            schedule();
          })
          .catch(fail);
      }
      if (active === 0 && queue.length === 0) {
        settled = true;
        resolveAll();
      }
    };

    schedule();
  });

  const durationMs = Date.now() - startedAt;
  const maxCached = options.maxCachedSubtrees ?? DEFAULT_MAX_CACHED_SUBTREES;
  const subtrees = new Map<string, ScanResult>();

  // Aggregate bottom-up (reverse BFS order guarantees every child finishes before its parent).
  for (let i = visitOrder.length - 1; i >= 0; i--) {
    const dirPath = visitOrder[i];
    const node = nodes.get(dirPath)!;
    const entries: DirectoryEntry[] = [...node.directFiles];

    for (const childPath of node.childDirPaths) {
      const child = nodes.get(childPath)!;
      entries.push({
        name: child.name,
        path: child.path,
        size: child.totalSize,
        logicalSize: child.totalLogicalSize,
        isDirectory: true,
        itemCount: child.totalItems,
        errorCount: child.totalErrors,
      });
    }

    sortBySizeDesc(entries);

    let totalSize = 0;
    let totalLogicalSize = 0;
    let totalItems = 0;
    let totalErrors = node.directErrors;
    for (const entry of entries) {
      totalSize += entry.size;
      totalLogicalSize += entry.logicalSize ?? entry.size;
      totalItems += entry.isDirectory ? entry.itemCount + 1 : entry.itemCount;
      totalErrors += entry.errorCount;
    }

    node.totalSize = totalSize;
    node.totalLogicalSize = totalLogicalSize;
    node.totalItems = totalItems;
    node.totalErrors = totalErrors;

    if (i < maxCached) {
      subtrees.set(dirPath, {
        path: dirPath,
        entries,
        totalSize,
        totalLogicalSize,
        totalItems,
        errorCount: totalErrors,
        durationMs,
      });
    }
  }

  maybeEmitProgress(state, true);

  const rootResult = subtrees.get(resolvedPath)!;
  return {
    ...rootResult,
    subtrees,
  };
}
