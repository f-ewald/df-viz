import { describe, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import { App } from "../src/app.js";
import type { ScanOptions } from "../src/fs-stats.js";
import type { DiskInfo, ScanResult } from "../src/types.js";

const MOCK_DISK: DiskInfo = {
  filesystem: "/dev/disk3s5",
  sizeBytes: 500 * 1024 ** 3,
  usedBytes: 350 * 1024 ** 3,
  availBytes: 150 * 1024 ** 3,
  usePercent: 70,
  mountedOn: "/System/Volumes/Data",
};

function makeFixtureResults(): Record<string, ScanResult> {
  return {
    "/workspace": {
      path: "/workspace",
      totalSize: 1000 * 1024,
      totalItems: 14,
      errorCount: 0,
      durationMs: 10,
      entries: [
        {
          name: "assets",
          path: "/workspace/assets",
          size: 650 * 1024,
          isDirectory: true,
          itemCount: 9,
          errorCount: 0,
        },
        {
          name: "src",
          path: "/workspace/src",
          size: 250 * 1024,
          isDirectory: true,
          itemCount: 4,
          errorCount: 0,
        },
        {
          name: "README.md",
          path: "/workspace/README.md",
          size: 100 * 1024,
          isDirectory: false,
          itemCount: 1,
          errorCount: 0,
        },
      ],
    },
    "/workspace/assets": {
      path: "/workspace/assets",
      totalSize: 650 * 1024,
      totalItems: 2,
      errorCount: 0,
      durationMs: 5,
      entries: [
        {
          name: "banner.png",
          path: "/workspace/assets/banner.png",
          size: 450 * 1024,
          isDirectory: false,
          itemCount: 1,
          errorCount: 0,
        },
        {
          name: "icons",
          path: "/workspace/assets/icons",
          size: 200 * 1024,
          isDirectory: true,
          itemCount: 1,
          errorCount: 0,
        },
      ],
    },
  };
}

describe("df-viz OpenTUI App", () => {
  test("shows cute ASCII loader during scan, renders df -h + treemap, navigates, enters folder, and switches to list", async () => {
    const fixtures = makeFixtureResults();
    let releaseFirstScan: (() => void) | null = null;
    const scannedPaths: string[] = [];

    const scanDir = async (path: string, options?: ScanOptions): Promise<ScanResult> => {
      scannedPaths.push(path);
      options?.onProgress?.({
        currentPath: path,
        scannedEntries: 12,
        scannedDirs: 3,
        totalBytes: 512 * 1024,
        errors: 0,
      });

      if (scannedPaths.length === 1) {
        await new Promise<void>((resolveWait) => {
          releaseFirstScan = resolveWait;
        });
      }

      return fixtures[path] ?? {
        path,
        entries: [],
        totalSize: 0,
        totalItems: 0,
        errorCount: 0,
        durationMs: 1,
      };
    };

    let quitCalled = false;
    const setup = await testRender(
      <App
        initialPath="/workspace"
        scanDir={scanDir}
        fetchDiskInfo={async () => MOCK_DISK}
        onQuit={() => {
          quitCalled = true;
        }}
      />,
      { width: 100, height: 28 },
    );

    try {
      // 1. Verify cute ASCII loading animation appears while scan is in progress.
      await act(async () => {
        await setup.renderOnce();
      });
      const loadingFrame = setup.captureCharFrame();
      expect(loadingFrame).toContain("/\\_/\\");
      expect(loadingFrame).toContain("Dirs: 3");

      // Release initial scan and wait for treemap + df -h header.
      await act(async () => {
        releaseFirstScan!();
        await Promise.resolve();
      });
      await setup.renderOnce();
      const treemapFrame = setup.captureCharFrame();
      expect(treemapFrame).toContain("Filesystem");
      expect(treemapFrame).toContain("500G");
      expect(treemapFrame).toContain("70%");
      expect(treemapFrame).toContain("assets/");
      expect(treemapFrame).toContain("src/");

      // 2. Navigate with arrow key in treemap and verify selection changes.
      await act(async () => {
        setup.mockInput.pressArrow("right");
      });
      await setup.renderOnce();
      const movedFrame = setup.captureCharFrame();
      expect(movedFrame).toContain("Selected: src/");

      // Move back left onto assets/ and press Enter to open folder and recalculate.
      await act(async () => {
        setup.mockInput.pressArrow("left");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain("Selected: assets/");

      await act(async () => {
        setup.mockInput.pressEnter();
        await Promise.resolve();
      });
      await setup.renderOnce();
      const enteredFrame = setup.captureCharFrame();
      expect(enteredFrame).toContain("/workspace/assets");
      expect(enteredFrame).toContain("banner.png");
      expect(scannedPaths).toEqual(["/workspace", "/workspace/assets"]);

      // 3. Switch to List view via Tab, verify list layout, and go up via parent entry.
      await act(async () => {
        setup.mockInput.pressTab();
      });
      await setup.renderOnce();
      const listFrame = setup.captureCharFrame();
      expect(listFrame).toContain("../ (parent directory)");
      expect(listFrame).toContain("Size");
      expect(listFrame).toContain("Usage");
      expect(listFrame).toContain("banner.png");

      // Move up to "../ (parent directory)" and press Enter to return to /workspace from session cache.
      await act(async () => {
        setup.mockInput.pressArrow("up");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain("Selected: ../");

      await act(async () => {
        setup.mockInput.pressEnter();
        await Promise.resolve();
      });
      await setup.renderOnce();
      const backFrame = setup.captureCharFrame();
      expect(backFrame).toContain("README.md");
      // Going back up reuses the cached scan instead of rescanning /workspace.
      expect(scannedPaths).toEqual(["/workspace", "/workspace/assets"]);

      // Explicit refresh ('r') bypasses cache and rescans /workspace.
      await act(async () => {
        setup.mockInput.pressKey("r");
        await Promise.resolve();
      });
      await setup.renderOnce();
      expect(scannedPaths).toEqual(["/workspace", "/workspace/assets", "/workspace"]);

      // 4. Quit via 'q'.
      await act(async () => {
        setup.mockInput.pressKey("q");
      });
      expect(quitCalled).toBe(true);
    } finally {
      await setup.dispose();
    }
  });

  test("keeps loading popup dimensions constant as paths and progress counters change", async () => {
    let emitProgress: ((p: {
      currentPath: string;
      scannedEntries: number;
      scannedDirs: number;
      totalBytes: number;
      errors: number;
    }) => void) | null = null;
    let releaseScan: (() => void) | null = null;

    const scanDir = async (_path: string, options?: ScanOptions): Promise<ScanResult> => {
      emitProgress = options?.onProgress ?? null;
      await new Promise<void>((resolveWait) => {
        releaseScan = resolveWait;
      });
      return { path: "/a", entries: [], totalSize: 0, totalItems: 0, errorCount: 0, durationMs: 1 };
    };

    const getPopupBoxBounds = (frame: string) => {
      const lines = frame.split("\n");
      // Skip the top DiskHeader rounded box (row 0) and locate the loader popup rounded box.
      const topRow = lines.findIndex((line, idx) => idx > 4 && line.includes("╭") && line.includes("╮"));
      const bottomRow = lines.findIndex((line, idx) => idx > topRow && line.includes("╰") && line.includes("╯"));
      const topLine = lines[topRow] ?? "";
      return {
        topRow,
        bottomRow,
        leftCol: topLine.indexOf("╭"),
        rightCol: topLine.indexOf("╮"),
      };
    };

    const setup = await testRender(
      <App initialPath="/a" scanDir={scanDir} fetchDiskInfo={async () => MOCK_DISK} />,
      { width: 100, height: 28 },
    );

    try {
      await act(async () => {
        emitProgress?.({
          currentPath: "/a",
          scannedEntries: 1,
          scannedDirs: 1,
          totalBytes: 10,
          errors: 0,
        });
      });
      await setup.renderOnce();
      const shortBounds = getPopupBoxBounds(setup.captureCharFrame());
      expect(shortBounds.topRow).toBeGreaterThan(4);
      expect(shortBounds.rightCol - shortBounds.leftCol).toBeGreaterThan(30);

      await act(async () => {
        emitProgress?.({
          currentPath:
            "/a/very/deeply/nested/directory/structure/with/an/extremely/long/name/that/exceeds/the/popup/width",
          scannedEntries: 987654,
          scannedDirs: 12345,
          totalBytes: 42 * 1024 ** 3,
          errors: 0,
        });
      });
      await setup.renderOnce();
      const longBounds = getPopupBoxBounds(setup.captureCharFrame());

      expect(longBounds).toEqual(shortBounds);

      await act(async () => {
        releaseScan?.();
        await Promise.resolve();
      });
    } finally {
      await setup.dispose();
    }
  });

  test("drills down via subtree cache and supports filter, sort, hidden toggle, copy, open, and trash confirmation", async () => {
    const fixtures = makeFixtureResults();
    const rootWithSubtrees: ScanResult = {
      ...fixtures["/workspace"],
      entries: [
        ...fixtures["/workspace"].entries,
        {
          name: ".env",
          path: "/workspace/.env",
          size: 50 * 1024,
          isDirectory: false,
          itemCount: 1,
          errorCount: 0,
        },
      ],
      totalSize: 1050 * 1024,
      subtrees: new Map([["/workspace/assets", fixtures["/workspace/assets"]]]),
    };

    const scannedPaths: string[] = [];
    const copied: string[] = [];
    const opened: { path: string; isDir: boolean }[] = [];
    const trashed: string[] = [];

    const setup = await testRender(
      <App
        initialPath="/workspace"
        initialView="list"
        oneFileSystem
        scanDir={async (path) => {
          scannedPaths.push(path);
          return path === "/workspace" ? rootWithSubtrees : fixtures[path];
        }}
        fetchDiskInfo={async () => MOCK_DISK}
        onCopyPath={async (p) => {
          copied.push(p);
        }}
        onOpenPath={async (p, isDir) => {
          opened.push({ path: p, isDir });
        }}
        onTrashPath={async (p) => {
          trashed.push(p);
        }}
      />,
      { width: 100, height: 28 },
    );

    try {
      await act(async () => {
        await Promise.resolve();
      });
      await setup.renderOnce();
      const initialFrame = setup.captureCharFrame();
      expect(initialFrame).toContain("1fs");
      expect(initialFrame).toContain(".env");

      // Toggle hidden files off with '.' and back on.
      await act(async () => {
        setup.mockInput.pressKey(".");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).not.toContain(".env");
      expect(setup.captureCharFrame()).toContain("no-hidden");

      await act(async () => {
        setup.mockInput.pressKey(".");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain(".env");

      // Cycle sort mode with 's'.
      await act(async () => {
        setup.mockInput.pressKey("s");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain("sort:name");

      // Filter with '/' -> type 'read' -> Enter -> Esc to clear.
      await act(async () => {
        setup.mockInput.pressKey("/");
        await setup.mockInput.typeText("read");
        setup.mockInput.pressEnter();
      });
      await setup.renderOnce();
      const filteredFrame = setup.captureCharFrame();
      expect(filteredFrame).toContain("README.md");
      expect(filteredFrame).not.toContain("assets/");

      // Copy path ('y') and open ('o') on README.md.
      await act(async () => {
        setup.mockInput.pressKey("y");
        setup.mockInput.pressKey("o");
        await Promise.resolve();
      });
      expect(copied).toEqual(["/workspace/README.md"]);
      expect(opened).toEqual([{ path: "/workspace/README.md", isDir: false }]);

      // Trash ('d') -> cancel ('n') -> trash ('d') -> confirm ('y').
      await act(async () => {
        setup.mockInput.pressKey("d");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain("Move to Trash?");

      await act(async () => {
        setup.mockInput.pressKey("n");
      });
      await setup.renderOnce();
      expect(trashed).toEqual([]);

      await act(async () => {
        setup.mockInput.pressKey("d");
      });
      await setup.renderOnce();
      await act(async () => {
        setup.mockInput.pressKey("y");
        await Promise.resolve();
      });
      await setup.renderOnce();
      expect(trashed).toEqual(["/workspace/README.md"]);

      // Clear filter ('Esc'), then reset sort to size, and drill into assets/ using subtree cache.
      await act(async () => {
        setup.mockInput.pressEscape();
        await new Promise((r) => setTimeout(r, 35));
      });
      await act(async () => {
        setup.mockInput.pressKey("s"); // items
        setup.mockInput.pressKey("s"); // size
      });
      await setup.renderOnce();

      // Index 1 in list is assets/ (largest entry); Enter opens it directly from subtree cache.
      await act(async () => {
        setup.mockInput.pressKey("HOME");
        setup.mockInput.pressArrow("down");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain("Selected: assets/");

      await act(async () => {
        setup.mockInput.pressEnter();
        await Promise.resolve();
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain("banner.png");
      // Never rescanned /workspace/assets because initial scan populated its subtree cache!
      expect(scannedPaths).toEqual(["/workspace"]);
    } finally {
      await setup.dispose();
    }
  });

  test("defaults to actual disk usage and toggles instantly to logical size via 'a' without rescanning", async () => {
    const scanResult: ScanResult = {
      path: "/vm",
      totalSize: 100 * 1024,
      totalLogicalSize: 10 * 1024 * 1024 + 50 * 1024,
      totalItems: 2,
      errorCount: 0,
      durationMs: 4,
      entries: [
        {
          name: "dense.bin",
          path: "/vm/dense.bin",
          size: 100 * 1024,
          logicalSize: 50 * 1024,
          isDirectory: false,
          itemCount: 1,
          errorCount: 0,
        },
        {
          name: "sparse.img",
          path: "/vm/sparse.img",
          size: 0,
          logicalSize: 10 * 1024 * 1024,
          isDirectory: false,
          itemCount: 1,
          errorCount: 0,
        },
      ],
    };

    let scanCount = 0;
    const setup = await testRender(
      <App
        initialPath="/vm"
        initialView="list"
        scanDir={async () => {
          scanCount++;
          return scanResult;
        }}
        fetchDiskInfo={async () => MOCK_DISK}
      />,
      { width: 110, height: 24 },
    );

    try {
      await act(async () => {
        await Promise.resolve();
      });
      await setup.renderOnce();
      const actualFrame = setup.captureCharFrame();
      expect(actualFrame).toContain("Disk");
      expect(actualFrame).not.toContain("[logical]");
      expect(actualFrame).toContain("100K (2 items)");
      expect(actualFrame).toContain("logical: 50.0K");
      expect(actualFrame.indexOf("dense.bin")).toBeLessThan(actualFrame.indexOf("sparse.img"));

      // Press 'a' to switch to logical (apparent) size without rescanning.
      await act(async () => {
        setup.mockInput.pressKey("a");
      });
      await setup.renderOnce();
      const logicalFrame = setup.captureCharFrame();
      expect(logicalFrame).toContain("[logical]");
      expect(logicalFrame).toContain("Logical");
      expect(logicalFrame).toContain("10.0M (2 items)");
      expect(logicalFrame.indexOf("sparse.img")).toBeLessThan(logicalFrame.indexOf("dense.bin"));
      expect(scanCount).toBe(1);

      // Move cursor to clear the status message and verify the counterpart disk size appears.
      await act(async () => {
        setup.mockInput.pressArrow("down");
        setup.mockInput.pressArrow("up");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain("disk: 0B");

      // Press 'a' again to return to actual disk usage.
      await act(async () => {
        setup.mockInput.pressKey("a");
      });
      await setup.renderOnce();
      const backToActualFrame = setup.captureCharFrame();
      expect(backToActualFrame).not.toContain("[logical]");
      expect(backToActualFrame).toContain("Disk");
      expect(backToActualFrame).toContain("100K (2 items)");
      expect(scanCount).toBe(1);
    } finally {
      await setup.dispose();
    }
  });
});
