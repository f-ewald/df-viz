import { TextAttributes } from "@opentui/core";
import { formatBytes, renderBar, truncateEnd, truncateMiddle } from "../format.js";
import { getUsageColor, UI_COLORS } from "../theme.js";
import type { DiskInfo, SizeMode, SortField, ViewMode } from "../types.js";

export interface DiskHeaderProps {
  currentPath: string;
  diskInfo: DiskInfo | null;
  folderSize: number;
  itemCount: number;
  viewMode: ViewMode;
  sizeMode: SizeMode;
  sortBy: SortField;
  showHidden: boolean;
  oneFileSystem: boolean;
  filterQuery: string;
  loading: boolean;
  width: number;
}

/**
 * Render the `df -h` inspired header panel showing filesystem capacity, current path,
 * folder total, active filters/sort badges, and view mode indicator.
 */
export function DiskHeader({
  currentPath,
  diskInfo,
  folderSize,
  itemCount,
  viewMode,
  sizeMode,
  sortBy,
  showHidden,
  oneFileSystem,
  filterQuery,
  loading,
  width,
}: DiskHeaderProps) {
  const innerWidth = Math.max(30, width - 4);
  const badges: string[] = [];
  if (sizeMode === "logical") {
    badges.push("logical");
  }
  if (sortBy !== "size") {
    badges.push(`sort:${sortBy}`);
  }
  if (!showHidden) {
    badges.push("no-hidden");
  }
  if (oneFileSystem) {
    badges.push("1fs");
  }
  if (filterQuery.trim().length > 0) {
    badges.push(`/${truncateEnd(filterQuery.trim(), 12)}`);
  }
  const badgeText = badges.length > 0 ? `[${badges.join(" ")}] ` : "";

  const pathBudget = Math.max(14, innerWidth - 44 - badgeText.length);
  const displayPath = truncateMiddle(currentPath, pathBudget);

  const usageColor = diskInfo ? getUsageColor(diskInfo.usePercent) : UI_COLORS.muted;
  const barWidth = Math.max(8, Math.min(22, Math.floor(innerWidth * 0.2)));
  const usageBar = diskInfo ? renderBar(diskInfo.usePercent / 100, barWidth) : "";

  const fsCol = diskInfo ? truncateEnd(diskInfo.filesystem, 18).padEnd(18) : "".padEnd(18);
  const sizeCol = diskInfo ? formatBytes(diskInfo.sizeBytes).padStart(7) : "-".padStart(7);
  const usedCol = diskInfo ? formatBytes(diskInfo.usedBytes).padStart(7) : "-".padStart(7);
  const availCol = diskInfo ? formatBytes(diskInfo.availBytes).padStart(7) : "-".padStart(7);
  const pctCol = diskInfo ? `${diskInfo.usePercent}%`.padStart(5) : "-".padStart(5);
  const mountBudget = Math.max(6, innerWidth - 52 - barWidth);
  const mountCol = diskInfo ? truncateEnd(diskInfo.mountedOn, mountBudget) : "";

  return (
    <box
      flexDirection="column"
      width="100%"
      border
      borderStyle="rounded"
      borderColor={UI_COLORS.border}
      backgroundColor={UI_COLORS.panelBg}
      paddingX={1}
    >
      <box flexDirection="row" justifyContent="space-between" width="100%">
        <box flexDirection="row" gap={1}>
          <text fg={UI_COLORS.cyan} attributes={TextAttributes.BOLD}>
            df-viz
          </text>
          <text fg={UI_COLORS.dim}>|</text>
          <text fg={UI_COLORS.text} attributes={TextAttributes.BOLD}>
            {displayPath}
          </text>
        </box>

        <box flexDirection="row" gap={1}>
          {badgeText ? (
            <text fg={UI_COLORS.yellow} wrapMode="none">
              {badgeText.trimEnd()}
            </text>
          ) : null}
          <text fg={UI_COLORS.muted}>
            {loading ? "Scanning..." : `${formatBytes(folderSize)} (${itemCount} items)`}
          </text>
          <text fg={UI_COLORS.dim}>|</text>
          <text
            fg={viewMode === "treemap" ? UI_COLORS.bg : UI_COLORS.muted}
            bg={viewMode === "treemap" ? UI_COLORS.cyan : undefined}
            attributes={viewMode === "treemap" ? TextAttributes.BOLD : TextAttributes.NONE}
          >
            {" Treemap "}
          </text>
          <text
            fg={viewMode === "list" ? UI_COLORS.bg : UI_COLORS.muted}
            bg={viewMode === "list" ? UI_COLORS.cyan : undefined}
            attributes={viewMode === "list" ? TextAttributes.BOLD : TextAttributes.NONE}
          >
            {" List "}
          </text>
        </box>
      </box>

      <box flexDirection="column" width="100%">
        <text fg={UI_COLORS.dim} wrapMode="none">
          {`${"Filesystem".padEnd(18)} ${"Size".padStart(7)} ${"Used".padStart(7)} ${"Avail".padStart(7)} ${"Use%".padStart(5)}  ${"Mounted on"}`}
        </text>
        {diskInfo ? (
          <box flexDirection="row" gap={1}>
            <text fg={UI_COLORS.text} wrapMode="none">
              {`${fsCol} ${sizeCol} ${usedCol} ${availCol}`}
            </text>
            <text fg={usageColor} attributes={TextAttributes.BOLD} wrapMode="none">
              {pctCol}
            </text>
            <text fg={usageColor} wrapMode="none">
              {usageBar}
            </text>
            <text fg={UI_COLORS.muted} wrapMode="none" truncate>
              {mountCol}
            </text>
          </box>
        ) : (
          <text fg={UI_COLORS.dim} wrapMode="none">
            {loading ? "Reading filesystem usage..." : "Filesystem stats unavailable for this path"}
          </text>
        )}
      </box>
    </box>
  );
}
