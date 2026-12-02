import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseChecksums, renderHomebrewFormula } from "../scripts/generate-homebrew-formula.js";
import { parseCliArgs } from "../src/cli.js";
import { filterAndSortEntries, nextSortField, removeEntryFromCache } from "../src/entries.js";
import { formatBytes, formatPercent, renderBar, truncateEnd, truncateMiddle } from "../src/format.js";
import { parseDfOutput, scanDirectory } from "../src/fs-stats.js";
import { computeTreemapLayout, findSpatialNeighbor } from "../src/treemap.js";
import type { DirectoryEntry, ScanResult } from "../src/types.js";

describe("format utilities", () => {
  test.each([
    [0, "0B"],
    [-10, "0B"],
    [512, "512B"],
    [1024, "1.0K"],
    [1536, "1.5K"],
    [1024 * 1024 * 42.5, "42.5M"],
    [1024 * 1024 * 250, "250M"],
    [1024 ** 3 * 3.2, "3.2G"],
  ])("formatBytes(%p) => %p", (input, expected) => {
    expect(formatBytes(input)).toBe(expected);
  });

  test.each([
    [0, 100, "0.0%"],
    [50, 0, "0.0%"],
    [1, 5000, "<0.1%"],
    [25, 100, "25.0%"],
    [100, 100, "100%"],
  ])("formatPercent(%p, %p) => %p", (part, total, expected) => {
    expect(formatPercent(part, total)).toBe(expected);
  });

  test("renderBar clamps ratio and respects width", () => {
    expect(renderBar(0.5, 10)).toBe("█████░░░░░");
    expect(renderBar(2, 4)).toBe("████");
    expect(renderBar(-1, 4)).toBe("░░░░");
  });

  test("truncateEnd and truncateMiddle constrain output length", () => {
    expect(truncateEnd("short", 10)).toBe("short");
    expect(truncateEnd("very-long-folder-name", 10)).toBe("very-long~");
    expect(truncateMiddle("/Users/developer/projects/deep/nested/folder", 24).length).toBe(24);
  });
});

describe("parseDfOutput", () => {
  test("parses POSIX df -kP output including mount points with spaces", () => {
    const sample = [
      "Filesystem   1024-blocks      Used Available Capacity  Mounted on",
      "/dev/disk3s5   971350180 863627200  70655540    93%    /Volumes/My Drive",
    ].join("\n");

    const parsed = parseDfOutput(sample);
    expect(parsed).toEqual({
      filesystem: "/dev/disk3s5",
      sizeBytes: 971350180 * 1024,
      usedBytes: 863627200 * 1024,
      availBytes: 70655540 * 1024,
      usePercent: 93,
      mountedOn: "/Volumes/My Drive",
    });
  });

  test("returns null on malformed output", () => {
    expect(parseDfOutput("invalid")).toBeNull();
  });
});

describe("scanDirectory", () => {
  const createdDirs: string[] = [];

  afterEach(async () => {
    while (createdDirs.length > 0) {
      const dir = createdDirs.pop()!;
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("computes recursive folder sizes sorted descending and does not follow symlinks", async () => {
    const root = await mkdtemp(join(tmpdir(), "df-viz-test-"));
    createdDirs.push(root);

    const bigDir = join(root, "big-dir");
    const nestedDir = join(bigDir, "nested");
    const smallDir = join(root, "small-dir");
    await mkdir(nestedDir, { recursive: true });
    await mkdir(smallDir, { recursive: true });

    await writeFile(join(bigDir, "a.bin"), Buffer.alloc(4000));
    await writeFile(join(nestedDir, "b.bin"), Buffer.alloc(3000));
    await writeFile(join(smallDir, "c.bin"), Buffer.alloc(500));
    await writeFile(join(root, "root-file.txt"), Buffer.alloc(2000));
    await symlink(bigDir, join(smallDir, "loop-link"));

    const progressUpdates: number[] = [];
    const result = await scanDirectory(root, {
      progressIntervalMs: 0,
      onProgress: (p) => progressUpdates.push(p.scannedEntries),
    });

    expect(progressUpdates.length).toBeGreaterThan(0);
    expect(result.entries.map((e) => e.name)).toEqual(["big-dir", "root-file.txt", "small-dir"]);
    expect(result.entries[0].size).toBe(7000);
    expect(result.entries[0].isDirectory).toBe(true);
    expect(result.entries[1].size).toBe(2000);
    expect(result.entries[1].isDirectory).toBe(false);
    expect(result.entries[2].size).toBeGreaterThanOrEqual(500);
    expect(result.entries[2].size).toBeLessThan(2000);

    // Subtrees are cached for every nested subdirectory so drill-down needs no rescan.
    expect(result.subtrees?.get(bigDir)?.entries.map((e) => e.name)).toEqual(["a.bin", "nested"]);
    expect(result.subtrees?.get(nestedDir)?.totalSize).toBe(3000);
    expect(result.subtrees?.get(smallDir)?.entries.map((e) => e.name)).toContain("c.bin");
  });

  test("supports oneFileSystem option on local directory tree", async () => {
    const root = await mkdtemp(join(tmpdir(), "df-viz-xdev-"));
    createdDirs.push(root);
    const sub = join(root, "sub");
    await mkdir(sub);
    await writeFile(join(sub, "file.txt"), Buffer.alloc(128));

    const result = await scanDirectory(root, { oneFileSystem: true });
    expect(result.entries.map((e) => e.name)).toEqual(["sub"]);
    expect(result.entries[0].size).toBe(128);
  });

  test("aborts cleanly when signal is already aborted", async () => {
    const root = await mkdtemp(join(tmpdir(), "df-viz-abort-"));
    createdDirs.push(root);
    const controller = new AbortController();
    controller.abort();

    await expect(scanDirectory(root, { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("treemap layout and spatial navigation", () => {
  const sampleEntries: DirectoryEntry[] = [
    { name: "alpha", path: "/alpha", size: 500, isDirectory: true, itemCount: 10, errorCount: 0 },
    { name: "beta", path: "/beta", size: 300, isDirectory: true, itemCount: 5, errorCount: 0 },
    { name: "gamma", path: "/gamma", size: 150, isDirectory: true, itemCount: 3, errorCount: 0 },
    { name: "delta", path: "/delta", size: 50, isDirectory: false, itemCount: 1, errorCount: 0 },
  ];

  test("produces non-overlapping rectangles inside viewport bounds", () => {
    const width = 80;
    const height = 24;
    const rects = computeTreemapLayout(sampleEntries, width, height);

    expect(rects.length).toBe(4);
    let areaSum = 0;

    for (let i = 0; i < rects.length; i++) {
      const a = rects[i];
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.width).toBeGreaterThan(0);
      expect(a.height).toBeGreaterThan(0);
      expect(a.x + a.width).toBeLessThanOrEqual(width);
      expect(a.y + a.height).toBeLessThanOrEqual(height);
      areaSum += a.width * a.height;

      for (let j = i + 1; j < rects.length; j++) {
        const b = rects[j];
        const overlaps =
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y;
        expect(overlaps).toBe(false);
      }
    }

    expect(areaSum).toBe(width * height);
  });

  test("groups tiny tail entries into a single Other tile", () => {
    const manyEntries: DirectoryEntry[] = [
      { name: "huge", path: "/huge", size: 10_000, isDirectory: true, itemCount: 1, errorCount: 0 },
      ...Array.from({ length: 20 }, (_, i) => ({
        name: `tiny-${i}`,
        path: `/tiny-${i}`,
        size: 1,
        isDirectory: false,
        itemCount: 1,
        errorCount: 0,
      })),
    ];

    const rects = computeTreemapLayout(manyEntries, 60, 16);
    const otherRect = rects.find((r) => r.item.isOther);
    expect(otherRect).toBeDefined();
    expect(otherRect!.item.otherCount).toBe(20);
  });

  test("navigates spatially in all four directions", () => {
    const rects = computeTreemapLayout(sampleEntries, 80, 24);
    const rightIdx = findSpatialNeighbor(rects, 0, "right");
    expect(rightIdx).not.toBe(0);

    const backLeftIdx = findSpatialNeighbor(rects, rightIdx, "left");
    expect(backLeftIdx).toBe(0);

    const downIdx = findSpatialNeighbor(rects, rightIdx, "down");
    expect(downIdx).not.toBe(rightIdx);
  });
});

describe("entries filter, sort, cache mutation, and CLI args", () => {
  const mixedEntries: DirectoryEntry[] = [
    { name: ".git", path: "/root/.git", size: 800, isDirectory: true, itemCount: 20, errorCount: 0 },
    { name: "zeta", path: "/root/zeta", size: 500, isDirectory: true, itemCount: 2, errorCount: 0 },
    { name: "alpha.txt", path: "/root/alpha.txt", size: 200, isDirectory: false, itemCount: 1, errorCount: 0 },
  ];

  test("filters hidden files and query, and sorts by size/name/items", () => {
    expect(nextSortField("size")).toBe("name");
    expect(nextSortField("name")).toBe("items");
    expect(nextSortField("items")).toBe("size");

    expect(
      filterAndSortEntries(mixedEntries, { filterQuery: "", showHidden: false, sortBy: "size" }).map(
        (e) => e.name,
      ),
    ).toEqual(["zeta", "alpha.txt"]);

    expect(
      filterAndSortEntries(mixedEntries, { filterQuery: "ALP", showHidden: true, sortBy: "size" }).map(
        (e) => e.name,
      ),
    ).toEqual(["alpha.txt"]);

    expect(
      filterAndSortEntries(mixedEntries, { filterQuery: "", showHidden: true, sortBy: "name" }).map(
        (e) => e.name,
      ),
    ).toEqual([".git", "alpha.txt", "zeta"]);

    expect(
      filterAndSortEntries(mixedEntries, { filterQuery: "", showHidden: true, sortBy: "items" }).map(
        (e) => e.name,
      ),
    ).toEqual([".git", "zeta", "alpha.txt"]);
  });

  test("removeEntryFromCache removes subtree and updates ancestor totals", () => {
    const childFile: DirectoryEntry = {
      name: "huge.bin",
      path: "/root/sub/huge.bin",
      size: 600,
      isDirectory: false,
      itemCount: 1,
      errorCount: 0,
    };
    const cache = new Map<string, ScanResult>([
      [
        "/root",
        {
          path: "/root",
          totalSize: 1000,
          totalItems: 3,
          errorCount: 0,
          durationMs: 1,
          entries: [
            { name: "sub", path: "/root/sub", size: 700, isDirectory: true, itemCount: 2, errorCount: 0 },
            { name: "keep.txt", path: "/root/keep.txt", size: 300, isDirectory: false, itemCount: 1, errorCount: 0 },
          ],
        },
      ],
      [
        "/root/sub",
        {
          path: "/root/sub",
          totalSize: 700,
          totalItems: 2,
          errorCount: 0,
          durationMs: 1,
          entries: [
            childFile,
            { name: "tiny.txt", path: "/root/sub/tiny.txt", size: 100, isDirectory: false, itemCount: 1, errorCount: 0 },
          ],
        },
      ],
    ]);

    removeEntryFromCache(cache, "/root/sub", childFile);

    expect(cache.get("/root/sub")?.entries.map((e) => e.name)).toEqual(["tiny.txt"]);
    expect(cache.get("/root/sub")?.totalSize).toBe(100);
    expect(cache.get("/root")?.totalSize).toBe(400);
    expect(cache.get("/root")?.entries[0].name).toBe("keep.txt");
    expect(cache.get("/root")?.entries[1].size).toBe(100);
  });

  test("parseCliArgs handles -x, -l, path, and rejects unknown options", () => {
    const parsed = parseCliArgs(["-l", "-x", "/tmp"]);
    expect(parsed.initialView).toBe("list");
    expect(parsed.oneFileSystem).toBe(true);
    expect(parsed.targetPath).toBe("/tmp");
    expect(() => parseCliArgs(["--unknown-flag"])).toThrow("Unknown option");
  });

  test("generates a valid multi-platform Homebrew formula from checksums", () => {
    const shaA = "a".repeat(64);
    const shaB = "b".repeat(64);
    const shaC = "c".repeat(64);
    const shaD = "d".repeat(64);

    const checksums = parseChecksums(
      [
        `${shaA}  df-viz-v0.1.0-darwin-arm64.tar.gz`,
        `${shaB}  df-viz-v0.1.0-darwin-x64.tar.gz`,
        `${shaC}  df-viz-v0.1.0-linux-arm64.tar.gz`,
        `${shaD}  df-viz-v0.1.0-linux-x64.tar.gz`,
      ].join("\n"),
    );

    const formula = renderHomebrewFormula({
      version: "v0.1.0",
      repo: "f-ewald/df-viz",
      checksums,
    });

    expect(formula).toContain("class DfViz < Formula");
    expect(formula).toContain('version "0.1.0"');
    expect(formula).toContain('license "MIT"');
    expect(formula).toContain(`sha256 "${shaA}"`);
    expect(formula).toContain(`sha256 "${shaB}"`);
    expect(formula).toContain(`sha256 "${shaC}"`);
    expect(formula).toContain(`sha256 "${shaD}"`);
    expect(formula).toContain("https://github.com/f-ewald/df-viz/releases/download/v0.1.0/df-viz-v0.1.0-darwin-arm64.tar.gz");
  });
});
