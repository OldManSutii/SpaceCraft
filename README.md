# Space Craft Toolbox

A desktop app (Electron + React + TypeScript) consolidating three previously-separate
browser tools for the game SpaceCraft:

- **Base Planner** — grid-based base-building layout editor
- **Crafting Calculator** — recipe database + crafting-plan aggregator
- **Corp Requests** — weekly/repeatable contract tracker across 5 locations

The original standalone HTML tools live under `legacy/` for reference. See
`docs/TOOLS-HANDOVER.md` for the full background on how these tools work and why
various design decisions were made.

## Running it

```sh
npm install
npm run dev
```

This starts Electron with hot-reload. On first run it seeds each tool's data file
under your OS's app-data directory (e.g. `~/.config/space-craft-toolbox/spacecraft-data/`
on Linux) — see `src/main/store.ts`.

## Other commands

```sh
npm run typecheck   # tsc, no emit
npm run test         # vitest
npm run build        # production build to out/
```

## Packaging a distributable installer

```sh
npm run package:linux   # AppImage + .deb
npm run package:mac     # .dmg (must run on macOS)
npm run package:win     # NSIS .exe installer
npm run package:unpack  # unpacked app dir only, no installer — useful for a quick local test
```

These use `electron-builder.yml` (app id, icons under `build/`, per-platform target
config). Output lands in `dist/`.

**This could not be run to completion in the sandbox this was built in** — the same
egress restriction that blocked launching Electron directly (`npm run dev`) also
blocks electron-builder's own Electron download
(`github.com/electron/electron/releases/download/...`, confirmed via a request
trace: the download gets an HTTP 403, which electron-builder's progress bar
misleadingly reports as 100% complete before the status check throws). This isn't
specific to one platform target — every `package:*` command needs to fetch the
matching platform's Electron binary from that same host, so all three hit the same
wall. The config itself (icons, app id, per-platform targets) is done and should
work as-is once run somewhere with access to that host — that's the one thing that
needs a real run to confirm, alongside `npm run dev` above.

## Notes for whoever picks this up next

- **This was built in a sandboxed session that could not launch real Electron**
  (GitHub release downloads and the base planner's original icon CDN were both
  blocked by the environment's egress policy). Everything was verified instead via
  `npm run typecheck`, `npm run test`, `npm run build`, and a Chromium-based smoke
  harness that mocks the `window.store` preload API. **Please do a real `npm run dev`
  pass before trusting this in anger** — that's the one thing that genuinely
  couldn't be checked here.
- All building icons for the Base Planner are bundled locally (`src/renderer/src/features/basePlanner/assets/icons/`,
  decoded from the legacy file's embedded base64 data) — the app works fully offline.
- The cross-tool hand-off (Base Planner / Corp Requests → Crafting Calculator) is a
  direct in-memory call (`src/renderer/src/store/appShell.ts`) rather than the old
  base64-URL-param/popup mechanism.
- Each tool's state persists to its own JSON file via the main process
  (`src/main/store.ts`) instead of `localStorage`.
- Corp Requests has an "Import from screenshot" flow (`src/main/ocr.ts`,
  `src/renderer/src/features/corpRequests/{importParsing.ts,components/ImportRequestsModal.tsx}`)
  that OCRs screenshots of in-game request cards entirely offline via `tesseract.js`,
  running in the **main process** (not a renderer Web Worker — avoids both a CDN
  fetch of the trained-data/wasm core and `file://` fetch/CORS uncertainty in a
  packaged build) using the locally-bundled `@tesseract.js-data/eng` package as
  its language data. Parsed cards go through a review step (editable fields,
  Weekly/Repeatable toggle — the screenshot itself doesn't indicate which) before
  import; duplicate detection matches on repeatable+level+items only, deliberately
  ignoring title text, since the game's own UI isn't internally consistent about it
  (see the comment above `requestSignature` in `importParsing.ts`).
