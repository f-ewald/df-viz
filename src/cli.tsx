#!/usr/bin/env bun
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { statSync } from "node:fs";
import { resolve } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { App } from "./app.js";
import type { SizeMode, ViewMode } from "./types.js";

const VERSION = pkg.version;

const HELP_TEXT = `df-viz v${VERSION} — Interactive terminal disk usage visualizer (OpenTUI)

Usage:
  df-viz [path] [options]

Options:
  -t, --treemap          Start in treemap view (default)
  -l, --list             Start in list-by-size view
  -a, --apparent-size    Show logical (apparent) file size instead of actual disk usage
      --logical          Alias for --apparent-size
      --actual           Show actual disk usage (default)
  -x, --one-file-system  Stay on the same filesystem (skip other mounts)
  -h, --help             Show this help message
  -v, --version          Show version

Controls:
  Arrow keys             Navigate tiles or list items
  Enter                  Open selected folder
  Backspace / u          Go to parent directory
  Tab / v / 1 / 2        Switch between Treemap and List views
  /                      Filter entries by name (Esc to clear)
  s                      Cycle sort mode (size / name / items)
  a                      Toggle size mode (actual disk usage / logical size)
  .                      Toggle hidden files (dotfiles)
  y                      Copy selected path to clipboard
  o                      Open/reveal selected item in file manager
  d                      Move selected item to Trash (with confirmation)
  r                      Refresh current directory
  Esc                    Cancel active scan or clear filter
  q / Ctrl+C             Quit
`;

interface ParsedArgs {
  targetPath: string;
  initialView: ViewMode;
  initialSizeMode: SizeMode;
  oneFileSystem: boolean;
  showHelp: boolean;
  showVersion: boolean;
}

/**
 * Parse command-line arguments into target path and startup flags.
 */
export function parseCliArgs(argv: string[]): ParsedArgs {
  let targetPath = process.cwd();
  let initialView: ViewMode = "treemap";
  let initialSizeMode: SizeMode = "actual";
  let oneFileSystem = false;
  let showHelp = false;
  let showVersion = false;

  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") {
      showHelp = true;
    } else if (arg === "-v" || arg === "--version") {
      showVersion = true;
    } else if (arg === "-l" || arg === "--list") {
      initialView = "list";
    } else if (arg === "-t" || arg === "--treemap") {
      initialView = "treemap";
    } else if (arg === "-a" || arg === "--apparent-size" || arg === "--logical") {
      initialSizeMode = "logical";
    } else if (arg === "--actual") {
      initialSizeMode = "actual";
    } else if (arg === "-x" || arg === "--one-file-system") {
      oneFileSystem = true;
    } else if (!arg.startsWith("-")) {
      targetPath = resolve(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return { targetPath, initialView, initialSizeMode, oneFileSystem, showHelp, showVersion };
}

async function main(): Promise<void> {
  let parsed: ParsedArgs;
  try {
    parsed = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error("Run `df-viz --help` for usage.");
    process.exit(1);
  }

  if (parsed.showHelp) {
    console.log(HELP_TEXT);
    return;
  }

  if (parsed.showVersion) {
    console.log(`df-viz ${VERSION}`);
    return;
  }

  try {
    const stats = statSync(parsed.targetPath);
    if (!stats.isDirectory()) {
      console.error(`Error: "${parsed.targetPath}" is not a directory.`);
      process.exit(1);
    }
  } catch {
    console.error(`Error: "${parsed.targetPath}" does not exist or cannot be accessed.`);
    process.exit(1);
  }

  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
    useMouse: true,
  });

  const root = createRoot(renderer);
  const handleQuit = async () => {
    root.unmount();
    renderer.destroy();
    await renderer.closed;
    process.exit(0);
  };

  root.render(
    <App
      initialPath={parsed.targetPath}
      initialView={parsed.initialView}
      initialSizeMode={parsed.initialSizeMode}
      oneFileSystem={parsed.oneFileSystem}
      minLoadingMs={280}
      onQuit={() => {
        void handleQuit();
      }}
    />,
  );
}

if (import.meta.main) {
  await main();
}
