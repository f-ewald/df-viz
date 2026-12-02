import { TextAttributes } from "@opentui/core";
import { formatBytes, formatPercent, renderBar, truncateEnd } from "../format.js";
import { getTilePalette, SELECTED_STYLE, UI_COLORS } from "../theme.js";
import type { TreemapRect } from "../types.js";

export interface TreemapViewProps {
  rects: TreemapRect[];
  selectedIndex: number;
  totalSize: number;
  width: number;
  height: number;
  onSelectIndex?: (index: number) => void;
}

/**
 * Render an interactive squarified treemap of directory contents using bordered OpenTUI tiles.
 */
export function TreemapView({
  rects,
  selectedIndex,
  totalSize,
  width,
  height,
  onSelectIndex,
}: TreemapViewProps) {
  if (rects.length === 0) {
    return (
      <box
        width={width}
        height={height}
        alignItems="center"
        justifyContent="center"
        border
        borderStyle="single"
        borderColor={UI_COLORS.border}
        backgroundColor={UI_COLORS.bg}
      >
        <text fg={UI_COLORS.muted}>This folder is empty. Press Backspace to go up.</text>
      </box>
    );
  }

  return (
    <box
      position="relative"
      width={width}
      height={height}
      overflow="hidden"
      backgroundColor={UI_COLORS.bg}
    >
      {rects.map((rect, idx) => {
        const isSelected = idx === selectedIndex;
        const basePalette = getTilePalette(rect.item.isDirectory, rect.item.isOther, rect.colorIndex);
        const palette = isSelected ? SELECTED_STYLE : basePalette;

        const hasBorder = rect.width >= 4 && rect.height >= 3;
        const padX = hasBorder && rect.width >= 8 ? 1 : 0;
        const innerW = (hasBorder ? rect.width - 2 : rect.width) - padX * 2;
        const innerH = hasBorder ? rect.height - 2 : rect.height;

        const displayName = rect.item.isDirectory ? `${rect.item.name}/` : rect.item.name;
        const sizeLabel = formatBytes(rect.item.size);
        const pctLabel = formatPercent(rect.item.size, totalSize);
        const ratio = totalSize > 0 ? rect.item.size / totalSize : 0;

        return (
          <box
            key={`${rect.item.id}-${idx}`}
            position="absolute"
            left={rect.x}
            top={rect.y}
            width={rect.width}
            height={rect.height}
            border={hasBorder}
            borderStyle={hasBorder ? (isSelected ? "double" : "single") : undefined}
            borderColor={hasBorder ? palette.border : undefined}
            backgroundColor={palette.bg}
            paddingX={padX}
            overflow="hidden"
            flexDirection="column"
            justifyContent="flex-start"
            onMouseDown={() => onSelectIndex?.(idx)}
          >
            {innerW >= 3 && innerH >= 1 ? (
              <text
                fg={palette.fg}
                attributes={isSelected || rect.item.isDirectory ? TextAttributes.BOLD : TextAttributes.NONE}
                wrapMode="none"
                truncate
              >
                {truncateEnd(displayName, innerW)}
              </text>
            ) : null}

            {innerW >= 5 && innerH >= 2 ? (
              <text fg={palette.accent} wrapMode="none" truncate>
                {truncateEnd(`${sizeLabel} (${pctLabel})`, innerW)}
              </text>
            ) : null}

            {innerW >= 8 && innerH >= 3 ? (
              <text fg={palette.border} wrapMode="none">
                {renderBar(ratio, Math.min(18, innerW))}
              </text>
            ) : null}

            {innerW >= 10 && innerH >= 4 ? (
              <text fg={UI_COLORS.muted} wrapMode="none" truncate>
                {truncateEnd(
                  rect.item.isOther
                    ? "Enter to view list"
                    : rect.item.isDirectory
                      ? `${rect.item.itemCount} items`
                      : "file",
                  innerW,
                )}
              </text>
            ) : null}
          </box>
        );
      })}
    </box>
  );
}
