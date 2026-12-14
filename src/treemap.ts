import { getEntrySize } from "./entries.js";
import type { Direction, DirectoryEntry, SizeMode, TreemapItem, TreemapRect } from "./types.js";

/** Terminal cells are roughly twice as tall as they are wide. */
const CHAR_ASPECT_RATIO = 2.0;
const MIN_TILE_CELL_AREA = 12;

interface WeightedItem {
  item: TreemapItem;
  weight: number;
  colorIndex: number;
}

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

function buildTreemapItems(
  entries: DirectoryEntry[],
  width: number,
  height: number,
  sizeMode: SizeMode,
): WeightedItem[] {
  if (entries.length === 0) {
    return [];
  }

  const totalBytes = entries.reduce((sum, e) => sum + Math.max(0, getEntrySize(e, sizeMode)), 0);
  const totalArea = width * height;
  const maxReadableTiles = Math.max(4, Math.min(28, Math.floor(totalArea / MIN_TILE_CELL_AREA)));

  if (totalBytes === 0) {
    const visible = entries.slice(0, maxReadableTiles);
    return visible.map((entry, idx) => ({
      item: {
        id: entry.path,
        name: entry.name,
        size: 0,
        isDirectory: entry.isDirectory,
        entryIndex: idx,
        itemCount: entry.itemCount,
        path: entry.path,
      },
      weight: 1,
      colorIndex: idx,
    }));
  }

  const kept: WeightedItem[] = [];
  let otherBytes = 0;
  let otherCount = 0;
  let otherItems = 0;
  let firstOtherIndex = -1;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const entrySize = getEntrySize(entry, sizeMode);
    const estimatedArea = (entrySize / totalBytes) * totalArea;
    const isTiny = estimatedArea < MIN_TILE_CELL_AREA || kept.length >= maxReadableTiles - 1;

    if (isTiny && i < entries.length - 1) {
      if (firstOtherIndex === -1) {
        firstOtherIndex = i;
      }
      otherBytes += entrySize;
      otherCount++;
      otherItems += entry.itemCount;
      continue;
    }

    if (isTiny && otherCount > 0) {
      otherBytes += entrySize;
      otherCount++;
      otherItems += entry.itemCount;
      continue;
    }

    if (entrySize <= 0) {
      if (firstOtherIndex === -1) {
        firstOtherIndex = i;
      }
      otherCount++;
      otherItems += entry.itemCount;
      continue;
    }

    kept.push({
      item: {
        id: entry.path,
        name: entry.name,
        size: entrySize,
        isDirectory: entry.isDirectory,
        entryIndex: i,
        itemCount: entry.itemCount,
        path: entry.path,
      },
      weight: entrySize,
      colorIndex: i,
    });
  }

  if (otherCount > 0) {
    // Ensure grouped small items remain legible (at least a slim readable strip, capped at 10% weight).
    const minOtherFraction = Math.min(0.1, Math.max(MIN_TILE_CELL_AREA / totalArea, (height * 8) / totalArea));
    const minVisibleWeight = Math.max(otherBytes, totalBytes * minOtherFraction);
    kept.push({
      item: {
        id: "__other__",
        name: `Other (${otherCount} items)`,
        size: otherBytes,
        isDirectory: false,
        isOther: true,
        entryIndex: firstOtherIndex >= 0 ? firstOtherIndex : entries.length - 1,
        otherCount,
        itemCount: otherItems,
        path: "",
      },
      weight: minVisibleWeight,
      colorIndex: -1,
    });
  }

  return kept;
}

function worstAspectRatio(rowAreas: number[], stripLength: number): number {
  if (rowAreas.length === 0 || stripLength <= 0) {
    return Infinity;
  }
  const sum = rowAreas.reduce((acc, a) => acc + a, 0);
  if (sum <= 0) {
    return Infinity;
  }
  const maxArea = Math.max(...rowAreas);
  const minArea = Math.min(...rowAreas);
  const stripSq = stripLength * stripLength;
  return Math.max((stripSq * maxArea) / (sum * sum), (sum * sum) / (stripSq * minArea));
}

function layoutRow(
  row: { entry: WeightedItem; area: number }[],
  bounds: Bounds,
  verticalStrip: boolean,
  output: TreemapRect[],
): Bounds {
  const rowArea = row.reduce((sum, r) => sum + r.area, 0);
  if (rowArea <= 0 || bounds.width <= 0 || bounds.height <= 0) {
    return bounds;
  }

  if (verticalStrip) {
    const stripWidth = Math.max(
      1,
      Math.min(bounds.width, Math.round(rowArea / Math.max(1, bounds.height))),
    );
    let cursorY = bounds.y;
    let remainingArea = rowArea;

    for (let i = 0; i < row.length; i++) {
      const remainingH = bounds.y + bounds.height - cursorY;
      if (remainingH <= 0) {
        break;
      }
      const isLast = i === row.length - 1;
      const tileH = isLast
        ? remainingH
        : Math.max(1, Math.min(remainingH, Math.round((row[i].area / remainingArea) * remainingH)));

      output.push({
        x: bounds.x,
        y: cursorY,
        width: stripWidth,
        height: tileH,
        item: row[i].entry.item,
        colorIndex: row[i].entry.colorIndex,
      });

      cursorY += tileH;
      remainingArea -= row[i].area;
    }

    return {
      x: bounds.x + stripWidth,
      y: bounds.y,
      width: Math.max(0, bounds.width - stripWidth),
      height: bounds.height,
    };
  }

  const stripHeight = Math.max(
    1,
    Math.min(bounds.height, Math.round(rowArea / Math.max(1, bounds.width))),
  );
  let cursorX = bounds.x;
  let remainingArea = rowArea;

  for (let i = 0; i < row.length; i++) {
    const remainingW = bounds.x + bounds.width - cursorX;
    if (remainingW <= 0) {
      break;
    }
    const isLast = i === row.length - 1;
    const tileW = isLast
      ? remainingW
      : Math.max(1, Math.min(remainingW, Math.round((row[i].area / remainingArea) * remainingW)));

    output.push({
      x: cursorX,
      y: bounds.y,
      width: tileW,
      height: stripHeight,
      item: row[i].entry.item,
      colorIndex: row[i].entry.colorIndex,
    });

    cursorX += tileW;
    remainingArea -= row[i].area;
  }

  return {
    x: bounds.x,
    y: bounds.y + stripHeight,
    width: bounds.width,
    height: Math.max(0, bounds.height - stripHeight),
  };
}

/**
 * Compute a squarified treemap layout in integer terminal cell coordinates
 * for the given sorted directory entries and viewport dimensions.
 */
export function computeTreemapLayout(
  entries: DirectoryEntry[],
  width: number,
  height: number,
  sizeMode: SizeMode = "actual",
): TreemapRect[] {
  const cols = Math.floor(width);
  const rows = Math.floor(height);
  if (cols < 2 || rows < 2 || entries.length === 0) {
    return [];
  }

  const items = buildTreemapItems(entries, cols, rows, sizeMode);
  if (items.length === 0) {
    return [];
  }

  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  const totalArea = cols * rows;
  const scaled = items.map((entry) => ({
    entry,
    area: (entry.weight / totalWeight) * totalArea,
  }));

  const output: TreemapRect[] = [];
  let bounds: Bounds = { x: 0, y: 0, width: cols, height: rows };
  let idx = 0;

  while (idx < scaled.length && bounds.width > 0 && bounds.height > 0) {
    // Compare visually weighted dimensions so terminal characters produce balanced boxes.
    const visualWidth = bounds.width;
    const visualHeight = bounds.height * CHAR_ASPECT_RATIO;
    const verticalStrip = visualWidth >= visualHeight;
    const stripLength = verticalStrip ? bounds.height * CHAR_ASPECT_RATIO : bounds.width;

    const currentRow: { entry: WeightedItem; area: number }[] = [scaled[idx]];
    let currentAreas = [scaled[idx].area * CHAR_ASPECT_RATIO];
    idx++;

    while (idx < scaled.length) {
      const candidateArea = scaled[idx].area * CHAR_ASPECT_RATIO;
      const nextAreas = [...currentAreas, candidateArea];
      if (worstAspectRatio(nextAreas, stripLength) <= worstAspectRatio(currentAreas, stripLength)) {
        currentRow.push(scaled[idx]);
        currentAreas = nextAreas;
        idx++;
      } else {
        break;
      }
    }

    // Re-scale remaining row areas proportionally to remaining cell bounds to prevent drift.
    const remainingWeightArea = scaled
      .slice(idx - currentRow.length)
      .reduce((sum, s) => sum + s.area, 0);
    const remainingBoundsArea = bounds.width * bounds.height;
    const scaleFactor = remainingWeightArea > 0 ? remainingBoundsArea / remainingWeightArea : 1;
    const normalizedRow = currentRow.map((r) => ({
      entry: r.entry,
      area: r.area * scaleFactor,
    }));

    bounds = layoutRow(normalizedRow, bounds, verticalStrip, output);
  }

  return output;
}

function axisOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * Find the closest spatial neighbor of `rects[currentIndex]` in the given arrow-key direction.
 */
export function findSpatialNeighbor(
  rects: TreemapRect[],
  currentIndex: number,
  direction: Direction,
): number {
  if (rects.length <= 1 || currentIndex < 0 || currentIndex >= rects.length) {
    return Math.max(0, Math.min(rects.length - 1, currentIndex));
  }

  const cur = rects[currentIndex];
  const curCx = cur.x + cur.width / 2;
  const curCy = cur.y + cur.height / 2;

  let bestIndex = currentIndex;
  let bestScore = Infinity;

  for (let i = 0; i < rects.length; i++) {
    if (i === currentIndex) {
      continue;
    }
    const cand = rects[i];
    const candCx = cand.x + cand.width / 2;
    const candCy = cand.y + cand.height / 2;

    let primaryGap = 0;
    let perpDistance = 0;
    let overlap = 0;

    if (direction === "right") {
      if (candCx <= curCx + 0.01) continue;
      primaryGap = Math.max(0, cand.x - (cur.x + cur.width));
      overlap = axisOverlap(cur.y, cur.y + cur.height, cand.y, cand.y + cand.height);
      perpDistance = Math.abs(candCy - curCy);
    } else if (direction === "left") {
      if (candCx >= curCx - 0.01) continue;
      primaryGap = Math.max(0, cur.x - (cand.x + cand.width));
      overlap = axisOverlap(cur.y, cur.y + cur.height, cand.y, cand.y + cand.height);
      perpDistance = Math.abs(candCy - curCy);
    } else if (direction === "down") {
      if (candCy <= curCy + 0.01) continue;
      primaryGap = Math.max(0, cand.y - (cur.y + cur.height));
      overlap = axisOverlap(cur.x, cur.x + cur.width, cand.x, cand.x + cand.width);
      perpDistance = Math.abs(candCx - curCx);
    } else {
      if (candCy >= curCy - 0.01) continue;
      primaryGap = Math.max(0, cur.y - (cand.y + cand.height));
      overlap = axisOverlap(cur.x, cur.x + cur.width, cand.x, cand.x + cand.width);
      perpDistance = Math.abs(candCx - curCx);
    }

    // Strongly favor tiles sharing a perpendicular band, then minimize edge gap and center offset.
    const overlapPenalty = overlap > 0 ? 0 : 1000;
    const score = overlapPenalty + primaryGap * 20 + perpDistance;

    if (score < bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  return bestIndex;
}
