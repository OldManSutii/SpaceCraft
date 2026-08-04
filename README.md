# Space Craft Toolbox

A desktop app (Electron + React + TypeScript) consolidating what used to be four
separate browser tools for the game SpaceCraft into one offline app: a **Base
Planner**, a **Crafting Calculator**, a **Corp Requests** tracker, and a **Ship
Planner** — plus two app-wide menus, **Permits** and **Blueprints**, that gate
what the other four tools consider "owned."

The original standalone HTML tools live under `legacy/` for reference. See
`docs/TOOLS-HANDOVER.md` for the full background on how these tools work and why
various design decisions were made, and `docs/V2-ROADMAP.md` for the running
implementation log.

## Base Planner

<img width="1845" height="1366" alt="Screenshot 2026-07-20 143541" src="https://github.com/user-attachments/assets/eb8cdbe9-b154-42d3-934a-07c192557728" />

A grid-based editor for laying out a base: place buildings, wire up their
recipes, and see power, footprint and material totals update live.

**Key features**

- A resizable, zoomable grid (Fit-to-window or a manual percentage) that a
  building can be dragged, rotated (`R`), or deleted (`Delete`) on, with a
  ghost preview that flags invalid placements before you commit to them.
- A palette of every buildable structure, grouped by category, each tile
  showing its live power draw/generation and footprint — including buildings
  with a variant (Smelter's ore type), free-form options (a farm's lighting
  and temperature), a custom power field (Power Transmitter), or a full
  recipe, picked from a searchable, ownership-aware **recipe picker** shared
  with the per-building toolbar.
- Click a building to select it and get a floating toolbar with its config
  controls plus **Turn on / Turn off** — switch a building off without
  deleting it, and it stops counting toward power and production totals
  (materials and footprint are unaffected, since it's still built). Shift/Ctrl
  click to multi-select several buildings at once; the bulk toolbar can
  retype/rematerial, turn power on/off, or delete the whole selection together,
  and the side panels scope themselves to just what's selected.
- Side panels for **Materials Required**, **Power Breakdown**, **Building
  Counts**, and **Production Rates** (made/hr, used/hr, net/hr per material,
  grouped surplus-first) — everything needed to tell whether a base is
  self-sufficient.
- Keep multiple named layouts, mark any of them **Active base** (so it feeds
  the Crafting Calculator's "Sync from active bases" and the **Combined
  Output & Base Links** view, which totals output across every active base
  and lets you document "feeds into" links between them) or **Corp base**
  (unlocking corp-only buildings and any owned Corp Licence bonus).
- **📦 Crafting Plan** hands the layout's (or selection's) full construction
  material list straight to the Crafting Calculator as a new plan. Export/
  Import a layout to/from a JSON file.

## Crafting Calculator

<img width="1845" height="1366" alt="Screenshot 2026-07-20 143710" src="https://github.com/user-attachments/assets/1fb5be43-029d-484d-8fba-219b2359dc24" />

A full recipe database for every craftable item in the game, with a plan
builder that aggregates everything a set of crafting goals actually needs —
right down to the raw materials.

**Key features**

- Search by item name *or* by any ingredient name across every recipe, browse
  by "crafting depth" tier, or drill in from the Crafted Items / Raw
  Materials / Pending Ingots legends. Every item card lists all of its known
  recipes with inputs, output, byproducts, machine, craft time, and an
  owned/unowned badge, and lets you pick which one to use.
- **Add to crafting plan** turns an item into a plan target: set its Target
  output and how many you already Have, and the calculator does the rest.
- The plan view breaks the goal down into four tables — **Items to Craft**
  (your flagged targets), **Crafts Required** (every intermediate the plan
  resolves to), **Items & Materials Needed** (the flattened raw-material
  shopping list, including anything you've recorded as already in stock), and
  **Crafting Machines** (owned counts, per-machine time, and which machine is
  the bottleneck) — plus a combined **breakdown tree** you can walk item by
  item, choosing per node whether to keep crafting it down or just acquire it
  directly.
- Keep multiple named plans (new, duplicate, rename, reorder, export/import),
  and **Sync from active bases** to pull real machine counts straight from
  whatever's placed in your Active-flagged Base Planner layouts (optionally
  restricted to machines actually assigned a relevant recipe).
- Plans arriving from the Base Planner, Corp Requests, or Ship Planner's
  hand-off buttons land here automatically as a new, fully-flagged plan.

## Corp Requests

<img width="1845" height="1366" alt="Screenshot 2026-07-20 143716" src="https://github.com/user-attachments/assets/7d2b8fd0-8be4-40c8-b4b0-90707b346dbb" />

Tracks weekly and repeatable corporation contracts across all five bases, with
delivery-progress logging and a live countdown to the weekly reset.

**Key features**

- All five locations (Helicon, Ur, Syracuse, Raqmu, Nemea) in one scrollable
  manifest, each split into **Weekly** requests (with a delivery gauge, direct
  quantity entry, and +1/+10/+100/+1000/Max buttons per item) and
  **Repeatable** ones (a static item list). A request can be active in
  several locations without being duplicated.
- A live countdown to the next Friday-02:00 (Europe/Stockholm) weekly reset,
  which auto-clears delivered progress when it hits zero — or trigger it
  manually with **Start new week**.
- **Manage Requests** — activate/deactivate any request (built-in or
  imported), toggle which locations it's active in, edit its title, level,
  rewards and item list in place (delivery progress carries over per item),
  or remove it outright.
- **Import from screenshot** — drop in one or more screenshots of in-game
  request cards (a single image can hold several stacked cards) and the app
  OCRs them **entirely offline**, splits out one draft per card, flags
  low-confidence fields for a second look, and offers duplicate/merge
  detection against what you're already tracking before you commit the
  import.
- **📦 Crafting Plan** on any card sends what's still owed (for weekly
  requests) or the full requirement (for repeatable ones) to the Crafting
  Calculator as a new plan.

## Ship Planner

Builds a ship part by part and rolls up every stat the game tracks — power,
heat, thrust, storage, validity — while an optional goal-directed optimizer
can fill in a loadout for you.

**Key features**

- A searchable catalog of every hull frame and ship part, grouped by material
  and category, each with a live quantity input and full stat readout.
  Placed parts collect into an **Added Parts** list where each one can be
  quantity-adjusted, locked against Auto-Fill, switched between combat and
  mining mode (for the game's dual-mode parts), toggled active/inactive (for
  parts with a real in-game skill toggle), or removed.
- **Patches** are assigned per allocation, not per part — split a stack of
  identical parts into groups that each carry their own patch loadout (e.g.
  half your Mining Lasers on one tier, half on another), with one patch per
  family enforced automatically. A **Preferred Patch Loadout** menu lets you
  set default patches for a part once so new placements pick them up
  automatically.
- Rollup panels cover **Hull Status** (support, integrity, module slots,
  storage, decoration), **Validity issues** (every hard-blocking in-game rule,
  checked live — exactly one cockpit, adequate power storage, engine force
  vs. weight, and more), **Heat** (with a selectable environment and a
  settled ship temperature, dissipation, and time-to-overheat/critical-cold
  figures), **Power** (generation vs. usage with a running-systems toggle),
  and **Engine** (thrust, speed, maneuverability, acceleration).
- **Auto-Fill** searches for a loadout that maximizes or minimizes a chosen
  stat subject to whatever constraints and ratio requirements you set (e.g.
  power production ≥ usage), respecting locked parts, ownership, and your
  preferred patches, with adjustable search effort up to an open-ended
  "Unlimited" mode you can stop at any time and keep the best result found.
- Keep multiple named builds (new, duplicate, rename, reorder, export/
  import). **📦 Crafting Plan** sends the build's actual parts and applied
  patches to the Crafting Calculator — not a flattened materials list — so
  the calculator's own breakdown tree is what reveals the raw materials.

## Permits & Blueprints

Two menus, reachable from the top bar on every tool, that track what you've
actually unlocked in-game and feed that into every recipe picker and part
catalog across the app.

- **🎫 Permits** — the character-level unlocks that turn on whole groups of
  recipes at once (e.g. a hull material line), each listed with what it
  requires and, importantly, what it actually unlocks. Checking one
  automatically checks its prerequisites; unchecking one clears everything
  that depends on it, mirroring the game's own unlock order. This is also
  where **Corp Licenses** live (currently Industrial Centers, which grants
  bonus footprint capacity to bases flagged Corp base in the Base Planner) —
  a separate, corporation-owned currency, so it defaults to unowned rather
  than assuming you have it.
- **📘 Blueprints** — the recipes granted by individual Blueprint item drops
  instead of a permit, plus drop-only patches that have no crafting recipe at
  all. Mark what you own with a checkbox, or use **Mark all owned/unowned**
  to bulk-set everything.
- By default, unowned recipes/parts stay visible everywhere but are flagged
  rather than hidden, and auto-selection logic prefers something you own when
  a choice exists. The **Hide unowned recipes** setting (⚙ Settings) switches
  this to hiding unowned items outright, across the Crafting Calculator, Base
  Planner, and Ship Planner alike. Settings also holds **Show unobtainable
  items** (reveals debug/unimplemented content normally filtered out) and a
  whole-app **Export all data / Import all data** backup covering every
  tool's saved state at once.

## Notes for contributors

- All building icons for the Base Planner are bundled locally (`src/renderer/src/features/basePlanner/assets/icons/`,
  decoded from the legacy file's embedded base64 data) — the app works fully offline.
- The cross-tool hand-off (Base Planner / Corp Requests / Ship Planner →
  Crafting Calculator) is a direct in-memory call (`src/renderer/src/store/appShell.ts`)
  rather than the old base64-URL-param/popup mechanism.
- Each tool's state persists to its own JSON file via the main process
  (`src/main/store.ts`) instead of `localStorage`.
- Corp Requests' "Import from screenshot" flow (`src/main/ocr.ts`,
  `src/renderer/src/features/corpRequests/{importParsing.ts,components/ImportRequestsModal.tsx}`)
  OCRs screenshots of in-game request cards entirely offline via `tesseract.js`,
  running in the **main process** (not a renderer Web Worker — avoids both a CDN
  fetch of the trained-data/wasm core and `file://` fetch/CORS uncertainty in a
  packaged build) using the locally-bundled `@tesseract.js-data/eng` package as
  its language data. Parsed cards go through a review step (editable fields,
  Weekly/Repeatable toggle — the screenshot itself doesn't indicate which) before
  import; duplicate detection matches on repeatable+level+items only, deliberately
  ignoring title text, since the game's own UI isn't internally consistent about it
  (see the comment above `requestSignature` in `importParsing.ts`).
