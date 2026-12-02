import { readFile, writeFile } from "node:fs/promises";

export interface FormulaChecksums {
  darwinArm64: string;
  darwinX64: string;
  linuxArm64: string;
  linuxX64: string;
}

export interface FormulaParams {
  version: string;
  repo: string;
  checksums: FormulaChecksums;
}

/**
 * Parse a standard `sha256sum` / `shasum -a 256` checksums file into per-target SHA-256 digests.
 */
export function parseChecksums(content: string): FormulaChecksums {
  const byTarget = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line);
    if (!match) {
      continue;
    }
    const [, sha, filename] = match;
    if (filename.includes("darwin-arm64")) byTarget.set("darwinArm64", sha.toLowerCase());
    else if (filename.includes("darwin-x64")) byTarget.set("darwinX64", sha.toLowerCase());
    else if (filename.includes("linux-arm64")) byTarget.set("linuxArm64", sha.toLowerCase());
    else if (filename.includes("linux-x64")) byTarget.set("linuxX64", sha.toLowerCase());
  }

  const required = ["darwinArm64", "darwinX64", "linuxArm64", "linuxX64"] as const;
  for (const key of required) {
    if (!byTarget.has(key)) {
      throw new Error(`Missing SHA-256 checksum for target: ${key}`);
    }
  }

  return {
    darwinArm64: byTarget.get("darwinArm64")!,
    darwinX64: byTarget.get("darwinX64")!,
    linuxArm64: byTarget.get("linuxArm64")!,
    linuxX64: byTarget.get("linuxX64")!,
  };
}

/**
 * Generate a multi-platform Homebrew Ruby formula (`Formula/df-viz.rb`) pointing to
 * prebuilt GitHub Release tarballs for macOS and Linux (arm64 and x64).
 */
export function renderHomebrewFormula({ version, repo, checksums }: FormulaParams): string {
  const cleanVersion = version.replace(/^v/, "");
  const tag = `v${cleanVersion}`;
  const baseUrl = `https://github.com/${repo}/releases/download/${tag}`;

  return `class DfViz < Formula
  desc "Interactive terminal disk usage visualizer (df -h + treemap + list) built with OpenTUI"
  homepage "https://github.com/${repo}"
  version "${cleanVersion}"
  license "MIT"

  on_macos do
    on_arm do
      url "${baseUrl}/df-viz-${tag}-darwin-arm64.tar.gz"
      sha256 "${checksums.darwinArm64}"
    end

    on_intel do
      url "${baseUrl}/df-viz-${tag}-darwin-x64.tar.gz"
      sha256 "${checksums.darwinX64}"
    end
  end

  on_linux do
    on_arm do
      url "${baseUrl}/df-viz-${tag}-linux-arm64.tar.gz"
      sha256 "${checksums.linuxArm64}"
    end

    on_intel do
      url "${baseUrl}/df-viz-${tag}-linux-x64.tar.gz"
      sha256 "${checksums.linuxX64}"
    end
  end

  def install
    bin.install "df-viz"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/df-viz --version")
  end
end
`;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let version = "";
  let repo = "f-ewald/df-viz";
  let checksumsPath = "";
  let outputPath = "";

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--version") version = args[++i] ?? "";
    else if (arg === "--repo") repo = args[++i] ?? "";
    else if (arg === "--checksums") checksumsPath = args[++i] ?? "";
    else if (arg === "--out") outputPath = args[++i] ?? "";
    else throw new Error(`Unknown option: ${arg}`);
  }

  if (!version || !checksumsPath) {
    throw new Error(
      "Usage: bun run scripts/generate-homebrew-formula.ts --version <vX.Y.Z> --checksums <file> [--repo owner/repo] [--out Formula/df-viz.rb]",
    );
  }

  const content = await readFile(checksumsPath, "utf8");
  const checksums = parseChecksums(content);
  const formula = renderHomebrewFormula({ version, repo, checksums });

  if (outputPath) {
    await writeFile(outputPath, formula, "utf8");
  } else {
    process.stdout.write(formula);
  }
}

if (import.meta.main) {
  await main();
}
