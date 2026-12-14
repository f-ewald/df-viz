import { TextAttributes, type KeyEvent } from "@opentui/core";
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react";
import { dirname, resolve } from "node:path";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { copyToClipboard, openInFileManager, trashPath } from "./actions.js";
import { AsciiLoader } from "./components/AsciiLoader.js";
import { ConfirmModal } from "./components/ConfirmModal.js";
import { DiskHeader } from "./components/DiskHeader.js";
import { ListView, type ListRowItem } from "./components/ListView.js";
import { TreemapView } from "./components/TreemapView.js";
import {
  filterAndSortEntries,
  getEntrySize,
  getScanTotalSize,
  nextSortField,
  removeEntryFromCache,
} from "./entries.js";
import { formatBytes, formatPercent, truncateEnd } from "./format.js";
import { getDiskInfo, scanDirectory, type ScanOptions } from "./fs-stats.js";
import { UI_COLORS } from "./theme.js";
import { computeTreemapLayout, findSpatialNeighbor } from "./treemap.js";
import type {
  Direction,
  DirectoryEntry,
  DiskInfo,
  ScanProgress,
  ScanResult,
  SizeMode,
  SortField,
  ViewMode,
} from "./types.js";

export interface AppProps {
  initialPath: string;
  initialView?: ViewMode;
  initialSizeMode?: SizeMode;
  oneFileSystem?: boolean;
  minLoadingMs?: number;
  scanDir?: (path: string, options?: ScanOptions) => Promise<ScanResult>;
  fetchDiskInfo?: (path: string) => Promise<DiskInfo | null>;
  onCopyPath?: (path: string) => Promise<void>;
  onOpenPath?: (path: string, isDirectory: boolean) => Promise<void>;
  onTrashPath?: (path: string) => Promise<void>;
  onQuit?: () => void;
}

const EMPTY_PROGRESS: ScanProgress = {
  currentPath: "",
  scannedEntries: 0,
  scannedDirs: 0,
  totalBytes: 0,
  errors: 0,
};

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolveSleep, rejectSleep) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolveSleep();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error("Aborted");
      err.name = "AbortError";
      rejectSleep(err);
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Interactive OpenTUI application displaying `df -h` volume stats with switchable
 * treemap and size-sorted list views and keyboard folder navigation.
 */
export function App({
  initialPath,
  initialView = "treemap",
  initialSizeMode = "actual",
  oneFileSystem = false,
  minLoadingMs = 0,
  scanDir = scanDirectory,
  fetchDiskInfo = getDiskInfo,
  onCopyPath = copyToClipboard,
  onOpenPath = openInFileManager,
  onTrashPath = trashPath,
  onQuit,
}: AppProps) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();

  const [currentPath, setCurrentPath] = useState(() => resolve(initialPath));
  const [viewMode, setViewMode] = useState<ViewMode>(initialView);
  const [sizeMode, setSizeMode] = useState<SizeMode>(initialSizeMode);
  const [sortBy, setSortBy] = useState<SortField>("size");
  const [showHidden, setShowHidden] = useState(true);
  const [filterQuery, setFilterQuery] = useState("");
  const [filterEditing, setFilterEditing] = useState(false);
  const [pendingTrash, setPendingTrash] = useState<DirectoryEntry | null>(null);
  const [trashBusy, setTrashBusy] = useState(false);
  const [diskInfo, setDiskInfo] = useState<DiskInfo | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<ScanProgress>({
    ...EMPTY_PROGRESS,
    currentPath: resolve(initialPath),
  });
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [treemapIndex, setTreemapIndex] = useState(0);
  const [listIndex, setListIndex] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const previousPathRef = useRef<string | null>(null);
  const scanCacheRef = useRef<Map<string, ScanResult>>(new Map());
  const diskCacheRef = useRef<Map<string, DiskInfo>>(new Map());
  const filterEditingRef = useRef(false);
  const pendingTrashRef = useRef<DirectoryEntry | null>(null);

  const setFilterEditingSync = useCallback((next: boolean) => {
    filterEditingRef.current = next;
    setFilterEditing(next);
  }, []);

  const setPendingTrashSync = useCallback((next: DirectoryEntry | null) => {
    pendingTrashRef.current = next;
    setPendingTrash(next);
  }, []);

  const parentPath = dirname(currentPath);
  const hasParent = parentPath !== currentPath;

  const headerHeight = 5;
  const footerHeight = 2;
  const contentHeight = Math.max(4, height - headerHeight - footerHeight);
  const contentWidth = Math.max(20, width);
  const contentSizeRef = useRef({ width: contentWidth, height: contentHeight });
  contentSizeRef.current = { width: contentWidth, height: contentHeight };
  const sizeModeRef = useRef<SizeMode>(sizeMode);
  sizeModeRef.current = sizeMode;

  const rawEntries = scanResult?.entries ?? [];
  const totalSize = getScanTotalSize(scanResult, sizeMode);

  const entries = useMemo(
    () => filterAndSortEntries(rawEntries, { filterQuery, showHidden, sortBy, sizeMode }),
    [rawEntries, filterQuery, showHidden, sortBy, sizeMode],
  );

  const treemapEntries = useMemo(
    () =>
      sortBy === "size"
        ? entries
        : filterAndSortEntries(rawEntries, { filterQuery, showHidden, sortBy: "size", sizeMode }),
    [entries, rawEntries, filterQuery, showHidden, sortBy, sizeMode],
  );

  const treemapRects = useMemo(
    () => computeTreemapLayout(treemapEntries, contentWidth, contentHeight, sizeMode),
    [treemapEntries, contentWidth, contentHeight, sizeMode],
  );

  const listRows = useMemo<ListRowItem[]>(() => {
    const rows: ListRowItem[] = [];
    if (hasParent) {
      rows.push({
        kind: "parent",
        label: "..",
        size: 0,
        itemCount: 0,
        isDirectory: true,
        path: parentPath,
      });
    }
    for (const entry of entries) {
      rows.push({
        kind: "entry",
        label: entry.name,
        size: getEntrySize(entry, sizeMode),
        itemCount: entry.itemCount,
        isDirectory: entry.isDirectory,
        path: entry.path,
        entry,
      });
    }
    return rows;
  }, [entries, hasParent, parentPath, sizeMode]);

  useEffect(() => {
    if (treemapRects.length === 0) {
      setTreemapIndex(0);
    } else if (treemapIndex >= treemapRects.length) {
      setTreemapIndex(treemapRects.length - 1);
    }
  }, [treemapRects.length, treemapIndex]);

  useEffect(() => {
    if (listRows.length === 0) {
      setListIndex(0);
    } else if (listIndex >= listRows.length) {
      setListIndex(listRows.length - 1);
    }
  }, [listRows.length, listIndex]);

  useEffect(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let disposed = false;

    const cachedDisk = diskCacheRef.current.get(currentPath);
    if (cachedDisk) {
      setDiskInfo(cachedDisk);
    } else {
      fetchDiskInfo(currentPath)
        .then((info) => {
          if (info) {
            diskCacheRef.current.set(currentPath, info);
          }
          if (!disposed && !controller.signal.aborted) {
            setDiskInfo(info);
          }
        })
        .catch(() => {
          // Disk stats are best-effort and do not block directory scanning.
        });
    }

    const cachedScan = scanCacheRef.current.get(currentPath);
    if (cachedScan) {
      const activeSizeMode = sizeModeRef.current;
      const prevPath = previousPathRef.current;
      const visibleCached = filterAndSortEntries(cachedScan.entries, {
        filterQuery: "",
        showHidden,
        sortBy,
        sizeMode: activeSizeMode,
      });
      const prevEntryIndex = prevPath
        ? visibleCached.findIndex((entry) => entry.path === prevPath)
        : -1;
      const nextListIndex =
        prevEntryIndex >= 0
          ? hasParent
            ? prevEntryIndex + 1
            : prevEntryIndex
          : hasParent && visibleCached.length > 0
            ? 1
            : 0;
      const treemapCached =
        sortBy === "size"
          ? visibleCached
          : filterAndSortEntries(cachedScan.entries, {
              filterQuery: "",
              showHidden,
              sortBy: "size",
              sizeMode: activeSizeMode,
            });
      const nextTreemapRects = computeTreemapLayout(
        treemapCached,
        contentSizeRef.current.width,
        contentSizeRef.current.height,
        activeSizeMode,
      );
      const prevTileIndex = prevPath
        ? nextTreemapRects.findIndex((rect) => rect.item.path === prevPath)
        : -1;

      setError(null);
      setStatusMessage(null);
      setScanResult(cachedScan);
      setTreemapIndex(prevTileIndex >= 0 ? prevTileIndex : 0);
      setListIndex(nextListIndex);
      setLoading(false);

      return () => {
        disposed = true;
        controller.abort();
      };
    }

    const startedAt = Date.now();
    setLoading(true);
    setError(null);
    setStatusMessage(null);
    setProgress({ ...EMPTY_PROGRESS, currentPath });

    scanDir(currentPath, {
      signal: controller.signal,
      oneFileSystem,
      sizeMode: sizeModeRef.current,
      onProgress: (nextProgress) => {
        if (!disposed && !controller.signal.aborted) {
          setProgress(nextProgress);
        }
      },
    })
      .then(async (result) => {
        const remaining = minLoadingMs - (Date.now() - startedAt);
        if (remaining > 0) {
          await sleep(remaining, controller.signal);
        }
        if (disposed || controller.signal.aborted) {
          return;
        }
        // Populate cache with the scanned folder and every nested subdirectory discovered.
        if (result.subtrees) {
          for (const [subPath, subResult] of result.subtrees) {
            scanCacheRef.current.set(subPath, subResult);
          }
        }
        const rootWithoutSubtrees: ScanResult = result.subtrees
          ? {
              path: result.path,
              entries: result.entries,
              totalSize: result.totalSize,
              totalLogicalSize: result.totalLogicalSize,
              totalItems: result.totalItems,
              errorCount: result.errorCount,
              durationMs: result.durationMs,
            }
          : result;
        scanCacheRef.current.set(currentPath, rootWithoutSubtrees);
        setScanResult(rootWithoutSubtrees);
        setTreemapIndex(0);
        setListIndex(hasParent && rootWithoutSubtrees.entries.length > 0 ? 1 : 0);
        setLoading(false);
      })
      .catch((err) => {
        if (disposed || isAbortError(err)) {
          return;
        }
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      disposed = true;
      controller.abort();
    };
  }, [currentPath, refreshNonce, scanDir, fetchDiskInfo, minLoadingMs, hasParent, oneFileSystem]);

  const navigateTo = useCallback(
    (nextPath: string) => {
      const resolved = resolve(nextPath);
      if (resolved === currentPath) {
        return;
      }
      previousPathRef.current = currentPath;
      setFilterQuery("");
      setFilterEditingSync(false);
      setPendingTrashSync(null);
      setCurrentPath(resolved);
    },
    [currentPath, setFilterEditingSync, setPendingTrashSync],
  );

  const quitApp = useCallback(() => {
    abortRef.current?.abort();
    if (onQuit) {
      onQuit();
      return;
    }
    renderer.destroy();
  }, [onQuit, renderer]);

  const switchView = useCallback(
    (nextMode: ViewMode) => {
      if (nextMode === viewMode) {
        return;
      }
      if (nextMode === "list") {
        const selectedRect = treemapRects[treemapIndex];
        if (selectedRect) {
          const rowIdx = listRows.findIndex(
            (r) => r.kind === "entry" && r.path === selectedRect.item.path,
          );
          if (rowIdx >= 0) {
            setListIndex(rowIdx);
          } else {
            const offset = hasParent ? 1 : 0;
            setListIndex(Math.min(listRows.length - 1, selectedRect.item.entryIndex + offset));
          }
        }
      } else {
        const selectedRow = listRows[listIndex];
        if (selectedRow?.kind === "entry" && selectedRow.entry) {
          const matchIdx = treemapRects.findIndex((r) => r.item.path === selectedRow.entry!.path);
          if (matchIdx >= 0) {
            setTreemapIndex(matchIdx);
          }
        }
      }
      setViewMode(nextMode);
      setStatusMessage(null);
    },
    [viewMode, treemapRects, treemapIndex, hasParent, listRows, listIndex],
  );

  const openSelected = useCallback(() => {
    if (viewMode === "treemap") {
      const rect = treemapRects[treemapIndex];
      if (!rect) {
        return;
      }
      if (rect.item.isOther) {
        const offset = hasParent ? 1 : 0;
        setListIndex(Math.min(listRows.length - 1, rect.item.entryIndex + offset));
        setViewMode("list");
        setStatusMessage("Switched to List view to inspect smaller items");
        return;
      }
      if (!rect.item.isDirectory) {
        setStatusMessage(`"${rect.item.name}" is a file — select a folder to open`);
        return;
      }
      navigateTo(rect.item.path);
      return;
    }

    const row = listRows[listIndex];
    if (!row) {
      return;
    }
    if (!row.isDirectory) {
      setStatusMessage(`"${row.label}" is a file — select a folder to open`);
      return;
    }
    navigateTo(row.path);
  }, [viewMode, treemapRects, treemapIndex, hasParent, listRows, listIndex, navigateTo]);

  const getSelectedEntry = useCallback((): DirectoryEntry | null => {
    if (viewMode === "treemap") {
      const rect = treemapRects[treemapIndex];
      if (!rect || rect.item.isOther) {
        return null;
      }
      return rawEntries.find((entry) => entry.path === rect.item.path) ?? null;
    }
    const row = listRows[listIndex];
    return row?.kind === "entry" && row.entry ? row.entry : null;
  }, [viewMode, treemapRects, treemapIndex, rawEntries, listRows, listIndex]);

  const confirmTrash = useCallback(async () => {
    const target = pendingTrashRef.current;
    if (!target || trashBusy) {
      return;
    }
    setTrashBusy(true);
    try {
      await onTrashPath(target.path);
      removeEntryFromCache(scanCacheRef.current, currentPath, target);
      const updated = scanCacheRef.current.get(currentPath);
      if (updated) {
        setScanResult(updated);
      }
      setStatusMessage(`Moved "${target.name}" to Trash`);
    } catch (err) {
      setStatusMessage(
        `Trash failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setTrashBusy(false);
      setPendingTrashSync(null);
    }
  }, [trashBusy, onTrashPath, currentPath, setPendingTrashSync]);

  useKeyboard((key: KeyEvent) => {
    if (key.ctrl && key.name === "c") {
      quitApp();
      return;
    }

    if (pendingTrashRef.current) {
      if (trashBusy) {
        return;
      }
      if (key.name === "y" || key.name === "return" || key.name === "enter") {
        void confirmTrash();
      } else if (key.name === "n" || key.name === "escape") {
        setPendingTrashSync(null);
        setStatusMessage("Trash cancelled");
      }
      return;
    }

    if (filterEditingRef.current) {
      if (key.name === "escape") {
        setFilterQuery("");
        setFilterEditingSync(false);
        return;
      }
      if (key.name === "return" || key.name === "enter") {
        setFilterEditingSync(false);
        return;
      }
      if (key.name === "backspace") {
        setFilterQuery((prev) => prev.slice(0, -1));
        return;
      }
      if (!key.ctrl && !key.meta && key.sequence.length === 1 && key.sequence >= " ") {
        setFilterQuery((prev) => prev + key.sequence);
      }
      return;
    }

    if (key.name === "q") {
      quitApp();
      return;
    }

    if (loading) {
      if (key.name === "escape") {
        abortRef.current?.abort();
        if (previousPathRef.current && previousPathRef.current !== currentPath) {
          const prev = previousPathRef.current;
          previousPathRef.current = null;
          setCurrentPath(prev);
        } else {
          setError("Scan cancelled. Press r to rescan or q to quit.");
          setLoading(false);
        }
      }
      return;
    }

    if (key.name === "escape" && filterQuery.length > 0) {
      setFilterQuery("");
      setStatusMessage("Filter cleared");
      return;
    }
    if (key.name === "/" || key.sequence === "/") {
      setFilterEditingSync(true);
      setStatusMessage(null);
      return;
    }
    if (key.name === "s") {
      setSortBy((prev) => {
        const next = nextSortField(prev);
        setStatusMessage(`Sorted by ${next}`);
        return next;
      });
      return;
    }
    if (key.name === "a") {
      setSizeMode((prev) => {
        const next: SizeMode = prev === "actual" ? "logical" : "actual";
        setStatusMessage(
          next === "actual" ? "Showing actual disk usage" : "Showing logical (apparent) size",
        );
        return next;
      });
      return;
    }
    if (key.name === "." || key.sequence === ".") {
      setShowHidden((prev) => {
        const next = !prev;
        setStatusMessage(next ? "Showing hidden files" : "Hiding dotfiles");
        return next;
      });
      return;
    }
    if (key.name === "y") {
      const target = getSelectedEntry();
      const targetPath = target ? target.path : currentPath;
      void onCopyPath(targetPath)
        .then(() => setStatusMessage(`Copied path: ${targetPath}`))
        .catch((err) =>
          setStatusMessage(`Copy failed: ${err instanceof Error ? err.message : String(err)}`),
        );
      return;
    }
    if (key.name === "o") {
      const target = getSelectedEntry();
      const targetPath = target ? target.path : currentPath;
      const isDir = target ? target.isDirectory : true;
      void onOpenPath(targetPath, isDir)
        .then(() => setStatusMessage(`Opened: ${target ? target.name : currentPath}`))
        .catch((err) =>
          setStatusMessage(`Open failed: ${err instanceof Error ? err.message : String(err)}`),
        );
      return;
    }
    if (key.name === "d") {
      const target = getSelectedEntry();
      if (!target) {
        setStatusMessage("Select a file or folder to move to Trash");
        return;
      }
      setPendingTrashSync(target);
      return;
    }

    if (key.name === "tab" || key.name === "v") {
      switchView(viewMode === "treemap" ? "list" : "treemap");
      return;
    }
    if (key.name === "1") {
      switchView("treemap");
      return;
    }
    if (key.name === "2") {
      switchView("list");
      return;
    }
    if (key.name === "r") {
      scanCacheRef.current.delete(currentPath);
      diskCacheRef.current.delete(currentPath);
      setRefreshNonce((n) => n + 1);
      return;
    }
    if (key.name === "backspace" || key.name === "u") {
      if (hasParent) {
        navigateTo(parentPath);
      } else {
        setStatusMessage("Already at filesystem root");
      }
      return;
    }
    if (key.name === "return" || key.name === "enter") {
      openSelected();
      return;
    }

    if (viewMode === "treemap") {
      const dirMap: Record<string, Direction> = {
        up: "up",
        down: "down",
        left: "left",
        right: "right",
        k: "up",
        j: "down",
        h: "left",
        l: "right",
      };
      const dir = dirMap[key.name];
      if (dir) {
        setStatusMessage(null);
        setTreemapIndex((prev) => findSpatialNeighbor(treemapRects, prev, dir));
      }
      return;
    }

    if (key.name === "up" || key.name === "k") {
      setStatusMessage(null);
      setListIndex((prev) => Math.max(0, prev - 1));
      return;
    }
    if (key.name === "down" || key.name === "j") {
      setStatusMessage(null);
      setListIndex((prev) => Math.min(Math.max(0, listRows.length - 1), prev + 1));
      return;
    }
    if (key.name === "pageup") {
      setStatusMessage(null);
      setListIndex((prev) => Math.max(0, prev - Math.max(1, contentHeight - 4)));
      return;
    }
    if (key.name === "pagedown") {
      setStatusMessage(null);
      setListIndex((prev) =>
        Math.min(Math.max(0, listRows.length - 1), prev + Math.max(1, contentHeight - 4)),
      );
      return;
    }
    if (key.name === "home") {
      setStatusMessage(null);
      setListIndex(0);
      return;
    }
    if (key.name === "end") {
      setStatusMessage(null);
      setListIndex(Math.max(0, listRows.length - 1));
      return;
    }
    if (key.name === "right" || key.name === "l") {
      const row = listRows[listIndex];
      if (row?.isDirectory) {
        navigateTo(row.path);
      }
      return;
    }
    if (key.name === "left" || key.name === "h") {
      if (hasParent) {
        navigateTo(parentPath);
      }
    }
  });

  const selectionSummary = useMemo(() => {
    if (loading) {
      return `Scanning ${currentPath}...`;
    }
    if (statusMessage) {
      return statusMessage;
    }
    if (error) {
      return `Error: ${error}`;
    }

    const formatSizeDetail = (entry: DirectoryEntry | undefined, displayedSize: number): string => {
      const pct = formatPercent(displayedSize, totalSize);
      if (!entry) {
        return `${formatBytes(displayedSize)} (${pct})`;
      }
      const otherMode: SizeMode = sizeMode === "actual" ? "logical" : "actual";
      const otherSize = getEntrySize(entry, otherMode);
      if (otherSize === displayedSize) {
        return `${formatBytes(displayedSize)} (${pct})`;
      }
      const otherLabel = otherMode === "logical" ? "logical" : "disk";
      return `${formatBytes(displayedSize)} (${pct}, ${otherLabel}: ${formatBytes(otherSize)})`;
    };

    if (viewMode === "treemap") {
      const rect = treemapRects[treemapIndex];
      if (!rect) {
        return "Empty directory";
      }
      const matchedEntry = rect.item.isOther
        ? undefined
        : rawEntries.find((entry) => entry.path === rect.item.path);
      const kindLabel = rect.item.isOther
        ? `${rect.item.otherCount} smaller items (Enter for list)`
        : rect.item.isDirectory
          ? `dir, ${rect.item.itemCount} items (Enter to open)`
          : "file";
      return `Selected: ${rect.item.name}${rect.item.isDirectory ? "/" : ""}  |  ${formatSizeDetail(matchedEntry, rect.item.size)}  |  ${kindLabel}`;
    }

    const row = listRows[listIndex];
    if (!row) {
      return "Empty directory";
    }
    if (row.kind === "parent") {
      return `Selected: ../  |  Go up to ${parentPath}`;
    }
    const kindLabel = row.isDirectory ? `dir, ${row.itemCount} items (Enter to open)` : "file";
    return `Selected: ${row.label}${row.isDirectory ? "/" : ""}  |  ${formatSizeDetail(row.entry, row.size)}  |  ${kindLabel}`;
  }, [
    loading,
    currentPath,
    statusMessage,
    error,
    viewMode,
    sizeMode,
    rawEntries,
    treemapRects,
    treemapIndex,
    listRows,
    listIndex,
    totalSize,
    parentPath,
  ]);

  const errorBadge =
    !loading && scanResult && scanResult.errorCount > 0
      ? `  [${scanResult.errorCount} unreadable skipped]`
      : "";

  return (
    <box
      position="relative"
      flexDirection="column"
      width={width}
      height={height}
      backgroundColor={UI_COLORS.bg}
    >
      <DiskHeader
        currentPath={currentPath}
        diskInfo={diskInfo}
        folderSize={totalSize}
        itemCount={entries.length}
        viewMode={viewMode}
        sizeMode={sizeMode}
        sortBy={sortBy}
        showHidden={showHidden}
        oneFileSystem={oneFileSystem}
        filterQuery={filterQuery}
        loading={loading}
        width={width}
      />

      {loading ? (
        <AsciiLoader targetPath={currentPath} progress={progress} width={contentWidth} />
      ) : error ? (
        <box
          width={contentWidth}
          height={contentHeight}
          flexDirection="column"
          alignItems="center"
          justifyContent="center"
          border
          borderStyle="rounded"
          borderColor={UI_COLORS.red}
          gap={1}
        >
          <text fg={UI_COLORS.red} attributes={TextAttributes.BOLD}>
            Unable to scan folder
          </text>
          <text fg={UI_COLORS.text}>{error}</text>
          <text fg={UI_COLORS.muted}>Press r to retry, Backspace to go up, or q to quit.</text>
        </box>
      ) : viewMode === "treemap" ? (
        <TreemapView
          rects={treemapRects}
          selectedIndex={treemapIndex}
          totalSize={totalSize}
          width={contentWidth}
          height={contentHeight}
          onSelectIndex={setTreemapIndex}
        />
      ) : (
        <ListView
          rows={listRows}
          selectedIndex={listIndex}
          totalSize={totalSize}
          sizeMode={sizeMode}
          width={contentWidth}
          height={contentHeight}
          onSelectIndex={setListIndex}
        />
      )}

      {pendingTrash ? (
        <ConfirmModal
          target={pendingTrash}
          sizeMode={sizeMode}
          busy={trashBusy}
          width={width}
          height={height}
        />
      ) : null}

      <box
        flexDirection="row"
        width="100%"
        height={1}
        backgroundColor={UI_COLORS.panelBg}
        paddingX={1}
      >
        {filterEditing ? (
          <text fg={UI_COLORS.yellow} attributes={TextAttributes.BOLD} wrapMode="none" truncate>
            {truncateEnd(`Filter: ${filterQuery}_   (Enter apply | Esc clear)`, Math.max(10, width - 2))}
          </text>
        ) : (
          <text fg={statusMessage ? UI_COLORS.yellow : UI_COLORS.text} wrapMode="none" truncate>
            {truncateEnd(`${selectionSummary}${errorBadge}`, Math.max(10, width - 2))}
          </text>
        )}
      </box>

      <box flexDirection="row" width="100%" height={1} backgroundColor={UI_COLORS.bg} paddingX={1}>
        <text fg={UI_COLORS.dim} wrapMode="none" truncate>
          {truncateEnd(
            loading
              ? "Esc Cancel  |  q Quit"
              : "Arrows Move | Enter Open | Bksp Up | Tab View | / Filter | s Sort | a Size | . Hidden | y Copy | o Open | d Trash | r | q",
            Math.max(10, width - 2),
          )}
        </text>
      </box>
    </box>
  );
}
