export type ViewMode = "treemap" | "list";
export type SortField = "size" | "name" | "items";

export interface DiskInfo {
  filesystem: string;
  sizeBytes: number;
  usedBytes: number;
  availBytes: number;
  usePercent: number;
  mountedOn: string;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  size: number;
  isDirectory: boolean;
  itemCount: number;
  errorCount: number;
}

export interface ScanProgress {
  currentPath: string;
  scannedEntries: number;
  scannedDirs: number;
  totalBytes: number;
  errors: number;
}

export interface ScanResult {
  path: string;
  entries: DirectoryEntry[];
  totalSize: number;
  totalItems: number;
  errorCount: number;
  durationMs: number;
  /** Cached ScanResult objects for nested subdirectories discovered during this scan. */
  subtrees?: Map<string, ScanResult>;
}

export interface TreemapItem {
  id: string;
  name: string;
  size: number;
  isDirectory: boolean;
  isOther?: boolean;
  entryIndex: number;
  otherCount?: number;
  itemCount: number;
  path: string;
}

export interface TreemapRect {
  x: number;
  y: number;
  width: number;
  height: number;
  item: TreemapItem;
  colorIndex: number;
}

export type Direction = "up" | "down" | "left" | "right";
