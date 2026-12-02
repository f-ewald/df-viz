import { dirname } from "node:path";

async function runCommand(cmd: string[], stdinText?: string): Promise<boolean> {
  try {
    const proc = Bun.spawn(cmd, {
      stdin: stdinText !== undefined ? "pipe" : "ignore",
      stdout: "ignore",
      stderr: "ignore",
    });
    if (stdinText !== undefined && proc.stdin) {
      proc.stdin.write(stdinText);
      proc.stdin.end();
    }
    return (await proc.exited) === 0;
  } catch {
    return false;
  }
}

/**
 * Copy text to the system clipboard (macOS `pbcopy`, Linux `wl-copy`/`xclip`/`xsel`).
 */
export async function copyToClipboard(text: string): Promise<void> {
  const candidates: string[][] =
    process.platform === "darwin"
      ? [["pbcopy"]]
      : [
          ["wl-copy"],
          ["xclip", "-selection", "clipboard"],
          ["xsel", "--clipboard", "--input"],
        ];

  for (const cmd of candidates) {
    if (await runCommand(cmd, text)) {
      return;
    }
  }
  throw new Error("No supported clipboard utility found");
}

/**
 * Open a directory in the system file manager, or reveal a file in its parent folder.
 */
export async function openInFileManager(targetPath: string, isDirectory: boolean): Promise<void> {
  const cmd =
    process.platform === "darwin"
      ? isDirectory
        ? ["open", targetPath]
        : ["open", "-R", targetPath]
      : ["xdg-open", isDirectory ? targetPath : dirname(targetPath)];

  if (!(await runCommand(cmd))) {
    throw new Error(`Failed to open "${targetPath}"`);
  }
}

/**
 * Move a file or directory to the system Trash (recoverable; never permanently unlinks).
 */
export async function trashPath(targetPath: string): Promise<void> {
  const candidates: string[][] =
    process.platform === "darwin"
      ? [
          ["/usr/bin/trash", targetPath],
          [
            "osascript",
            "-e",
            `tell application "Finder" to delete POSIX file ${JSON.stringify(targetPath)}`,
          ],
        ]
      : [
          ["gio", "trash", targetPath],
          ["trash-put", targetPath],
        ];

  for (const cmd of candidates) {
    if (await runCommand(cmd)) {
      return;
    }
  }
  throw new Error("Unable to move item to Trash");
}
