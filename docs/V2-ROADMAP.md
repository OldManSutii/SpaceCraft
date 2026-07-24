# SpaceCraft Toolbox v2.0 — Roadmap & Implementation Plan

## Context

SpaceCraft Toolbox is an Electron + React 19 + TypeScript desktop app consolidating
companion tools for the game SpaceCraft. It currently ships 3 tools as tabs — Base
Planner, Crafting Calculator, Corp Requests — each a self-contained feature module
under `src/renderer/src/features/<name>/`, backed by Zustand stores persisted to
per-tool JSON files (via IPC to the Electron main process), fully offline, no
backend/database. v2.0 adds a 4th tool (Ship Planner), reworks Base Building, wires
new cross-tool data flow (base→crafting sync, blueprint ownership), improves Corp
Requests' OCR, and adds a stretch-goal live overlay tool. This work needs a
dedicated branch since it touches shared data files (`items.json`) and core logic
(`dataAccess.ts`, `craftLogic.ts`) used across multiple tools simultaneously.

Confirmed decisions from the user:
- **Ship Planner data**: reuse Crafting Calculator's existing item/cost data for
  build costs; pull part *stats* from the original SpaceCraft Google Sheet this
  toolbox grew out of; scrape/verify anything additional from game files or wiki
  if a usable source exists.
- **Machine recipe/output-per-hour**: generalize beyond Assembler to cover all
  crafting machines (Factory, Chemical Factory, Crystallizer, etc.), driven by
  Crafting Calculator's existing `Recipe` data.
- **Corp Requests OCR**: stay fully offline — improve the existing Tesseract
  pipeline rather than adding a cloud vision API.
- **Overlay tool**: OCR/screen-capture only. Direct game-memory reading is
  explicitly out of scope (real ToS/anti-cheat/ban risk) and not designed here.

## Architecture conventions to follow (already established in the codebase)

- Feature module = `features/<name>/{types.ts, store.ts, data/, components/, pure-logic.ts, __tests__/}` + `views/<Tool>View.tsx` composition root.
- New persisted state → new Zustand store (`persist` + shared Electron-file adapter `store/persist.ts`) + new entry in `src/main/store.ts`'s `STORE_FILES` map.
- Cross-tool data flow today = one pattern only: one-shot `pendingHandoff` in `src/renderer/src/store/appShell.ts`. New flows should reuse this or be justified.
- Toolbox registration = `TABS` array in `App.tsx` + `TabId` union in `appShell.ts`.
- No CI/CD exists (`.github/workflows` absent) — clean slate for branching.

## Data-cleanup prerequisite (do first)

`craftingCalculator/data/items.json` has `Recipe.machine` values that don't line
up 1:1 with `basePlanner/data/buildings.json` building names:
- `"Factory Factory"` — almost certainly a typo for `"Factory"`. Fix in `items.json`.
- `"Seed Extractor"` — no matching building exists at all. Decide: add the building
  to `buildings.json`, or add it to an explicit alias/skip table so the sync logic
  in item 3 doesn't silently drop it.

This blocks items 2 and 3 from producing correct numbers, so resolve it before
building the name-based joins those items need.

---

## Item 1 — Ship Planner (4th toolbox tab)

**Approach**: greenfield feature module mirroring Crafting Calculator's
multi-plan registry pattern (named "builds"), since ship builds are closer to
crafting plans than to Base Planner's single-active-layout grid.

**Data sourcing** (per confirmed decision):
1. Build costs: reference `craftingCalculator`'s `ITEMS`/`RAW_INFO` via the same
   shared read-only accessor pattern introduced in item 2 (see below) — don't
   duplicate cost data into a new file.
2. Part stats: import from the user's original SpaceCraft Google Sheet. This
   needs a one-time data-import pass (export/read the sheet, map columns into
   `data/parts.json`) — get sheet access/export from the user when implementation
   starts.
3. Gaps/verification: scrape game files or wiki only if a usable source is
   confirmed to exist; treat as supplementary, not a blocker.

**Data model**:
- `PartDef` (static, `data/parts.json`): `{ key, name, category (Hull/Engine/Weapon/Reactor/Utility/...), slotType, provides: Record<stat, number>, costItems: Record<itemName, number> }` — `costItems` keys reference `craftingCalculator` item names.
- `SlotRequirement` (static, `data/operabilityRules.json`): what makes a ship "operable" — `{ slotType, min: number, statTargets?: Record<stat, number> }`.
- `ShipBuild`: `{ id, name, manualParts: Record<slotType, string[]>, generatedParts: Record<slotType, string[]> }`.
- `ShipPlannerState`: `{ activeBuildId, builds: Record<string, ShipBuild> }` (registry shape, like `PlansRegistry`).
- `shipLogic.ts` (pure, unit-tested): given `manualParts` + `SlotRequirement[]`, compute unfilled slots and auto-select a default/cheapest part per gap to reach "operable" — same spirit as `bestRecipeIndex()`.

**Files**: new `features/shipPlanner/{types.ts, store.ts, shipLogic.ts, data/{parts.json, operabilityRules.json, index.ts}, components/*, __tests__/shipLogic.test.ts}`, new `views/ShipPlannerView.tsx`. Modify `App.tsx` (tab), `store/appShell.ts` (`TabId`), `src/main/store.ts` (`STORE_FILES.shipPlanner`).

**Open decision**: binary operable/not-operable vs. graded completeness — default binary (simplest, matches "generate remaining parts" framing).

---

## Item 2 — Base Building rework

### 2a. Recipe designation + real output/hr, generalized to all crafting machines

**Approach**: introduce one shared, read-only reference-data boundary between
`basePlanner` and `craftingCalculator` (the first time these two features share
data beyond the one-shot handoff): new `src/renderer/src/data/machineRecipes.ts`,
importing only from `craftingCalculator/data`'s public `index.ts` (never reaching
into its `store.ts`/`craftLogic.ts` internals). Exposes `recipesForMachine(name)`
and `bestOutputPerHour(name)`. `basePlanner` imports from this shared module, not
from `craftingCalculator` directly.

Extend `BuildingDef.config` with a new kind, `RecipeConfig { type: 'recipe', field, default }`, resolved dynamically against `machineRecipes` (unlike Smelter's static `VariantConfig`). Apply this to every machine building with matching recipes in Crafting Calculator (Assembler, Factory, Chemical Factory, Crystallizer, Bottling Plant, etc.), not just Assembler. UI: extend the existing per-instance settings panel (already used for Smelter's variant dropdown) with a recipe picker + computed output/hr wherever `config.type === 'recipe'`.

**Files**: new `src/renderer/src/data/machineRecipes.ts` + test. Modify `basePlanner/types.ts` (config kind), `layoutLogic.ts` (output display), `data/buildings.json` (add `config` to each applicable machine), `components/` (settings panel). Data fix: `craftingCalculator/data/items.json` (`"Factory Factory"` → `"Factory"`).

**Open decision**: single recipe per placed instance (matches Smelter's one-variant pattern) vs. multiple simultaneous — default single.

### 2b. Combined output view across bases + "feeds into" linkage

**Approach**: minimal, explicit, user-declared graph — no automatic inference exists or is feasible today.

**Data model**: `LayoutLink { id, fromLayoutId, toLayoutId, note? }`, stored as `layoutLinks: LayoutLink[]` on `LayoutsState`. New `computeCombinedSummary(layouts: Layout[])` in `layoutLogic.ts` generalizing the existing single-layout `computeMaterialsTotals`/`computeSummary` to sum across many. The "feeds into" view overlays a `to` layout's material needs against a `from` layout's output/hr (from 2a) — display-layer computation, no new persisted concept beyond the link list.

**Files**: modify `basePlanner/types.ts`, `store.ts` (link CRUD), `layoutLogic.ts`. New `components/CombinedOutputView.tsx` + test.

**Open decision**: documentation/visualization only (labeled graph + combined totals) vs. true supply/demand balance calculator — default: visualization only for v2.0; true balance-matching is materially harder, defer to v2.x. Note: do **not** repurpose `activeLayoutId` (means "open in editor") for anything here — item 3's "active" tag is a separate new field.

---

## Item 3 — Auto-populate Crafting Calculator machines from active bases

**Approach**: one-shot "Sync from active bases" button in Crafting Calculator, consistent with the existing one-shot handoff pattern — not continuous auto-sync (would require a new cross-store reactive pattern unused elsewhere; defer to v2.x).

**Data model**: add `active?: boolean` to `Layout` (simple boolean, not a general tag array — nothing else needs multi-tag yet). New `summedBuildingCountsAcrossActiveLayouts(layouts)` in `layoutLogic.ts`. New sync function (in the shared boundary from 2a, or `src/renderer/src/store/machineSync.ts`) mapping building names → machine names via an explicit alias table (not raw string equality) and calling Crafting Calculator's machine-count setter.

**Prerequisite**: resolve `"Seed Extractor"`/`"Factory Factory"` per the data-cleanup step above before relying on name matching.

**Files**: modify `basePlanner/types.ts` (`active`), `store.ts` (`toggleActive`), `components/` (toggle UI in layout list/switcher). New `store/machineSync.ts` + test. Modify `craftingCalculator/store.ts` (bulk setter if needed), `views/CraftingCalculatorView.tsx` (sync button).

**Open decision**: sync-conflict behavior — default: overwrite `machineCounts` for machines matched to an active-base building; leave untouched any machine name with no active-base match (so manual entries for unresolved machines like `"Seed Extractor"` aren't wiped).

---

## Item 4 — Blueprint ownership system

**Approach**: global (account-wide), not per-plan — flagged assumption, matches how blueprint ownership works in-game.

**Data model**: stable recipe key = composite `"${itemName}#${recipeIndex}"` (avoids migrating `items.json` to add real ids; note the fragility — reordering recipes in `items.json` would silently reassign ownership). New store `craftingCalculator/blueprintStore.ts`: `{ ownedRecipeKeys: string[] }`, new `STORE_FILES.blueprintOwnership` entry. Migration: default to **all owned** for both upgrading and new users (so nothing already in use suddenly disappears; safest default either way).

**Gating**: `bestRecipeIndex()` (`dataAccess.ts`) and `buildCraftsRequired()` (`craftLogic.ts`) must only auto-select/auto-plan owned recipes, falling back to best-of-all (visually flagged as unowned) if an item has zero owned recipes, so the UI never breaks. UI: unowned recipes shown greyed with an "unowned" badge, manually selectable but excluded from auto-selection — preserves discoverability per the original ask.

**New UI**: `components/BlueprintManager.tsx` — per-item/recipe checkboxes + bulk "mark all owned" action, reachable from Crafting Calculator's toolbar.

**Files**: new `craftingCalculator/blueprintStore.ts`, `components/BlueprintManager.tsx`, test. Modify `src/main/store.ts`, `dataAccess.ts`, `craftLogic.ts`, `ItemCard.tsx`/`RecipeBlock.tsx`.

---

## Item 5 — Better image recognition for Corp Requests (offline pipeline improvements)

1. **Surface confidence scores**: `recognizeText()` in `src/main/ocr.ts` currently discards `data.confidence`/`data.words[].confidence`. Return both; thread through the `ocr:recognize` IPC channel and preload `OcrApi`, into `importParsing.ts`'s output, and highlight low-confidence fields (e.g. below ~70) in `ImportRequestsModal.tsx`'s review UI.
2. **Region-based cropping**: crop to the game card's known title/level/rewards/items zones (via Jimp, already a dependency) before per-region OCR, instead of one whole-image pass + regex splitting. Higher calibration risk (fixed offsets breaking if the game UI changes) — ship as an incremental enhancement with fallback to whole-image OCR if a region crop looks implausible (empty, wrong aspect ratio).
3. **Parallelize multi-image import**: replace the current serial per-image loop with a small bounded worker pool (2-4 workers) in `src/main/ocr.ts` for batch imports; keep the existing single persistent worker for single-image recognition.

**Files**: modify `src/main/ocr.ts`, `src/preload/index.ts`, `corpRequests/importParsing.ts`, `components/ImportRequestsModal.tsx`. New `src/main/ocrRegions.ts` if pursuing region cropping.

**Sequencing note**: do this before item 6 — the overlay tool's polling loop reuses/extends this same OCR worker infrastructure, so stabilize it once here first.

---

## Item 6 — Game-monitoring/overlay tool (OCR-only, stretch goal)

**Approach**: screen-capture + OCR only, per confirmed decision. No memory-reading design.

**Window architecture**: a second, separate `BrowserWindow` (Electron currently creates only one) with `{ transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true }` + `setIgnoreMouseEvents(true, { forward: true })` for click-through, toggled off when the user interacts. This is not a new tab — check `electron.vite.config.ts` for multi-window/multi-entry support, or branch on a `?overlay=1` query param within the existing renderer bundle.

**Capture loop without blocking the UI**: a main-process timer (default off; capture-on-demand is the v2.0 default, continuous polling an explicit opt-in toggle given the resource/UX tradeoff) using Electron's `desktopCapturer` API, feeding the same `recognizeText()` pipeline from item 5 (reusing its worker pool), pushing results to the overlay renderer via `webContents.send()` (async, non-blocking).

**Data model**: `InventorySnapshot { timestamp, items: Record<string, number> }`; persisted `OverlayState { enabled, pollIntervalMs, captureRegion?, lastSnapshot? }` (new `STORE_FILES.overlay` entry). New `features/overlay/inventoryParsing.ts` — pure, unit-tested, following `importParsing.ts`'s pattern.

**Files**: new `features/overlay/{types.ts, store.ts, inventoryParsing.ts, components/OverlayWindow.tsx, __tests__/}`. Modify `src/main/index.ts` (second window, `desktopCapturer`, polling IPC), `src/preload/index.ts` (`overlayApi`), `src/main/store.ts`.

**Status**: largest architectural departure in this roadmap (new window type, new capture API, new polling pattern). Sequence last; treat as a stretch goal for v2.0 and be ready to push to v2.1 if the other 5 items take priority.

---

## Sequencing

**Phase A — foundational**: data cleanup (`items.json` fixes) → Item 4 (blueprint ownership, establishes the owned-recipe gating pattern that 2a should also respect) → Item 2a (Assembler/machine recipes + output/hr, establishes the shared `basePlanner`↔`craftingCalculator` data boundary).

**Phase B — depends on Phase A**: Item 3 (active-base tagging + machine sync, reuses 2a's shared boundary) and Item 2b (combined output view, benefits from 2a's real output numbers) — can run in parallel with each other.

**Phase C — independent, parallelizable anytime**: Item 1 (Ship Planner — fully greenfield) and Item 5 (Corp Requests OCR improvements).

**Phase D — largest scope, do last**: Item 6 (overlay tool), both because of its architectural risk and because it builds on Item 5's OCR pooling work.

## Git branching strategy

No CI/CD exists yet, so this is a clean slate. Recommended: one long-lived `v2.0-dev` integration branch, with short-lived feature branches per roadmap item (`v2.0/ship-planner`, `v2.0/blueprint-ownership`, `v2.0/machine-recipes`, `v2.0/base-tagging`, `v2.0/combined-output`, `v2.0/corp-ocr`, `v2.0/overlay`) merged into `v2.0-dev` once each passes `npm run typecheck && npm run test`, with `v2.0-dev` merged to `main` once the in-scope set is done and manually smoke-tested. This keeps v2.0 work isolated from any v1.0 hotfixes. Worth also standing up a minimal `.github/workflows/ci.yml` (typecheck + test on PRs into `v2.0-dev`) alongside this effort, given how much shared surface (`items.json`, `dataAccess.ts`, `craftLogic.ts`) this roadmap touches — recommended, not required.

## Verification approach (per item, once implemented)

- Run `npm run typecheck` and `npm run test` (Vitest) after each item — existing suite already covers `craftLogic`, `layoutLogic`, `importParsing`; extend with new `__tests__/` files as listed per item above.
- `npm run dev` to manually exercise each new/changed tool in the running Electron app: place an Assembler and confirm real output/hr (2a); tag two bases active and sync machines into Crafting Calculator, checking the resolved alias table (3); toggle blueprint ownership and confirm auto-plans skip unowned recipes (4); import a batch of Corp Requests screenshots and confirm confidence highlighting + faster batch time (5); create a ship build, leave slots unfilled, confirm auto-generation fills them to "operable" (1).
- For the overlay (6), manually verify the window is click-through, doesn't block the main app, and capture-on-demand produces a correct parsed snapshot before considering continuous polling.
