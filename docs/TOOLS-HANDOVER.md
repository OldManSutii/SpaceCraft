# SpaceCraft Tools — Handover for Desktop App Consolidation

**Purpose:** brief a new session (specifically, a Claude Code session building a desktop app) on three existing single-file HTML/JS tools built for the game **SpaceCraft**, so they can be understood, ported, and combined into one application without re-deriving context from scratch.

**Stephen's stated goal:** take these three browser tools into Claude Code and explore building a desktop app that incorporates all three.

---

## 1. The three tools

| Tool | File | Purpose |
|---|---|---|
| Base Planner | `spacecraft-base-planner.html` | Drag-and-drop grid editor for planning an in-game base layout: place buildings, compute power/material totals, manage multiple named layouts. |
| Crafting Calculator / Recipe Database | `recipe-database-preview.html` | Full crafting-recipe database (500+ items) with a "Crafting Plan" panel: flag items, see aggregated materials/byproducts/time/value, recursive breakdown to raw materials, multi-plan support. |
| Corp Requests Tracker | `corp-requests-tracker.html` | Tracks in-game "Corp Request" contracts (weekly quota-based and repeatable) across 5 locations, with delivery progress, countdown timer, and reward tracking. |

All three are **single self-contained HTML files** — no build step, no bundler, everything (CSS, JS, data) inline in one `<script>`/`<style>` block. Dark sci-fi terminal aesthetic shared across all three (same font stack: Barlow Condensed for headings, JetBrains Mono for data/mono text, Inter for body text — loaded via Google Fonts `@import`). Each currently persists its own state to `localStorage` under its own key, independently, with no shared storage or cross-tool awareness beyond the one hand-off mechanism described in section 5.

File sizes as of this handover: base planner ~1.9MB (bulk of this is inlined building/icon data, see §2), recipe database ~205KB, requests tracker ~53KB.

None of the three have automated tests. Verification during development has been manual/static: div-tag balance counts, `<script>` tag counts, and `node --check` syntax validation on the extracted script block (no jsdom/headless browser available in the sandbox these were built in — no network access to install it). **Worth setting up real tests as part of the desktop port.**

---

## 2. Tool 1: Base Planner (`spacecraft-base-planner.html`)

### What it does
A grid-based base-building planner. The user drags buildings from a palette onto a 24×24 grid, buildings snap to cells, can be rotated/moved/deleted, and the tool computes running totals: power balance, footprint, and material cost (per-building, aggregated across the whole layout). Multiple named "layouts" can coexist (e.g. different base configurations), each independently saved.

### Data model
```js
const BUILDINGS = [
  {
    key: "base_hub",           // unique id, used everywhere as the building reference
    name: "Base HUB",
    category: "Command",       // groups the palette UI; CATEGORY_ORDER controls display order
    w: 1, h: 1,                 // footprint in grid cells
    overlay: false,             // true for small non-grid-snapped "overlay" items (counters only, no placement)
    power: -50.0,                // negative = consumes, positive = generates
    footprint: -60,              // some other in-game stat tracked alongside power
    icon: "B_ControlBase",      // maps to an icon file (see below)
    mats: { "Base Deploy Kit": 1 }  // build cost: material name -> qty
  },
  // ...one entry per building type, several hundred total, including per-variant
  // Smelter entries that support a sub-selection of which material it's smelting
  // (see makeSplitIconEl/resolveMaterialIcon/armedMaterialChoice)
];
const BMAP = Object.fromEntries(BUILDINGS.map(b => [b.key, b])); // key -> building def lookup
```

Icons are served from a CDN (`https://cdn.pixel6.tools/spacecraft/images/icons/`) with a local `ICON_DATA` override map for a handful of buildings whose real icons were embedded directly as data URIs earlier in the project (to fix broken/missing CDN icons). A desktop port should decide whether to keep hitting that CDN, cache icons locally, or bundle them — CDN reachability shouldn't be assumed for an offline desktop app.

### Runtime state
```js
// One "layout" = one base configuration
function blankLayoutData(){
  return {
    cols: 24, rows: 24, cell: 54,
    placed: [{ id: 1, key: "base_hub", col: 12, row: 12, w: 1, h: 1, rot: false }], // seeded with one HUB
    overlayCounts: {},   // key -> count, for non-grid-snapped items (e.g. small decorations)
    nextId: 2            // monotonic id counter for placed instances
  };
}
// Persisted as: { layouts: [{ id, name, data }], activeId } under localStorage key
// "sc_base_planner_layouts_v1" (legacy single-layout key: "sc_base_planner_v1", auto-migrated)
```

`state` (global, currently-active layout's live data) mirrors `blankLayoutData()`'s shape plus transient UI-only fields (`armedKey`, `selectedId`, `multiSelectIds`, etc. — not persisted).

### Key functions
- `renderPalette()` / `renderOverlayCounters()` — build the building-picker UI.
- `armBuilding(key)` / `placeArmed(col,row)` — the place-a-building flow (click palette item, then click a grid cell).
- `collides()` / `fitsInBounds()` / `occupancyMap()` — placement validity checks.
- `renderBuildings()` — re-renders every placed building's DOM element from `state.placed`.
- `showMoveGhost()` / drag-to-move handlers — lets an already-placed building be dragged to a new cell.
- `renderBulkToolbar()` / `toggleMultiSelect()` — multi-select + bulk edit (e.g. changing the Smelter material for several placed Smelters at once).
- `computeAutoZoom()` / `applyGridSize()` — auto-fit zoom with manual override.
- `openReorderModal()` / `moveLayout()` — reordering the list of saved layouts.
- `updateSummary()` — recomputes and displays power/footprint totals.
- `computeMaterialsTotals()` — aggregates every placed building's `mats` (plus overlay counts) into one `{materialName: qty}` map. This feeds the crafting-plan hand-off (§5).
- `sendToCraftingPlan()` — the hand-off entry point (§5).

---

## 3. Tool 2: Crafting Calculator / Recipe Database (`recipe-database-preview.html`)

### What it does
A database of ~500 in-game items (ingots, components, ship parts, consumables, gathered resources) each with zero or more crafting recipes, presented as a searchable, tier-grouped card grid. The core interactive feature is the **Crafting Plan**: flag any number of items with target quantities, and the tool computes aggregated materials needed, byproducts, machine/hand-craft time (bottlenecked by owned-machine counts), value gain/loss, and — if enabled per item — a full recursive breakdown down to raw materials, with a "how many do you already have in stock" input at every level. Supports multiple independently-named saved plans.

### Data model
```js
ITEMS["Item Name"] = {
  category: "Material · Ingot",   // "TopCategory · SubCategory" string, drives grouping/sorting everywhere
  gameTier: 3,                     // in-game "Level"; null if unknown
  value: 18.3,                     // sell price
  weight: 1,                       // storage cost
  minedFrom: [{ node: "Ship Wreck", rarity: "Primary", qty: "1×1" }], // optional: also gatherable, not just craftable
  recipes: [
    {
      inputs: { "Material A": 4, "Material B": 1 },
      output: 3,                    // qty of THIS item produced per batch
      byproducts: { "Other Item": 4 },  // optional
      machine: "Smelter",
      machineTime: "4m 30s",
      handTime: "22.5s",            // null if not shown
      power: null                    // almost always null (source site doesn't expose it)
    }
    // ...more recipe variants
  ]
};

RAW_INFO["Material Name"] = {         // raw/gathered materials that never get their own recipe card
  category: "Gathering · Ore",
  value: 3.36, weight: 5,
  pending: false                       // true only for un-fetched Ingots (treated as one implicit tier above raw)
};
```
~500 `ITEMS` entries + ~150 `RAW_INFO` entries as of this handover. Source data was manually curated from an external fan-maintained reference site across many prior sessions — see `spacecraft-recipe-db-handoff.md` (uploaded alongside this doc) for the full data-entry history, conventions, and known gaps if the desktop port needs to keep extending the dataset.

### Crafting-plan persistence
```js
const PLANS_STORAGE_KEY = 'spacecraft-crafting-plans-v1';
// localStorage[PLANS_STORAGE_KEY] = {
//   activePlanId: "planId",
//   plans: { [planId]: { name: "My Plan", state: <plan state, shape below> } }
// }
function blankPlanState(){
  return {
    flagged: [],            // item names currently in the plan
    selectedRecipe: {},      // itemName -> recipe index chosen
    machineCounts: {},       // machine name -> owned count (for time bottleneck calc)
    breakdownEnabled: [],    // item names with recursive "full breakdown" turned on
    craftOverride: {},       // per breakdown-tree-node override: craft it vs. just acquire it
    stock: {},               // material name -> qty already owned ("Have" inputs, shared across every UI spot)
    qty: {}                  // item name -> target quantity
  };
}
```
A legacy single-plan format (`spacecraft-crafting-plan-v1`) is auto-migrated into this registry on first load if found.

### Key functions (rough call graph)
- `cardHTML(name)` / `recipeHTML()` / `matChipHTML()` — render one item's card and its recipe blocks.
- `toggleFlag()` — add/remove an item from the current plan (also seeds `breakdownEnabled` by default).
- `renderPlanSummary()` — the big one: recomputes and re-renders the entire Crafting Plan panel from `planState`. Calls `persistCurrentPlanState()` first, then `buildCraftsRequired()` for the consolidated cross-item totals.
- `resolveCraftTree()` — recursive breakdown resolution (now purely illustrative in the tree view — see next point).
- `buildCraftsRequired(combinedDemand)` — the actual source of truth for totals: topologically sorts the whole plan's dependency graph so shared sub-materials (e.g. two different flagged items both needing Wire) are summed once before batch-rounding, rather than each branch rounding independently and over-producing.
- `switchToPlan()` / `createNewPlan()` / `saveCurrentPlanAs()` / `renameCurrentPlan()` / `deleteCurrentPlan()` / `loadPlanIntoLiveState()` — multi-plan management.
- `capturePreservedPlanInput()` / `restorePreservedPlanInput()` — DOM-node-identity preservation so the 4 numeric plan inputs (target qty, have/stock, machine count, breakdown-node stock) don't lose focus or get corrupted by rapid native spinner clicks across a full-panel re-render. **This was a recurring, tricky bug across several sessions — if re-implementing this UI natively (e.g. React state instead of raw DOM), this whole class of bug likely disappears for free, but worth knowing why it existed.**
- `refreshVisibility()` — single source of truth reconciling "revealed" cards vs. search-matched cards (cards are collapsed by default; revealing one is separate from search temporarily showing it).
- `importPlanFromMaterials(name, qtyMap)` / `tryImportPlanFromUrl()` — the receiving side of the cross-tool hand-off (§5).

---

## 4. Tool 3: Corp Requests Tracker (`corp-requests-tracker.html`)

### What it does
Tracks SpaceCraft "Corp Request" contracts across 5 in-game locations (Helicon, Ur, Syracuse, Raqmu, Nemea). Two kinds: **weekly** (deliver toward a quota before a recurring Friday-02:00-Europe/Stockholm deadline, then auto-resets) and **repeatable** (static reference card, no progress tracking, accept-and-turn-in repeatedly). Requests can be active/inactive and can be active in more than one location simultaneously. Includes a search/filter field and a per-request "send to Crafting Calculator" button (§5).

### Data model
```js
// Hardcoded defaults — only used to seed state on first load, not the runtime source of truth
const REQUESTS = [{
  id: 'uniqueSlug', title: 'Display Name', color: 'var(--violet)',
  active: true,                 // default only
  locations: ['helicon'],        // default only, array (a request can default-belong to >1 location)
  repeatable: true,              // omit/false = weekly
  level: 3,
  rewards: { currency: 24375, tokens: 200, tokenLabel: 'RP', xp: 120 }, // tokenLabel: 'LP' weekly, 'RP' repeatable
  items: [{ id: 'uniqueItemSlug', name: 'Item Name', needed: 300 }]
}];

const LOCATIONS = [
  { id: 'helicon', label: 'Helicon' }, { id: 'ur', label: 'Ur' },
  { id: 'syracuse', label: 'Syracuse' }, { id: 'raqmu', label: 'Raqmu' }, { id: 'nemea', label: 'Nemea' }
];

// Runtime, persisted state — this is what actually drives the UI
state = {
  deadline: 1752710400000,           // ms epoch, next weekly reset
  delivered: { itemId: qty },         // weekly items only, shared across every location that item renders in
  active: { reqId: true/false },
  location: { reqId: ['helicon','ur'] }, // ARRAY per request — multi-location support
  uiCollapsed: { locationId: true/false }
};
```
`request.id` and every `item.id` must be globally unique across the whole `REQUESTS` array (not just within one request) — DOM element ids are built from them, qualified by `locationId` since the same item can render inside more than one location's section.

### Key functions
- `renderCards(locationId)` — builds weekly-request cards for one location (delivery inputs, gauge, `+10`/`+100`/`Max` buttons).
- `renderRepeatableCards(locationId)` — builds repeatable-request cards (static reference rows only).
- `renderAllCards()` — calls both of the above for every location, then `applySearchFilter()`.
- `applySearchFilter()` — text-filters visible cards by title/item name; interacts with the (CSS-only) collapse mechanism via an additive `.search-open` class rather than disturbing persisted collapse state.
- `buildLocationSkeleton()` / `toggleLocationCollapse()` — per-location collapsible sections.
- `getDelivered(itemId, needed)` / `isActive(reqId)` / `getLocations(reqId)` — state lookups with defaulting.
- `buildRewardsHtml()` / `buildMultiLocHtml()` — card sub-render helpers.
- `normalizeActiveMap()` / `normalizeLocationMap()` — backfill defaults for any request not yet in `state`, and migrate legacy single-string `state.location[reqId]` values into arrays.
- `sendRequestToCraftingPlan(reqId)` — the hand-off entry point (§5); for weekly requests, sends only the *remaining* (needed − delivered) quantity per item, not the full quota.

### Conventions worth preserving in a port
- Item/reward data is manually sourced from Stephen's own in-game screenshots — never fabricated. If the desktop app needs new requests added, that still has to come from the user.
- `LP` reward label = weekly request, `RP` = repeatable — this is the tell used to classify a request from a screenshot.
- Duplicate-looking requests (same title/level/rewards/items) reappearing in a new location get merged into that request's `locations` array rather than creating a new row; only genuinely different reward/item numbers warrant a new id.

---

## 5. Cross-tool hand-off mechanism (the thing that currently "links" these three)

The **only** integration between the three tools today. Base Planner and Corp Requests Tracker are both "senders"; Recipe Database is the sole "receiver."

**Sending side** (identical pattern in both `spacecraft-base-planner.html`'s `sendToCraftingPlan()` and `corp-requests-tracker.html`'s `sendRequestToCraftingPlan()`):
1. Compute a `{ itemName: qty }` materials map (base planner: sum of every placed building's `mats` × count; requests tracker: a request's items, remaining-only for weekly).
2. Wrap it as `{ name: "<label> — materials", materials: {...} }`, JSON-stringify, base64-encode (`base64EncodeUnicode()`, handles unicode via `unescape(encodeURIComponent(...))`).
3. `window.open("recipe-database-preview.html?importPlan=" + encodeURIComponent(encoded), "_blank")` — **assumes the two files are co-located in the same folder**, opened via `file://` or a local server.
4. If `window.open()` returns `null` (popup blocked, or the files aren't actually co-located), falls back to `downloadCraftingPlanFile(payload)` — downloads a `spacecraft-crafting-plan.json` file instead, with an alert telling the user to import it manually.

**Receiving side** (`recipe-database-preview.html`):
- `tryImportPlanFromUrl()` runs at the end of `init()`: reads `location.search`'s `importPlan` param, base64-decodes, calls `importPlanFromMaterials(name, materials)`, then strips the query string via `history.replaceState()`.
- `importPlanFromMaterials(name, qtyMap)` creates a **brand-new plan** in the plans registry (does not merge into whatever plan was previously active), flags every material that has a matching `ITEMS` entry (skipping and warning about ones that don't), and — importantly — also populates `breakdownEnabled` for every flagged item (matching `toggleFlag()`'s normal default-on behavior; this was a bug fix — the first version forgot this and imported plans silently showed no breakdown tree).
- There's also a manual fallback: an "⬆ Import Plan" file-picker button in the recipe database UI, for the downloaded-JSON fallback path.

**For the desktop app:** this URL-param-and-popup mechanism is very much a "browser tabs talking to each other" hack. In a real desktop app (presumably one process, one window or a few coordinated windows/panels), this should almost certainly become a direct function call or shared in-memory/state-store call instead — no base64, no URL params, no popup-blocked fallback needed. Worth designing a proper shared data layer (e.g. a single app-level store all three "views" read/write into) rather than porting this hand-off mechanism as-is.

---

## 6. Known bugs fixed this project (context for why some code looks defensive)

- **Rapid-click number input corruption** (recipe database): clicking a `<input type=number>` spinner arrow rapidly could reset the value to 0 or scramble multi-digit typing. Root cause was destroying/recreating the DOM input node on every re-render, which raced the browser's own native spin-repeat/focus bookkeeping. Fixed by preserving DOM node identity across renders instead of recreating it (see `capturePreservedPlanInput`/`restorePreservedPlanInput` in §3). If the desktop port uses a reactive framework (React/etc.) with proper virtual-DOM diffing and controlled inputs, this entire bug class likely doesn't reoccur — but it's worth testing rapid-click behavior explicitly given how much trouble it caused here.
- **Imported plans missing breakdown tables** (recipe database): fixed by also populating `breakdownEnabled` in `importPlanFromMaterials()` (see §5).
- **Quoted item names breaking HTML attributes** (recipe database): some real item names contain literal `"` characters (e.g. `"Reality" Cockpit`). Fixed via an `escAttr()` helper applied everywhere a raw name is interpolated into an HTML attribute. Any reimplementation must escape item names before using them in attributes/templates.
- **Corp requests tracker card spacing/layout**: the weekly-request card's status stamp (Open/In Progress/Fulfilled) needed to visually align with the repeatable cards (which have no stamp). Solved by making the stamp a third inline flex item in the card's top row (alongside the title block and the button column) rather than stacking it in its own row, so it doesn't add extra vertical height. Relevant if porting these card layouts to a new UI framework — the constraint was "same title→rewards spacing regardless of whether a stamp is present."

---

## 7. File/environment notes specific to the browser-tool era (may not all apply to a desktop app)

- No shared backend — everything is `localStorage` (or the Claude.ai artifact `window.storage` API as a fallback path in some historical versions) plus manual file export/import.
- Icons for the base planner are fetched from an external CDN at runtime (`cdn.pixel6.tools`) — a desktop/offline app will need a strategy here (bundle icons locally, or accept an online requirement).
- Recipe database's underlying game data was hand-curated from an external fan-maintained reference site over many sessions — see `spacecraft-recipe-db-handoff.md` (uploaded alongside this doc) for full sourcing methodology, per-category completion status, and known gaps if the desktop app's dataset needs to keep growing.
- None of the three tools have automated tests; verification has been manual/static (div-balance counts, syntax checks). **Recommend real unit/integration tests from the start of the desktop port**, especially around: the recursive crafting-breakdown math (§3, `buildCraftsRequired`), the weekly-reset countdown logic (§4), and whatever replaces the cross-tool hand-off (§5).

---

## 8. Suggested starting questions for the Claude Code session

- Single window with tabbed/paneled views for the three tools, vs. three separate windows? (Affects whether the data-layer merge in §5 needs to support simultaneous multi-window state.)
- Keep `localStorage`-equivalent (e.g. Electron's local storage, or a simple JSON file on disk) or move to a real embedded DB, given the recipe database alone is ~650 hand-curated data entries with room to grow?
- Is the recipe/item dataset (`ITEMS`/`RAW_INFO` in `recipe-database-preview.html`) going to be reused as-is (a big JS object literal), or restructured into its own data file/format now that it's not constrained to "one HTML file, no build step"?
- Does the base planner's building icon set need to be bundled for offline use, or is always-online acceptable?
