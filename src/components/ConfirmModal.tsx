import { TextAttributes } from "@opentui/core";
import { getEntrySize } from "../entries.js";
import { formatBytes, truncateMiddle } from "../format.js";
import { UI_COLORS } from "../theme.js";
import type { DirectoryEntry, SizeMode } from "../types.js";

export interface ConfirmModalProps {
  target: DirectoryEntry;
  sizeMode?: SizeMode;
  busy: boolean;
  width: number;
  height: number;
}

/**
 * Render a centered confirmation dialog before moving an entry to Trash.
 */
export function ConfirmModal({
  target,
  sizeMode = "actual",
  busy,
  width,
  height,
}: ConfirmModalProps) {
  const cardWidth = Math.max(36, Math.min(64, width - 6));
  const innerWidth = Math.max(24, cardWidth - 6);
  const pathDisplay = truncateMiddle(target.path, innerWidth);
  const displaySize = getEntrySize(target, sizeMode);
  const details = target.isDirectory
    ? `Folder (${target.itemCount} items)  |  ${formatBytes(displaySize)}`
    : `File  |  ${formatBytes(displaySize)}`;

  return (
    <box
      position="absolute"
      left={0}
      top={0}
      width={width}
      height={height}
      alignItems="center"
      justifyContent="center"
      zIndex={100}
    >
      <box
        width={cardWidth}
        flexDirection="column"
        alignItems="center"
        border
        borderStyle="double"
        borderColor={UI_COLORS.red}
        backgroundColor={UI_COLORS.panelBg}
        paddingX={2}
        paddingY={1}
        gap={1}
        overflow="hidden"
      >
        <text fg={UI_COLORS.red} attributes={TextAttributes.BOLD} wrapMode="none">
          Move to Trash?
        </text>

        <box flexDirection="column" alignItems="center" width="100%">
          <text fg={UI_COLORS.text} attributes={TextAttributes.BOLD} wrapMode="none" truncate>
            {pathDisplay}
          </text>
          <text fg={UI_COLORS.muted} wrapMode="none" truncate>
            {details}
          </text>
        </box>

        <text fg={busy ? UI_COLORS.yellow : UI_COLORS.text} wrapMode="none">
          {busy ? "Moving to Trash..." : "[y / Enter] Confirm Trash    [n / Esc] Cancel"}
        </text>
      </box>
    </box>
  );
}
