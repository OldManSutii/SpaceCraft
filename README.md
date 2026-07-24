# Space Craft Toolbox

A desktop app (Electron + React + TypeScript) consolidating three previously-separate
browser tools for the game SpaceCraft:

- **Base Planner** — grid-based base-building layout editor
<img width="1845" height="1366" alt="Screenshot 2026-07-20 143541" src="https://github.com/user-attachments/assets/eb8cdbe9-b154-42d3-934a-07c192557728" />


- **Crafting Calculator** — recipe database + crafting-plan aggregator
<img width="1845" height="1366" alt="Screenshot 2026-07-20 143710" src="https://github.com/user-attachments/assets/1fb5be43-029d-484d-8fba-219b2359dc24" />


- **Corp Requests** — weekly/repeatable contract tracker across 5 locations
<img width="1845" height="1366" alt="Screenshot 2026-07-20 143716" src="https://github.com/user-attachments/assets/7d2b8fd0-8be4-40c8-b4b0-90707b346dbb" />


The original standalone HTML tools live under `legacy/` for reference. See
`docs/TOOLS-HANDOVER.md` for the full background on how these tools work and why
various design decisions were made. See `docs/V2-ROADMAP.md` for the planned
v2.0 feature roadmap (Ship Planner, base-building rework, blueprint ownership,
OCR improvements, and a screen-capture overlay tool).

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
