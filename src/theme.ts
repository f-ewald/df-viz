export interface TilePalette {
  bg: string;
  border: string;
  fg: string;
  accent: string;
}

export const DIRECTORY_PALETTES: readonly TilePalette[] = [
  { bg: "#133a5c", border: "#38bdf8", fg: "#e0f2fe", accent: "#7dd3fc" },
  { bg: "#14453d", border: "#34d399", fg: "#d1fae5", accent: "#6ee7b7" },
  { bg: "#3b235a", border: "#c084fc", fg: "#f3e8ff", accent: "#d8b4fe" },
  { bg: "#4a2c15", border: "#fb923c", fg: "#ffedd5", accent: "#fdba74" },
  { bg: "#4c1d3d", border: "#f472b6", fg: "#fce7f3", accent: "#f9a8d4" },
  { bg: "#1f3a4d", border: "#22d3ee", fg: "#cffafe", accent: "#67e8f9" },
  { bg: "#3f3815", border: "#facc15", fg: "#fef9c3", accent: "#fde047" },
  { bg: "#272b5e", border: "#818cf8", fg: "#e0e7ff", accent: "#a5b4fc" },
] as const;

export const FILE_PALETTE: TilePalette = {
  bg: "#262c36",
  border: "#64748b",
  fg: "#e2e8f0",
  accent: "#94a3b8",
};

export const OTHER_PALETTE: TilePalette = {
  bg: "#1f242c",
  border: "#475569",
  fg: "#cbd5e1",
  accent: "#94a3b8",
};

export const SELECTED_STYLE = {
  bg: "#362f0f",
  border: "#fde047",
  fg: "#ffffff",
  accent: "#fef08a",
} as const;

export const UI_COLORS = {
  bg: "#0f172a",
  panelBg: "#1e293b",
  border: "#334155",
  borderAccent: "#38bdf8",
  text: "#f1f5f9",
  muted: "#94a3b8",
  dim: "#64748b",
  green: "#4ade80",
  yellow: "#facc15",
  red: "#f87171",
  cyan: "#38bdf8",
  dirText: "#7dd3fc",
  fileText: "#cbd5e1",
  selectedRowBg: "#1e3a5f",
} as const;

/**
 * Resolve the color palette for a treemap tile based on type and palette index.
 */
export function getTilePalette(isDirectory: boolean, isOther: boolean | undefined, colorIndex: number): TilePalette {
  if (isOther) {
    return OTHER_PALETTE;
  }
  if (!isDirectory) {
    return FILE_PALETTE;
  }
  const idx = Math.abs(colorIndex) % DIRECTORY_PALETTES.length;
  return DIRECTORY_PALETTES[idx];
}

/**
 * Return a capacity status color matching usage thresholds (`<70%` green, `<85%` yellow, `>=85%` red).
 */
export function getUsageColor(percent: number): string {
  if (percent >= 85) {
    return UI_COLORS.red;
  }
  if (percent >= 70) {
    return UI_COLORS.yellow;
  }
  return UI_COLORS.green;
}
