import { TextAttributes } from "@opentui/core";
import { formatBytes, formatPercent, renderBar, truncateEnd } from "../format.js";
import { UI_COLORS } from "../theme.js";
import type { DirectoryEntry, SizeMode } from "../types.js";

export interface ListRowItem {
  kind: "parent" | "entry";
  label: string;
  size: number;
  itemCount: number;
  isDirectory: boolean;
  path: string;
  entry?: DirectoryEntry;
}

export interface ListViewProps {
  rows: ListRowItem[];
  selectedIndex: number;
  totalSize: number;
  sizeMode?: SizeMode;
  width: number;
  height: number;
  onSelectIndex?: (index: number) => void;
}

/**
 * Render a scrollable, size-sorted list of folder entries with proportional usage bars.
 */
export function ListView({
  rows,
  selectedIndex,
  totalSize,
  sizeMode = "actual",
  width,
  height,
  onSelectIndex,
}: ListViewProps) {
  const innerWidth = Math.max(30, width - 4);
  // Reserve 2 rows for borders + 1 row for column header.
  const visibleRows = Math.max(1, height - 3);

  const clampedSelected = Math.max(0, Math.min(rows.length - 1, selectedIndex));
  let scrollStart = 0;
  if (rows.length > visibleRows) {
    scrollStart = Math.max(
      0,
      Math.min(rows.length - visibleRows, clampedSelected - Math.floor(visibleRows / 2)),
    );
  }
  const pageRows = rows.slice(scrollStart, scrollStart + visibleRows);

  const barWidth = Math.max(8, Math.min(20, Math.floor(innerWidth * 0.2)));
  const fixedCols = 2 + 8 + 1 + barWidth + 1 + 6 + 2 + 8 + 2;
  const nameBudget = Math.max(10, innerWidth - fixedCols);

  const sizeColHeader = sizeMode === "logical" ? "Logical" : "Disk";
  const headerLine =
    `  ${sizeColHeader.padStart(8)} ${"Usage".padEnd(barWidth)} ${"Share".padStart(6)}  ${"Items".padStart(8)}  Name`;

  const scrollCaption =
    rows.length > visibleRows
      ? ` ${scrollStart + 1}-${Math.min(rows.length, scrollStart + visibleRows)} of ${rows.length} `
      : ` ${rows.length} items `;

  return (
    <box
      flexDirection="column"
      width={width}
      height={height}
      border
      borderStyle="single"
      borderColor={UI_COLORS.border}
      backgroundColor={UI_COLORS.bg}
      paddingX={1}
      bottomTitle={scrollCaption}
      bottomTitleAlignment="right"
    >
      <text fg={UI_COLORS.dim} attributes={TextAttributes.BOLD} wrapMode="none">
        {truncateEnd(headerLine, innerWidth)}
      </text>

      {rows.length === 0 ? (
        <box flexGrow={1} alignItems="center" justifyContent="center">
          <text fg={UI_COLORS.muted}>This folder is empty.</text>
        </box>
      ) : (
        pageRows.map((row, offset) => {
          const absoluteIndex = scrollStart + offset;
          const isSelected = absoluteIndex === clampedSelected;
          const pointer = isSelected ? ">" : " ";

          const sizeText = row.kind === "parent" ? "..".padStart(8) : formatBytes(row.size).padStart(8);
          const ratio = row.kind === "parent" || totalSize <= 0 ? 0 : row.size / totalSize;
          const bar = row.kind === "parent" ? " ".repeat(barWidth) : renderBar(ratio, barWidth);
          const pctText =
            row.kind === "parent" ? " ".repeat(6) : formatPercent(row.size, totalSize).padStart(6);
          const itemsText =
            row.kind === "parent"
              ? "up".padStart(8)
              : row.isDirectory
                ? `${row.itemCount}`.padStart(8)
                : "file".padStart(8);
          const displayName = truncateEnd(
            row.kind === "parent" ? "../ (parent directory)" : row.isDirectory ? `${row.label}/` : row.label,
            nameBudget,
          );

          const nameColor = isSelected
            ? UI_COLORS.yellow
            : row.kind === "parent"
              ? UI_COLORS.muted
              : row.isDirectory
                ? UI_COLORS.dirText
                : UI_COLORS.fileText;

          const barColor = ratio >= 0.5 ? UI_COLORS.yellow : UI_COLORS.cyan;

          return (
            <box
              key={`${row.kind}-${row.path}-${absoluteIndex}`}
              flexDirection="row"
              width="100%"
              backgroundColor={isSelected ? UI_COLORS.selectedRowBg : undefined}
              onMouseDown={() => onSelectIndex?.(absoluteIndex)}
            >
              <text
                fg={isSelected ? UI_COLORS.yellow : UI_COLORS.dim}
                attributes={isSelected ? TextAttributes.BOLD : TextAttributes.NONE}
                wrapMode="none"
              >
                {`${pointer} `}
              </text>
              <text
                fg={isSelected ? UI_COLORS.text : UI_COLORS.muted}
                attributes={isSelected ? TextAttributes.BOLD : TextAttributes.NONE}
                wrapMode="none"
              >
                {`${sizeText} `}
              </text>
              <text fg={barColor} wrapMode="none">
                {`${bar} `}
              </text>
              <text fg={isSelected ? UI_COLORS.text : UI_COLORS.muted} wrapMode="none">
                {`${pctText}  ${itemsText}  `}
              </text>
              <text
                fg={nameColor}
                attributes={isSelected || row.isDirectory ? TextAttributes.BOLD : TextAttributes.NONE}
                wrapMode="none"
                truncate
              >
                {displayName}
              </text>
            </box>
          );
        })
      )}
    </box>
  );
}
