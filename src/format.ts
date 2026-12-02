const BYTE_UNITS = ["B", "K", "M", "G", "T", "P"] as const;

/**
 * Format a byte count into a compact human-readable string matching `df -h` style.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0B";
  }

  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex++;
  }

  const unit = BYTE_UNITS[unitIndex];
  if (unitIndex === 0) {
    return `${Math.round(value)}${unit}`;
  }
  if (value >= 100) {
    return `${Math.round(value)}${unit}`;
  }
  return `${value.toFixed(1)}${unit}`;
}

/**
 * Format `part / total` as a percentage string (e.g. `42.5%`, `<0.1%`, `0.0%`).
 */
export function formatPercent(part: number, total: number): string {
  if (total <= 0 || part <= 0) {
    return "0.0%";
  }
  const pct = (part / total) * 100;
  if (pct < 0.1) {
    return "<0.1%";
  }
  if (pct >= 99.95) {
    return "100%";
  }
  return `${pct.toFixed(1)}%`;
}

/**
 * Truncate text at the end so it fits within `maxLen` character cells.
 */
export function truncateEnd(text: string, maxLen: number): string {
  if (maxLen <= 0) {
    return "";
  }
  if (text.length <= maxLen) {
    return text;
  }
  if (maxLen <= 2) {
    return text.slice(0, maxLen);
  }
  return `${text.slice(0, maxLen - 1)}~`;
}

/**
 * Truncate a long path in the middle so both root context and current directory remain visible.
 */
export function truncateMiddle(text: string, maxLen: number): string {
  if (maxLen <= 0) {
    return "";
  }
  if (text.length <= maxLen) {
    return text;
  }
  if (maxLen <= 5) {
    return text.slice(text.length - maxLen);
  }
  const keepRight = Math.ceil((maxLen - 3) * 0.65);
  const keepLeft = maxLen - 3 - keepRight;
  return `${text.slice(0, keepLeft)}...${text.slice(text.length - keepRight)}`;
}

/**
 * Render a horizontal usage bar of the given character width for a ratio in `[0, 1]`.
 */
export function renderBar(ratio: number, width: number): string {
  if (width <= 0) {
    return "";
  }
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const filled = Math.round(clamped * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}
