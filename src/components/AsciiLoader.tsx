import { TextAttributes } from "@opentui/core";
import { useEffect, useState } from "react";
import { formatBytes, truncateMiddle } from "../format.js";
import { UI_COLORS } from "../theme.js";
import type { ScanProgress } from "../types.js";

/** Hand-crafted cute ASCII kitty exploring folders while disk sizes are calculated. */
export const ASCII_LOADER_FRAMES: readonly string[][] = [
  [
    "        *   .   +         ",
    "     /\\_/\\    ___        ",
    "    ( o.o )  [===]       ",
    "     > ^ <  /|dir|\\      ",
    "    /     \\  |___|       ",
    "   (_/   \\_)  ~ ~        ",
  ],
  [
    "      +   *   .           ",
    "     /\\_/\\     ___       ",
    "    ( ^.^ )   [===]      ",
    "     > w <   /|dir|\\     ",
    "    /     \\   |___|      ",
    "    (_/ \\_)   ~ ~ ~      ",
  ],
  [
    "    .   +   *             ",
    "     /\\_/\\      ___      ",
    "    ( o.o )~   [===]     ",
    "     > ^ <    /|dir|\\    ",
    "    /     \\    |___|     ",
    "   (_/   \\_)  ~ ~        ",
  ],
  [
    "        .   *   +         ",
    "     /\\_/\\     ___       ",
    "    ( -.- )   [===]      ",
    "     > ^ <   /|dir|\\     ",
    "    /     \\   |___|      ",
    "    (_/ \\_)  ~ ~ ~       ",
  ],
  [
    "      *   +   .           ",
    "     /\\_/\\    ___        ",
    "    ( o.O )  [===] *     ",
    "     > w <  /|dir|\\      ",
    "    /     \\  |___|       ",
    "   (_/   \\_)   ~ ~       ",
  ],
  [
    "    +   .   *             ",
    "     /\\_/\\   ___         ",
    "    ( ^.^ ) [===]        ",
    "     > ^ < /|dir|\\ +     ",
    "    /     \\ |___|        ",
    "    (_/ \\_)  ~ ~ ~       ",
  ],
];

const STATUS_MESSAGES = [
  "Sniffing folders for chunky files",
  "Weighing bytes paw by paw",
  "Counting blocks across subdirectories",
  "Mapping disk neighborhoods",
];

const SPINNER_CHARS = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export interface AsciiLoaderProps {
  targetPath: string;
  progress: ScanProgress;
  width: number;
}

/**
 * Render an animated ASCII mascot with live directory-scan telemetry while calculating sizes.
 */
export function AsciiLoader({ targetPath, progress, width }: AsciiLoaderProps) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setTick((prev) => prev + 1);
    }, 130);
    return () => clearInterval(timer);
  }, []);

  const frame = ASCII_LOADER_FRAMES[tick % ASCII_LOADER_FRAMES.length];
  const spinner = SPINNER_CHARS[tick % SPINNER_CHARS.length];
  const message = STATUS_MESSAGES[Math.floor(tick / 12) % STATUS_MESSAGES.length];
  const dots = ".".repeat((tick % 3) + 1).padEnd(3, " ");

  const cardWidth = Math.max(30, Math.min(60, width - 4));
  const innerWidth = Math.max(20, cardWidth - 8);

  const waveWidth = Math.max(12, Math.min(34, innerWidth - 2));
  const pos = tick % waveWidth;
  let wave = "";
  for (let i = 0; i < waveWidth; i++) {
    const dist = Math.abs(i - pos);
    if (dist === 0) wave += "█";
    else if (dist === 1) wave += "▓";
    else if (dist === 2) wave += "▒";
    else wave += "░";
  }

  const activePath = truncateMiddle(progress.currentPath || targetPath, innerWidth);
  const telemetry = `Dirs: ${progress.scannedDirs}  |  Items: ${progress.scannedEntries}  |  Found: ${formatBytes(progress.totalBytes)}`;

  return (
    <box
      flexGrow={1}
      width="100%"
      alignItems="center"
      justifyContent="center"
      backgroundColor={UI_COLORS.bg}
    >
      <box
        width={cardWidth}
        flexDirection="column"
        alignItems="center"
        border
        borderStyle="rounded"
        borderColor={UI_COLORS.borderAccent}
        backgroundColor={UI_COLORS.panelBg}
        paddingX={3}
        paddingY={1}
        gap={1}
        overflow="hidden"
      >
        <box flexDirection="column" alignItems="center">
          {frame.map((line, index) => (
            <text
              key={index}
              fg={index === 0 ? UI_COLORS.yellow : UI_COLORS.cyan}
              attributes={index === 2 ? TextAttributes.BOLD : TextAttributes.NONE}
              wrapMode="none"
            >
              {line}
            </text>
          ))}
        </box>

        <text fg={UI_COLORS.text} attributes={TextAttributes.BOLD} wrapMode="none" truncate>
          {`${spinner} ${message}${dots}`}
        </text>

        <text fg={UI_COLORS.cyan} wrapMode="none">{`[${wave}]`}</text>

        <box flexDirection="column" alignItems="center" width="100%">
          <text fg={UI_COLORS.muted} wrapMode="none" truncate>
            {telemetry}
          </text>
          <text fg={UI_COLORS.dim} wrapMode="none" truncate>
            {activePath}
          </text>
        </box>
      </box>
    </box>
  );
}
