# df-viz

Interactive terminal disk usage visualizer built with [OpenTUI](https://github.com/anomalyco/opentui) and Bun. Combines a `df -h` filesystem capacity header with switchable **Treemap** and **List-by-size** views, fast subtree caching, and an animated ASCII kitty loader.

## Features

- **`df -h` volume header** — Filesystem, Size, Used, Avail, color-coded capacity bar, and mount point.
- **Squarified Treemap & List views** — Switch seamlessly with `Tab`, `v`, `1`, or `2`.
- **Instant session & subtree caching** — Scanning a folder caches every nested subdirectory in memory so both drilling down and going back up are instant (`r` forces a fresh scan).
- **Cute ASCII loader** — Fixed-size animated kitty popup with live directory, item, and byte telemetry while scanning.
- **Actual disk usage by default** — Displays allocated on-disk blocks (`st_blocks * 512`) so sparse, compressed, and small files reflect real consumption; press `a` anytime (or pass `-a` / `--apparent-size` / `--logical`) to switch instantly to logical file sizes without rescanning.
- **Quick actions** — Live name filter (`/`), sort cycling (`s`), size mode toggle (`a`), dotfiles toggle (`.`), copy path (`y`), open/reveal in Finder or file manager (`o`), and Trash with confirmation (`d`).
- **Same-filesystem guard** — Pass `-x` / `--one-file-system` to stay on the current mount point.

## Installation

### Homebrew (macOS & Linux)

```bash
brew tap f-ewald/tap
brew install df-viz
```

Or in one command:

```bash
brew install f-ewald/tap/df-viz
```

### Prebuilt binaries

Download the tarball for your platform (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`) from [GitHub Releases](https://github.com/f-ewald/df-viz/releases).

### From source (Bun >= 1.3.14)

```bash
bun install
bun start
# Or build a standalone executable:
bun run build
./dist/df-viz
```

## Usage

```bash
df-viz [path] [options]
```

Options:
- `-t, --treemap` — Start in treemap view (default)
- `-l, --list` — Start in list-by-size view
- `-a, --apparent-size` / `--logical` — Show logical (apparent) file size instead of actual disk usage
- `--actual` — Show actual disk usage (default)
- `-x, --one-file-system` — Stay on the same filesystem (skip other mounts)
- `-h, --help` — Show help
- `-v, --version` — Show version

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Arrow keys` / `hjkl` | Navigate treemap tiles spatially or move through list rows |
| `Enter` | Open selected folder |
| `Backspace` / `u` | Go to parent directory |
| `Tab` / `v` / `1` / `2` | Switch between Treemap and List views |
| `/` | Filter entries by name (`Enter` apply, `Esc` clear) |
| `s` | Cycle sort order (`size` -> `name` -> `items`) |
| `a` | Toggle between actual disk usage (default) and logical (apparent) file size |
| `.` | Toggle hidden files (dotfiles) |
| `y` | Copy selected path to clipboard |
| `o` | Open folder / reveal file in Finder or file manager |
| `d` | Move selected item to Trash (with confirmation) |
| `r` | Refresh current directory (bypass cache) |
| `Esc` | Cancel active scan or clear active filter |
| `q` / `Ctrl+C` | Quit |

## Publishing & Releasing (Maintainer Setup)

1. **Create two GitHub repositories** under `f-ewald`:
   - `f-ewald/df-viz` (this codebase)
   - `f-ewald/homebrew-tap` (empty public repo with a `main` branch; Homebrew resolves `f-ewald/tap` to `f-ewald/homebrew-tap`)
2. **Add a repository secret** in `f-ewald/df-viz` -> *Settings -> Secrets and variables -> Actions*:
   - Name: `HOMEBREW_TAP_TOKEN`
   - Value: a fine-grained Personal Access Token scoped to `f-ewald/homebrew-tap` with **Contents: Read and write** permission.
3. **Publish a release**:
   - Bump `"version"` in `package.json` (e.g. `"0.1.0"`).
   - Commit, tag `v0.1.0`, and push:
     ```bash
     git tag v0.1.0
     git push origin main --tags
     ```
   - GitHub Actions (`.github/workflows/release.yml`) will verify tests, compile native binaries for macOS (arm64/x64) and Linux (x64/arm64), publish the GitHub Release with `checksums.txt` and `df-viz.rb`, and automatically push `Formula/df-viz.rb` to `f-ewald/homebrew-tap`.

## License

[MIT](./LICENSE)
