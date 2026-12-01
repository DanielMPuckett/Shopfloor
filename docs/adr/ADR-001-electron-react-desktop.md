# ADR-001: Electron + React as Desktop Runtime

## Status

Accepted

## Context

Shopfloor needs to run on Windows 10+, Linux (Ubuntu 20.04+, Fedora 36+), and macOS 12+
from a single codebase. Beyond rendering a UI, it must:

- Spawn and manage CLI subprocesses, including interactive tools that require a full PTY
  (Codex CLI, Cursor CLI).
- Manage git worktrees programmatically (create, checkout, teardown).
- Read and write files in the user's project directory.
- Allocate OS network ports and inject environment variables before subprocess execution.
- Interface with the OS keychain for credential storage.

The options considered were:

**Tauri** (Rust + WebView): Smaller install size (~10 MB), lower memory footprint. However,
Tauri's backend is Rust, which requires Rust expertise and makes integrating the Node.js
ecosystem (npm packages for `node-pty`, `keytar`, the Anthropic SDK, etc.) either impossible
or awkward. Cross-compiling for three platforms increases CI complexity.

**Web UI + background daemon**: A local HTTP server (Node.js or Go) with a browser-based
frontend. Avoids Chromium bundling but requires a separate process management story, adds
complexity to startup/shutdown sequencing, and makes distribution harder (the user has to
run a daemon, not just open an app).

**TUI (terminal UI)**: Low overhead, no Chromium. Ruled out because the visual pipeline
builder (a no-code, drag-and-drop UI with live YAML sync) cannot be reasonably implemented
in a terminal interface.

## Decision

Use **Electron** as the desktop runtime with a **React** frontend.

Electron was chosen because:

1. **Node.js is available in the main process** — `node-pty`, `better-sqlite3`, `keytar`,
   the Anthropic SDK, git operations, and all subprocess management can use Node.js directly
   without a language bridge.
2. **React ecosystem** — the visual pipeline builder requires a component-based, reactive UI
   with drag-and-drop, live YAML diffs, and a rich step editor. React's ecosystem (libraries,
   tooling, component primitives) is a good fit.
3. **PTY support** — `node-pty` runs in the Electron main process and provides full PTY
   subprocess support for Codex CLI and Cursor CLI.
4. **Established cross-platform distribution** — `electron-builder` handles packaging for
   DMG (macOS), NSIS installer (Windows), and AppImage/deb/rpm (Linux), plus auto-updater
   support across all three.
5. **Chromium DevTools** — available during development for debugging the renderer process.
6. **Team familiarity** — the Node.js and React ecosystem is well-understood by the team,
   reducing ramp-up time and onboarding friction for future contributors.

## Consequences

- **Install size**: An Electron app ships a full Chromium runtime, resulting in an install
  size of approximately 150 MB. This is significantly larger than a Tauri equivalent (~10 MB).
  For a developer tool installed once per machine, this is an acceptable tradeoff.
- **Memory footprint**: Chromium and the Node.js runtime consume more RAM than a native app.
  Developers running memory-constrained workstations may notice this.
- **Node.js available everywhere**: Because Electron bundles Node.js in the main process,
  there is no need to assume Node.js is installed on the host machine. All Node.js-based
  process management, file I/O, and SDK calls are self-contained.
- **Security boundary**: Electron's contextBridge is used to expose a narrow IPC API to the
  renderer, following Electron security best practices. The renderer does not have direct
  Node.js access.
- **Upgrade cadence**: Electron major versions must be tracked to avoid falling behind on
  Chromium and Node.js security patches. See `docs/MAINTENANCE.md` for the upgrade policy.
