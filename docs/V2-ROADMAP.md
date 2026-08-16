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
- `"Factory Factory"` — doesn't exist in current `items.json` (checked directly);
  already fixed or never present. Non-issue.
- `"Seed Extractor"` — **resolved**: confirmed via the CastleDB audit below that
  this isn't a standalone building/item at all — it only exists as an internal
  crafting station bundled inside `Xenic Farm` (there's one per farm, not
  independently placeable). Any future base↔crafting sync (item 3) should alias
  `"Seed Extractor"` recipes to the `Xenic Farm` building, not add a phantom
  standalone building for it.

This blocks items 2 and 3 from producing correct numbers, so resolve it before
building the name-based joins those items need.

### Data audit against the game's own CastleDB export

The user pulled `data.cdb.json` — a CastleDB export straight from the game's
own data files — and it was used to audit `items.json`/`rawInfo.json` for
correctness beyond just Ship Parts (see Item 1's Phase 2 for that side of it).
Every item name in both files matched the game's data exactly (307/307 and
101/101), and `rawInfo.json`'s value/weight fields were 100% accurate. Two
real bugs were found and fixed in `items.json`:
- **41 Ship Parts items** (Hull frames, Engines, Cockpits, Wings) had inflated
  `value` fields — consistently higher than the game's real price, while
  weight was accurate throughout. Corrected to the game's real values.
- **`Small Titanium Part Casing`**'s recipe needed 8 Heavy-Duty Beam, not 12.

Two more leads were investigated and explicitly **not** acted on, worth
recording so they aren't re-investigated from scratch later:
- **Recycling** (Scrap materials → Ingots/Concrete via a Recycling Plant,
  `Craft_Recycle` in the game data) is a real mechanic, and was fully
  implemented at one point (new recipes, a `Recipe.tier` gating field, a
  settings toggle) — then reverted entirely after the user confirmed via
  actual gameplay that recycling output is **chance-based**. This crafting
  calculator's whole model is deterministic fixed-ratio recipes; a
  chance-based output doesn't fit that model honestly, so it's excluded
  rather than represented as if it were a fixed ratio. If real drop-rate
  data ever surfaces, this would need a different representation (e.g. an
  expected-value estimate, clearly labeled as such), not a plain recipe.
- **"MK2 tier"**: a lead from `Workshop_Factory2` recipe ids (containing
  strings like `TitaniumCasingMK2`) turned out to be a false trail — those
  are just the internal recipe ids for the ordinary **Factory** machine
  (`Workshop_Factory` internally maps to **Assembler**, `Workshop_Factory2`
  maps to **Factory** — our two existing machine names, not a hidden third
  tier). Every recipe under it matched an existing `items.json` recipe
  exactly. No real unreleased "MK2" content was found under that name.

**Follow-up pass — missing-recipe audit**: prompted by a user question about
whether Large Solar Panel had a recipe (it didn't, despite `rawInfo.json`
marking it non-craftable — the CDB showed a real `Random_Blueprint` recipe),
every `craft` sheet entry was cross-referenced against `items.json`'s recipe
coverage, output-by-output (excluding `Workshop_Recycle`, `Workshop_Building`,
`Workshop_Science`, `Workshop_Uncraftable`, `category: Virtual`, and
`unlockType` 3/5, all already-established exclusions above), and checked
against both top-level items *and* byproducts (a recipe's secondary outputs
are modeled as `Recipe.byproducts` on the primary item, not as their own
top-level entry — e.g. Sulfur from Pyrite smelting). Four genuinely missing
recipes were found and added:
- **Large Solar Panel** (Factory, 1 Large Module Kit + 600 Solar Cell + 150
  Graphene → 1, 24m).
- **Turquoise Bead** (Assembler, 1 Turquoise → 5, 6m/4s — calibrated against
  21 other single-recipe Atelier items at the same `craftTimeFactor: 2`, all
  100% consistent once cross-product artifacts from multi-recipe items were
  excluded from the sample).
- **Kaolinite** (Crystallizer, 10 Aluminum Ingot + 10 Silicon Ingot + 1
  m-Crystal Matrix → 40, 30m — `autoTime` seconds converts directly).
- **Elmerium Dust** (Seed Extractor, 1 Dream Sporule → 23, 2s). This recipe's
  CDB output is chance-based (`qty: 15, max: 31`), the same pattern already
  excluded entirely for Recycling — but unlike Recycling, this machine
  (`Workshop_Seed`) already has a live precedent in this codebase for
  handling that exact pattern: the existing Xenic Protein recipe silently
  encodes it as the qty/max midpoint (`(3+7)/2 = 5`, matching its stored
  `output` exactly). Elmerium Dust follows the same convention for
  consistency within Workshop_Seed (`(15+31)/2 = 23`) rather than reopening
  the Recycling exclusion decision, which was specific to that machine.

Re-running the same cross-reference after these additions found zero
remaining gaps — every non-excluded CDB craft entry now has a matching
`items.json` recipe or byproduct entry.

### "Show unobtainable items" — unlockType 3 (Cannot_Unlock) content

The CastleDB export's `craft` sheet tags every recipe with an `unlockType`
enum; type 3 resolves to **`Cannot_Unlock`**. This isn't a single uniform
"debug content" bucket — auditing all 26 unlockType-3 craft entries game-wide
turned up several distinct situations, each verified independently before
deciding what to do with it (never assumed from the tag alone):

- **The entire "Alloy X" hull material** (11 items: `Small/​Alloy X Part
  Casing` + 9 hull frame variants) — confirmed debug-only by three
  independent signals: every item has `price: 0` in the game's own data (no
  other real material has zero value), the base casing recipe has a literally
  empty input list (`{} -> 1`, a free/debug spawn), and every recipe is
  `unlockType: 3`.
- **4 ship modules whose only recipe is an unimplemented placeholder**
  (Medium Liquid Tank, Big Mag-Plasma Tank, Kinetic Shield Projector, Thermal
  Shield) plus a 5th not previously in `items.json` at all (**Heat
  Condenser**, added: value 1390, weight 10) — several of these placeholder
  recipe ids literally end in "PH", and Heat Condenser's is routed through a
  machine called `Workshop_Uncraftable` in the source data, which doesn't
  correspond to any real building. Real ship parts, just not craftable by any
  means in the current game version.
- **`Structural Beam`** has a normal recipe (2 Steel Ingot) *and* a
  Cannot_Unlock alternate recipe (Platinum Ingot + Iron Ingot) — a mixed
  case. Only the bad recipe is gated; the item itself stays fully visible via
  its normal recipe.
- **Recycling** (see above) is *also* tagged `unlockType: 3`, despite being
  real, working, chance-based gameplay — proof this tag alone doesn't mean
  "debug/cut content." Unrelated to this toggle (excluded for the
  chance-based reason instead).
- Two **`category: "Virtual"`** entries (`BeaconKeyPricer`, an internal
  auto-pricing helper; `Deprecated`, an empty legacy stub) aren't real player
  recipes at all and were ignored entirely.

Implementation: `ItemDef.hidden` (whole item, e.g. the 15 above) and
`Recipe.tier: 'cannotUnlock'` (single recipe, e.g. Structural Beam's bad one)
in `craftingCalculator/types.ts`, gated behind a new **"Show unobtainable
items"** toggle in `store/settings.ts` (off by default). When off, hidden
items/recipes are excluded from search, the Crafted Items legend, the
Crafting Calculator's own recipe picker/cost calculation, and the Ship
Planner part catalog (`HullFrameDef.hidden`/`ShipPartDef.hidden` — kept as
separate fields there rather than a cross-file lookup into `items.json`,
since 2 of the 11 Alloy X hull variants — `Alloy X 12x6x4`/`16x6x4` — have no
recipe data in the game files at all, so they have no `items.json` entry to
look up). A gear icon in the app's top nav opens the settings popup.

---

## Item 1 — Ship Planner (4th toolbox tab) ✅ *Phase 2 done — full ship builder*

**Revised design** (superseding the original draft below, after investigating the actual data available):

`craftingCalculator/data/items.json` already has a full "Ship Parts" catalog —
138 items across ~26 subcategories (7 Hull material/variant groups, Cockpit,
Engine, Weapon, Shield, FTL Module, Radar, Battery, Power Generator, Wing,
Ammunition, Inventory Module, and more), each a real craftable `ItemDef` with
its own recipe (cost), value, and weight. The user's Google Sheet has a
"Ship Frames" stats table (SP, Frame, Weight, Hull, Steering, Heat Cap, Heat
Cond., Deco) — confirmed by exact name match to be per-piece stats for the
**Hull frame** items specifically, not the other ~19 subcategories, which have
no stat data anywhere (Drive folder checked — only the 3 legacy tools + the
original handover doc exist there, no additional ship stats source).

Two decisions from the user, based on these findings:
- **Ship structure**: a ship is a **multi-segment Hull assembly** — built from
  any combination/quantity of Hull frame pieces, budgeted by their SP/Frame/
  Weight/etc. stats — not a single "one part per slot" loadout. Closer in
  spirit to Base Planner's aggregate-totals model than a simple equip-loadout.
- **Scope for this pass**: build the Hull assembly mechanic only, since it's
  the one category with real stat data. The other ~19 subcategories (Engine,
  Weapon, Shield, Cockpit, etc.) are deferred — parts exist and are craftable
  today via Crafting Calculator, but Ship Planner won't model their stats or
  "operability" contribution until that data is sourced. The original
  "automatically generate remaining parts to make an operable ship" framing
  is therefore also deferred to that later pass — this phase is a **Hull
  budget/assembly calculator**, not yet a full operable-ship planner.

**Verified data coverage** (cross-checked every SP/Frame/Weight number against
the sheet's own ratio columns as a self-consistency check — all correct):
of the 48 Hull items in `items.json`, **24 have real stats** (Steel ×6,
Titanium ×9, Levinium ×3 — sheet spells it "Levnium", `items.json` spells it
"Levinium", same material — and `Hull_Platinum`'s "Solid Frame ×6" items,
which map to the sheet's "Solid" material). The other **24 have no sheet
coverage** (`Hull_Alloy X` ×9, `Hull_Steel_Alu K`/"Thermal Steel" ×6,
`Hull_Titanium_Alu K`/"Thermal Titanium" ×9) — shown in the catalog like
everything else, just flagged "stats pending" rather than hidden, consistent
with this app's existing flag-don't-hide convention (blueprint ownership).
One data anomaly transcribed as-is and flagged, not silently corrected:
Titanium 16x6x2's Heat Cap is 16, breaking the clear increasing pattern of
every other Titanium row (22→33→44→33→49→66→88→132→**16**) — almost
certainly a source-sheet data-entry error.

**Data model**:
- `HullFrameDef` (static, `data/hullFrames.json`, all 48 Hull items): `{ key, itemName (matches craftingCalculator ITEMS key), material, variant, stats: { sp, frame, weight, hull, steering, heatCap, heatCond, deco } | null }` — `stats: null` for the 24 uncovered items. Cost/value/weight (crafting sense, distinct from the `stats.weight` ship-design stat) are looked up live from `craftingCalculator` `ITEMS[itemName]` via the shared data module, not duplicated.
- `ShipBuild`: `{ id, name, pieces: Record<hullFrameKey, quantity> }` — a bag of hull pieces and counts, not a spatial layout (no connection/shape rules exist in the source data to model a real spatial editor honestly).
- `ShipPlannerState`: `{ activeBuildId, builds: Record<string, ShipBuild> }` (registry shape, like `PlansRegistry`).
- `shipLogic.ts` (pure, unit-tested): `computeHullTotals(pieces, hullFrames)` sums every numeric stat across all placed pieces (documented assumption — the source data doesn't state whether stats sum, average, or combine some other way in-game; sum is the simplest, most transparent default, flagged for correction if wrong) plus total crafting cost via the shared `craftingCalculator` data module.

**Files**: new `features/shipPlanner/{types.ts, store.ts, shipLogic.ts, data/{hullFrames.json, index.ts}, components/*, __tests__/shipLogic.test.ts}`, new `views/ShipPlannerView.tsx`. Modify `App.tsx` (tab), `store/appShell.ts` (`TabId`), `src/main/store.ts` (`STORE_FILES.shipPlanner`).

**Shipped**: the 4th tab is live — a build selector (create/rename/delete/clear,
same pattern as Crafting Calculator's plan selector), a hull piece catalog
grouped by material with a quantity input per piece and "Stats pending"
badges on the 24 uncovered items, and a totals panel (SP/Frame/Weight/Hull/
Heat Cap/Heat Cond./Deco/piece count, a pending-pieces warning, build
cost/weight, and a materials list). Also added `src/renderer/src/data/itemInfo.ts`
(sibling to `machineRecipes.ts` from foundational task #2) exposing generic
`itemValue`/`itemCraftWeight`/`bestRecipeInputs` lookups over `craftingCalculator`'s
`ITEMS`, and a **"Send materials to Crafting Plan"** button reusing the
existing one-shot `pendingHandoff` mechanism (`store/appShell.ts`) — no new
cross-tool pattern introduced.

**Verified**: `npm run typecheck`/`npm run test` pass (107/107, including new
`shipLogic.test.ts`). Also verified live end-to-end (built + launched under
Playwright's Electron driver + `xvfb-run`, this being a headless environment):
placed 4× Steel 4x3x1 + 2× Titanium 8x6x2 + 1× Alloy X 4x3x1 (a stats-pending
piece) and confirmed every totals-panel number by hand (SP 1,344, Frame 672,
Weight 208, Hull 80, Heat Cap 256, Heat Cond. 360, Deco 48, 7 pieces, "1 of 7
placed pieces have no stat data yet" shown correctly) — then clicked "Send
materials to Crafting Plan" and confirmed it created a real Crafting
Calculator plan with the correct 4 materials and a working breakdown to raw
ingredients.

**Deferred to a later pass** (needs more data first): the other ~19 non-Hull
subcategories' stats, `SlotRequirement`/operability scoring, and
auto-generation of "remaining parts" — all from the original draft below,
kept for reference once that data exists. *(Resolved in Phase 2 below — that
data now exists.)*

---

### Phase 2 — full ship builder, verified against the game's own data

The Phase 1 data gap (only Hull frame stats existed) is now closed. The user
ran a separate local session with real internet access, following a data
collection brief, against **an external fan-maintained SpaceCraft
database/tool site** — and then went a critical step further: cross-checked
every finding against `data.cdb.json`, a CastleDB export pulled directly from
the game's own data files. **Every numeric stat spot-checked matched exactly**
between that external tool and the real game files — it's evidently generated
from (or kept in tight sync with) the same source, not independently
maintained fan data. The full raw results live in the session (not committed
— summarized here); anything below sourced from that external tool should be
treated as ground truth, not a fan estimate.

**Corrections to Phase 1's Hull data** (all now the actual game numbers, not
sheet transcriptions):
- Titanium 16x6x2's Heat Cap really is **176**, not 16 — confirmed a
  spreadsheet typo, not a mystery. Fixed.
- A **9th Hull stat existed all along that Phase 1 never captured**: `Parts
  Heat Interface` — present on almost every Hull item, and (per the game's
  own design notes on this stat) hand-authored per item, not derivable from
  anything else, so it has to be data, not computed.
- **Alloy X has 11 variants, not 9** — two more (`12x6x4`, `16x6x4`) exist on
  the site with stats byte-for-byte identical to their `x2` counterparts
  (likely unfinished/placeholder data on the game's side, included anyway).
  Neither is in our crafting item database yet — flagged "no cost data" in
  the catalog rather than hidden.
- Confirmed, not a gap: **Steering doesn't exist on any Hull item** in the
  game's own data. It only exists on Engine and Wing parts (as `Steering
  Strength`). Phase 1's blank Steering-for-Hull was already correct.
- **Solid Frame material has no System Support (SP) stat at all**; **Alloy X
  material has no Decoration Capacity stat at all** — both confirmed
  material-level omissions in the source data, not scraping gaps.
- Excluded from the planner (not real player-obtainable content, per the
  investigating session's own recommendation): a debug-only 7th Engine
  (`"Shark" Thruster`, internal id `ThrusterDebug`, 10-20× every other
  engine's stats) found only in the game files, and a deprecated
  `Ship Hull Wreck Only` hull tier (old Levinium/"Platinium" pieces, no
  longer craftable, shipwreck-salvage only).

**Full stats added for every other Ship Parts category** (Cockpit, Engine,
Weapon, Shield, FTL Module, Wing, Ammunition, Inventory Module, Battery,
Module, Power Generator, Radar, Light, Tool Special, Control Module, Heat
Module, Heat Tools, Power Tools, Shuttle, Booster — 107 items) plus one
entirely new category not previously in our database, **Ship Decorative**
(pure Deco-budget parts: Big Intake Vent, Intake Vent, Round Hatch). ~17 of
these 107 items are new discoveries with no crafting-cost data in our
database yet. Originally flagged "No cost data" and shown anyway (matching
Phase 1's stats-pending badge convention); revised per user request to hide
these from the catalog entirely instead, since a part nobody can price or
craft isn't useful to see in a build planner — see "Post-v2.0 refinements"
below. Two weapons (`Single-Tube Missile
Launcher`, `8-Tube Missile Launcher`) turned out to be secretly dual-mode (a
mining fire mode and a combat fire mode with different stats) — modeled
explicitly (`ShipPartDef.modes`) rather than blended into one row the way
the external reference tool's own item page displayed it; this planner
defaults every dual-mode weapon to its combat ("attack") mode stats, a
documented simplification (no per-weapon mode selector yet).

**The real mechanic, not a re-derived guess**: every part either provides
`System Support` (Hull, Cockpit, Wing) or consumes `System Requirements`
(everything functional — Engine, Weapon, Shield, FTL, Battery, ...). If a
ship's total Requirement exceeds its Support, `System Efficiency` drops —
and per the game's own dev-authored stat description, the real consequence
is specifically about **heat evacuation getting worse**, not a vague
"penalty," which lines up with how Efficiency feeds into the heat
simulation. This mechanic, and the formulas below, were recovered from
the external reference tool's own (client-side, i.e. inspectable) JS bundle and then
independently re-confirmed constant-for-constant against the real game
files' `constant` sheet — full match.

**Data model** (supersedes Phase 1's):
- `HullStats` gains `partsHeatInterface`; all 50 Hull items now have real stats (none left `null`, though the type stays nullable for forward-compat).
- `ShipPartDef` (static, `data/shipParts.json`, 107 items across 21 categories): `{ key, itemName, category, stats: Record<normalizedKey, {value, unit}>, modes? }` — a generic bag rather than a rigid per-category interface, since categories have wildly different, mostly-optional fields; an empty `stats` object is itself a confirmed fact for a handful of items (Ammunition, Module, a few individual items), not a collection gap — the real game files carry no function/combat stats for them either.
- `ShipBuild.pieces` (Hull-only) renamed to `ShipBuild.parts: Record<key, quantity>` — one flat namespace across Hull and every other category, since the game's own formulas don't distinguish "hull-specific" from "other part" stats internally (a persisted-data migration handles old Phase 1 saves).
- `shipFormulas.ts` (pure, unit-tested against two documented live test builds from the external reference tool, independently hand-verified before being trusted): `systemEfficiency`, `integrityPercent`/`effectiveHull` (both derive from a shared `frame≤0 ? 0 : clamp(2 − 0.0028×weight²/frame, 0, 2)` helper), `shipPoints`, `heatInterfaceShip` (a concave power-law of the raw Parts Heat Interface sum — **not** a linear sum, unlike everything else), `attenuatedThrust`/`attenuatedBoostThrust` (multi-engine diminishing returns: sort descending, apply `0.8^i`), `maxSpeed`/`maxBoostSpeed`/`maneuverability`, `isUnderpowered`.
- `shipLogic.ts`'s `computeShipTotals(parts)` replaces `computeHullTotals`: resolves each selected part (Hull or otherwise) to a normalized stat bag, applies the game's "sum every numeric stat, no exceptions" blanket rule, then runs the sums through `shipFormulas.ts` for the derived ship-level stats. Power production is bucketed Solar vs. Generators by category (`Power Tools` vs. `Power Generator`) since the source formula gates production by an item "production mode" tag we don't have direct visibility into — a reasonable, documented inference from category naming.

**Known gaps intentionally left for a future pass** (confirmed real by the
game's own `constant` sheet, but not implemented — either the consuming
formula wasn't recoverable, or it's a genuinely separate feature):
- The full stepped heat-transfer simulation ("Time to overheat," environment-
  dependent natural heat exchange) — this planner surfaces Heat
  Generated/Dissipated/Net as informational totals instead of predicting an
  overheat time, since the real thing is a small time-stepped simulation
  loop, not a closed-form formula.
- **Acceleration** (separate from max Speed), and **three more travel-medium
  speed models** beyond "Space" (Orbit, Liquid/underwater, Combat) — real
  constants confirmed to exist, consuming formulas not recovered.
- **Overheating causes real Hull damage** in the actual game (confirmed
  constants: `HullHeatDamageScale`/`HullHeatDamagePower`) — not modeled here.
- A second progression-gating mechanic, **Exploration/Technology Level**
  requirements (on top of the existing Permit-based "blueprint ownership"
  concept), found on ~11 items (FTL engines, some cockpits/radars/generators).
  Not surfaced in this planner yet.
- `Integrity` has a real hard floor at 20% in the actual game engine, and
  three warning thresholds exist for System Support/Integrity/Maneuverability
  — none of this UI-level polish is implemented yet.

**Files**: `features/shipPlanner/{types.ts, store.ts, shipLogic.ts, shipFormulas.ts, statLabels.ts, data/{hullFrames.json, shipParts.json, index.ts}, components/{BuildSelectorBar,PartCatalog,ShipTotalsPanel}.tsx, __tests__/{shipLogic,shipFormulas}.test.ts}`, `views/ShipPlannerView.tsx`, `data/itemInfo.ts`.

**Verified**: `npm run typecheck`/`npm run test` pass (126/126). The two
documented test builds from the external reference tool are encoded as golden regression
tests in `shipFormulas.test.ts` and `shipLogic.test.ts` — if a future change
breaks one, re-derive by hand before "fixing" the test. Also verified live
end-to-end (built + launched under Playwright's Electron driver + `xvfb-run`):
reproduced the documented golden build (`Steel 4x3x1` + `"Cart Pusher"
Thruster` + `Fusion Generator`) in the actual running app and confirmed every
displayed number matches exactly — Requirement/Support 400/96, System
Efficiency 1.0%, Ship Points 45, Speed 7.18, Boost Speed 32.18,
Maneuverability 25.04, Hull 19/10. Also confirmed the catalog correctly
renders all 28 sections (7 Hull materials + 21 part categories), the
"No cost data" / "no stats exposed" flags, and the dual-mode weapon display.

---

<details>
<summary>Original draft (superseded above, kept for reference)</summary>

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

</details>

---

## Item 2 — Base Building rework

### 2a. Recipe designation + real output/hr, generalized to all crafting machines ✅ *Done*

**Approach**: introduce one shared, read-only reference-data boundary between
`basePlanner` and `craftingCalculator` (the first time these two features share
data beyond the one-shot handoff): `src/renderer/src/data/machineRecipes.ts`,
importing only from `craftingCalculator/data`'s public `index.ts` (never reaching
into its `store.ts`/`craftLogic.ts` internals). Exposes `recipeOptionsForMachine(name)`
(one `{key, itemName, recipeIndex, recipe}` entry per matching recipe, `key`
using craftingCalculator's `recipeKey` scheme so a placed building's chosen
recipe is addressed the same stable way blueprint ownership is) and
`outputPerHour(recipe)` (raw output/hour for one specific recipe). Both
already respect `isItemVisible`/`isRecipeAvailable` (Item 4's hidden/gated
content) since they're built on the same `entriesForMachine` used by
`bestOutputPerHour`.

`BuildingDef.config` gained `RecipeConfig { type: 'recipe', field, default: '' }`
(resolved dynamically against `machineRecipes`, unlike Smelter's static
`VariantConfig` options map — `default: ''` means "not chosen yet" rather
than guessing). Applied to the 5 buildings with real, matching Crafting
Calculator recipes and no other config: Assembler, Factory, Chemical
Factory, Crystallizer, Bottling Plant. **Not** applied to Smelter (already
has its own working `VariantConfig`) or Xenic Farm (already has an
`OptionsConfig` for lighting/temperature — the current one-config-per-building
model can't combine two simultaneously; Xenic Farm's Seed Extractor recipe
designation is deferred until that's needed). Recycling Plant was also
skipped — it has zero matching recipes now that Recycling was excluded
entirely from `items.json` (see the chance-based-output note above).

UI: `FloatToolbar.tsx`'s existing per-instance settings panel (already used
for Smelter's variant dropdown) gained a `config.type === 'recipe'` branch —
a `<select>` of every option from `recipeOptionsForMachine(BUILDING_TO_MACHINE[def.name])`,
plus the computed output/hr and an `OwnershipBadge` for whichever recipe is
selected (reusing Item 4's shared display primitive). Verified live:
placing an Assembler and picking "Wire" showed "80 Wire/hr" correctly.

**Open decision resolved**: single recipe per placed instance (matches
Smelter's one-variant pattern), not multiple simultaneous.

**Files**: `src/renderer/src/data/machineRecipes.ts` + test (extended, not new — it
already existed as a foundational task). `basePlanner/types.ts` (`RecipeConfig`),
`basePlanner/store.ts` (`placeBuilding`'s recipe-config default), `data/buildings.json`
(5 buildings tagged), `components/FloatToolbar.tsx` + `basePlanner.css`.

### 2b. Combined output view across bases + "feeds into" linkage ✅ *Done*

**Approach**: minimal, explicit, user-declared graph — no automatic inference exists or is feasible today.

**Data model**: `LayoutLink { id, fromLayoutId, toLayoutId, note? }`, stored as `layoutLinks: LayoutLink[]` on `LayoutsState`. `addLayoutLink`/`removeLayoutLink` in `store.ts`; `deleteLayout` now also drops any link pointing at the deleted layout, so a link can never dangle on a layout that no longer exists. `computeLayoutOutputRates(layout)` in `layoutLogic.ts` sums output/hour per item across every recipe-designated machine (2a) placed in one layout, resolving each placed building's chosen `RecipeConfig` value via a new `outputRateForRecipeKey(key)` in the shared `data/machineRecipes.ts` boundary (keeps the "basePlanner never reaches into craftingCalculator directly" rule intact). `computeCombinedSummary(layouts)` generalizes `computeSummary` + `computeLayoutOutputRates` across however many layouts the caller passes in — the "combined totals" section feeds it every layout marked `active` (Item 3), reusing that field rather than inventing a second "which bases count" concept.

**Bug found and fixed along the way**: `newLayout`/`duplicateLayout` built their next `layoutsState` from scratch instead of spreading the existing one, so creating or duplicating a layout would have silently wiped `layoutLinks` (and any other future top-level field). Fixed to spread `...st.layoutsState` like every other action already does.

**"Feeds into" view**: per link, shows the `from` layout's output rates (`computeLayoutOutputRates`) side by side with the `to` layout's build materials (`computeMaterialsTotals`, already existed) — the player reads both lists and judges the balance themselves. No automatic supply/demand matching, per the resolved open decision below.

**UI**: `components/CombinedOutputView.tsx`, a modal (opened via a "Combined Output & Links" button in `BasePlannerView`'s header) mirroring `BlueprintManager`'s overlay/panel chrome — combined totals up top, then existing links with a delete button each, then an add-link form (from/to layout selects + optional note).

**Verified live**: two layouts, one Assembler producing Wire (80/hr) marked active in Layout 1, a Warehouse marked active in Layout 2 — combined totals correctly showed both layouts' power/footprint/counts summed and "Wire 80/hr"; linking Layout 1 → Layout 2 showed Layout 1's "Wire 80/hr" next to Layout 2's actual build materials; removing the link worked.

**Files**: `basePlanner/types.ts` (`LayoutLink`), `store.ts` (link CRUD + the `newLayout`/`duplicateLayout` fix), `layoutLogic.ts` (`computeLayoutOutputRates`, `computeCombinedSummary` + tests), `data/machineRecipes.ts` (`outputRateForRecipeKey` + tests). New `basePlanner/components/CombinedOutputView.tsx`. Modified `views/BasePlannerView.tsx` (open button) and `basePlanner.css`.

**Open decision resolved**: documentation/visualization only (labeled graph + combined totals + side-by-side output/needs lists) — no true supply/demand balance calculator, deferred to v2.x as planned. `activeLayoutId` ("open in editor") was left untouched; the combined view reuses Item 3's separate `active` field instead.

---

## Item 3 — Auto-populate Crafting Calculator machines from active bases ✅ *Done*

**Approach**: one-shot "Sync from active bases" button in Crafting Calculator, consistent with the existing one-shot handoff pattern — not continuous auto-sync.

**Data model**: `Layout.active?: boolean` (simple boolean, distinct from `activeLayoutId` which means "open in the editor" — a toggle checkbox next to the layout selector in `LayoutBar.tsx`, and a `★` marker in the dropdown's own options). `summedBuildingCountsAcrossActiveLayouts(layouts)` in `layoutLogic.ts` sums `computeSummary(layout.data).counts` (building key → placed count) across every `active` layout, reusing the existing per-layout counting logic rather than re-walking `placed`/`overlayCounts`. `store/machineSync.ts`'s `syncMachineCountsFromActiveBases()` maps each building key → `BuildingDef.name` → machine name via `BUILDING_TO_MACHINE`, then calls the active Crafting Calculator plan's `setMachineCount` for each matched machine.

**Manual-operation exclusion**: machines in `MANUAL_OPERATION_MACHINES` (currently just Seed Extractor) are excluded from the sync entirely, per that set's own documented contract — a building count doesn't represent parallel automated throughput for a machine the player has to work by hand.

**Verified live**: placed 2 Assemblers in a layout, marked it "Active base," clicked "Sync from active bases" in Crafting Calculator — got back `Assembler: 2`, exactly matching the placed count.

**Files**: `basePlanner/types.ts` (`Layout.active`), `store.ts` (`toggleActive`), `components/LayoutBar.tsx` (toggle + dropdown marker), `layoutLogic.ts` (`summedBuildingCountsAcrossActiveLayouts` + test). New `store/machineSync.ts` + test. `views/CraftingCalculatorView.tsx` (sync button + result alert).

**Open decision resolved**: sync-conflict behavior — overwrites `machineCounts` only for machines matched to an active-base building; any other machine name (including one with a stale count from a since-deactivated base) is left completely untouched, so a manual entry for an unmatched machine (like `"Seed Extractor"`) is never wiped by a sync.

---

## Item 4 — Blueprint ownership system ✅ *Done*

**Approach**: global (account-wide), not per-plan — matches how blueprint ownership works in-game.

**Data model**: stable recipe key = composite `"${itemName}#${recipeIndex}"` (avoids migrating `items.json` to add real ids; reordering recipes in `items.json` would silently reassign ownership — documented on `recipeKey()`). `craftingCalculator/blueprintStore.ts`: `{ ownedRecipeKeys: Set<string> }`, persisted via `STORE_FILES.blueprintOwnership`. Migration: defaults to **all owned** for both upgrading and new users (a persisted-but-empty array from an explicit "mark all unowned" is respected as-is, not treated as "missing").

**Gating**: `bestOwnedRecipeIndex()` lives in `blueprintStore.ts` (not `dataAccess.ts`) — `blueprintStore.ts` already imports from `dataAccess.ts` for `recipeKey`, so putting the ownership-aware selector there instead of the reverse avoids a circular import; `dataAccess.ts`'s own `bestRecipeIndex()` stays ownership-agnostic. It prefers the highest-gain recipe among owned + currently-available ones, falling back to plain `bestRecipeIndex()` if an item has zero owned recipes — so auto-selection/auto-plans never break, just fall back to a recipe the UI flags as unowned rather than gating on it. Wired into every auto-selection call site: `ItemCard.tsx`, `store.ts` (`qtyFor`/`selectedRecipeFor`), `planSummary.ts`, `craftLogic.ts` (`resolveCraftTree` + `buildCraftsRequired`), and `data/itemInfo.ts`'s `bestRecipeInputs` (so Ship Planner's cost estimates agree with the Crafting Calculator's own selection).

**UI**: `OwnershipBadge` sits in each `RecipeBlock`'s machine-row (not the absolutely-positioned corner like "IN USE", to avoid overlapping it) — flags unowned recipes without hiding them. `HideUnownedToggle` + a "Manage Blueprints" button sit in a new toolbar row in `CraftingCalculatorView.tsx`, just below the search box. `components/BlueprintManager.tsx` — a modal (mirrors `SettingsDialog`'s overlay/panel chrome) listing every visible item's available recipes with per-recipe ownership checkboxes, a filter box, and bulk "Mark all owned"/"Mark all unowned" buttons. Respects the same `isItemVisible`/`isRecipeAvailable` filtering as everywhere else — no point managing ownership of debug-only/Cannot_Unlock content.

**Files**: new `craftingCalculator/blueprintStore.ts` (`bestOwnedRecipeIndex` added), `components/{useOwnedRecipes.ts,OwnershipBadge.tsx,HideUnownedToggle.tsx,BlueprintManager.tsx}`, tests. Modified `dataAccess.ts` (`recipeKey`/`recipeFromKey`), `craftLogic.ts`, `store.ts`, `planSummary.ts`, `itemInfo.ts`, `ItemCard.tsx`/`RecipeBlock.tsx`, `CraftingCalculatorView.tsx`, `ShipTotalsPanel.tsx`/`PlanSummaryPanel.tsx` (added `ownedRecipeKeys` to memoization deps, since ownership is read outside React's data flow).

---

## Item 5 — Better image recognition for Corp Requests (offline pipeline improvements) ✅ *Done*

1. **Surface confidence scores** ✅ *Done*. `recognizeText()` in `src/main/ocr.ts` now returns `{ text, confidence, words: [{text, confidence}] }` instead of a plain string (Tesseract's whole-page score plus every recognized word's own score). Threaded through the `ocr:recognize`/new `ocr:recognizeBatch` IPC channels and preload `OcrApi` (the `OcrResult`/`OcrWord`/`OcrError` shapes are duplicated in `src/preload/index.ts` rather than imported from `src/main/ocr.ts` — `preload/index.d.ts` is included in the renderer's tsconfig project, which doesn't include `src/main`, so a cross-project type import fails tsc's project-reference check even though it's erased at compile time).

   `importParsing.ts` gained `confidenceForField(words, fieldValue)` and `computeFieldConfidences(parsed, words)` as a **separate enrichment step** over the existing, still-pure `parseCardText()` — deliberately *not* implemented by tracking character/line offsets through `splitIntoCardBlocks`/`parseCardText`'s string slicing. That approach was tried first and abandoned: trimming and block-splitting shift line indices in ways that are easy to get subtly wrong, and a wrong attribution is worse than none (it points the user at the wrong field). Instead, confidence is found by text-matching: the lowest confidence among every OCR word that's also a token of the parsed field's own value. Conservative rather than exact — two fields that happen to read the same number would each see the more cautious of the two scores — but robust to the parsing pipeline's own trimming/splitting.

   `ImportRequestsModal.tsx`: a `ConfidenceFlag` (⚠, threshold 70) next to title/level/currency/tokens/xp/each item row, plus the whole-image OCR confidence shown next to each screenshot's "N cards found" status line.

2. **Region-based cropping** ✅ *Done*, once real screenshots became available to calibrate against. The user provided 5 real full-screen (5120x1440) captures of the Corp Requests panel across varied content states (an exact 2-card fit; three different scrolled 3-card states; one card with 6 items). Pixel-analyzing them (scanning for the panel's distinct amber border color, `rgb(255,184,15)`) found the panel's horizontal bounds pixel-identical across every single screenshot (x: 2210-2909, 699px), and its vertical bounds centered on an unchanging point (719.5, coincidentally this resolution's own screen-center of 720) with a height that varies by content but caps at a real maximum (553px) once there's more than fits — confirmed by that same 553 recurring exactly across all 4 differently-populated scrolled examples. New `src/main/ocrRegions.ts`: an explicit per-resolution calibration table (not a scaling formula) mapping `{width, height}` → a `PixelRect` per named `OcrRegion` (`'corpRequestsPanel'` today), read directly off the *decoded image's own* pixel dimensions rather than any user-facing setting — screen resolution never needs manual configuration, since the bytes are already self-describing. An uncalibrated resolution returns the original bytes unchanged, falling back to the pre-existing whole-image OCR rather than guessing via an unverified scaling assumption (deliberately conservative: two plausible scaling models — fixed-size-centered vs. proportional-to-resolution — were both consistent with the one calibrated resolution, and shipping either as a formula without a second real data point to distinguish them risked silently clipping real content at some other resolution). `recognizeText()`/`recognizeBatch()` in `src/main/ocr.ts` gained an optional `region?: OcrRegion` parameter (threaded through the IPC channels and preload `OcrApi`) applied *before* the existing upscale/greyscale preprocessing; omitted by every caller that doesn't have one fixed calibrated target (the overlay tool's `window.ocr.recognize(bytes)` call is untouched — still whole-image, unaffected by this at all), and passed as `'corpRequestsPanel'` only from `ImportRequestsModal.tsx`.

   **Verified against a real screenshot, both wins and an honest limitation found**: the crop reliably eliminates all the unrelated on-screen text a full-screen capture drags in (a different, unrelated "SPACEKORN COMPLETIONIST" contract panel, the FPS/CPU/GPU counter, and swaths of misread 3D-scene noise) — a real robustness win, since that ambient text is a genuine risk of corrupting `splitIntoCardBlocks`'s marker-based splitting on some other screenshot even if it happened not to on this one. It is **not**, however, a strict per-line accuracy improvement: on this same test image, one item line ("Small Cargo Hold x6") read correctly in the whole-image pass but came out corrupted in the cropped pass, almost certainly because Tesseract's automatic page-segmentation behaves somewhat differently with a different amount of surrounding context — an inherent OCR-engine sensitivity, not a bug in the crop logic. Processing time was also roughly the same either way in this run (both images get upscaled to the same target width before Tesseract runs, per the existing `OCR_TARGET_WIDTH` preprocessing), so speed isn't the benefit here — noise elimination is. Two more pre-existing quirks surfaced during this same test, unrelated to cropping and not fixed here: icon-glyph OCR residue occasionally survives as leading letters on an item name (`"Flywheel Battery"` → misread digit "6" as "B" in its quantity, unrelated to the crop), and a screenshot's very first card block always inherits the panel's own "CORPORATION REQUESTS" header text as part of its title line, since nothing marks that header itself as a delimiter. Worth a look someday, out of scope for this pass.

3. **Parallelize multi-image import** ✅ *Done*. New `recognizeBatch(imagesBytes)` in `src/main/ocr.ts` using a small pool (`BATCH_POOL_SIZE = 4`) sharing the same worker-creation/preprocessing code as the single persistent worker; each pool worker pulls the next unprocessed index off a shared counter (no separate queue/scheduler needed), so results land in the same order as the input regardless of which worker produced them. A per-image failure (e.g. a corrupt/non-image file) is caught **inside** that loop and returned as an `{ error }` entry rather than left to reject the whole `Promise.all` — otherwise one bad file in a multi-file selection would have silently discarded every other image's already-completed results too. Falls back to the single persistent worker for 0-1 images. New `ocr:recognizeBatch` IPC channel + preload method; `ImportRequestsModal.tsx`'s `handleFiles` now sends every selected file in one `recognizeBatch` call instead of awaiting `recognize()` once per file in a loop.

**Verified live**: since no real corp-request screenshots were available, verification used real screenshots of the app's own UI (still genuine Tesseract OCR, just not a game card) — a batch of 2 valid images + 1 corrupted "image" (a text file with a `.png` extension) came back with the 2 valid images correctly recognized (distinct confidence scores, 92% and 79%) and the corrupt file isolated as its own error row, with the other two results intact.

**Files**: new `src/main/ocrRegions.ts` + `__tests__/ocrRegions.test.ts` (4 tests: calibrated crop, unrecognized-resolution fallback, both directions of `hasCalibration`). Modified `src/main/ocr.ts`, `src/main/index.ts` (IPC channels), `src/preload/index.ts`/`index.d.ts`, `corpRequests/importParsing.ts` + test, `components/ImportRequestsModal.tsx` + `corpRequests.css`. `npm run typecheck`/`npm run test` pass (177/177, up from 173).

**Sequencing note**: do this before item 6 — the overlay tool's polling loop reuses/extends this same OCR worker infrastructure, so stabilize it once here first. The batch-pool work above directly satisfies that.

---

## Item 6 — Game-monitoring/overlay tool (OCR-only, stretch goal) ✅ *Done*

**Approach**: screen-capture + OCR only, per confirmed decision. No memory-reading design.

**Window architecture**: a second, separate `BrowserWindow` (`src/main/overlay.ts`) with `{ transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true }` + `setIgnoreMouseEvents(true, { forward: true })` for click-through by default, with an explicit checkbox in the overlay's own UI to flip it off when the user needs to click its controls (a hover/drag-region auto-detect scheme was considered and dropped as unnecessary complexity for a v2.0 first pass). Not a new tab: no multi-entry vite config was added (`electron.vite.config.ts` untouched) — `main.tsx` branches on a `?overlay=1` query param appended to the same renderer bundle URL/file, rendering `OverlayWindow` instead of `App`. Closing the main window also closes the overlay (`mainWindow.on('closed', ...)` calls `setOverlayVisible(false)`), since `window-all-closed` only fires once *every* window is gone and the overlay shouldn't be able to outlive the main app.

**Capture loop — revised from the original draft**: screen/window enumeration (`desktopCapturer.getSources()`) and the OCR call (`recognizeText()`, item 5's pipeline) both still run in main, exposed via IPC — but the actual pixel capture itself (`getUserMedia` + an offscreen `<canvas>`, `features/overlay/capture.ts`) has to run in a renderer, since video capture is part of Chromium's WebRTC stack, which doesn't exist in Electron's main process at all. Given that, the poll timer lives in the overlay renderer itself (a plain `setInterval` while the window is mounted) rather than the main process pushing capture-tick events over `webContents.send()` as originally sketched — simpler, and avoids a round-trip for something the renderer already has to drive. Capture-on-demand ("Capture Now" button) is the default; continuous polling is an explicit dropdown (Off/5s/10s/30s/60s), matching the confirmed off-by-default decision.

**Data model — split into two files, not one**: the roadmap's original `OverlayState { enabled, pollIntervalMs, captureRegion?, lastSnapshot? }` sketch would have two independent writers touching the same file — the main window's visibility toggle, and the overlay window's own settings — and every persisted store in this app follows a strict one-file-one-writer rule (Zustand's `persist` does a full overwrite on every save, not a merge, so two writers on one file silently stomp each other's fields). Split accordingly:
- `overlay.json` (`STORE_FILES.overlay`, new `features/overlay/store.ts`, Zustand + persist): `pollIntervalMs`, `captureSource: {id, name} | null`, `lastSnapshot: InventorySnapshot | null`. Owned exclusively by the overlay window — the main window never mounts this store.
- `overlay-window.json` (`STORE_FILES.overlayWindow`, plain JSON via `readStore`/`writeStore`, same pattern as `windowState.ts`): just `{ enabled }`, written exclusively by main whenever the overlay is shown/hidden, read once at launch to auto-reopen it if it was left open at last quit.

`captureRegion` narrowed to source-level selection (`desktopCapturer`'s screen/window list, thumbnails included) rather than an arbitrary sub-rectangle crop — a full region-selector UI is a materially bigger feature and out of scope for a stretch goal's first pass; picking "this window" vs. "the whole screen" covers the common case.

**`InventorySnapshot` parsing**: new `features/overlay/inventoryParsing.ts` (pure, unit-tested, 10 cases) reuses the "Name x<qty>" per-line convention already verified for Corp Request card item rows (`corpRequests/importParsing.ts`) — the only inventory-adjacent text layout this app has real evidence for — matching against the full known-item universe (`allKnownItemNames()`, new export on `src/renderer/src/data/itemInfo.ts`, the shared read-only `craftingCalculator` boundary) so unrecognized OCR noise is dropped rather than guessed at.

**Files**: new `src/main/overlay.ts` (window lifecycle + IPC), `features/overlay/{types.ts, store.ts, inventoryParsing.ts, capture.ts, components/OverlayWindow.tsx, overlay.css, __tests__/inventoryParsing.test.ts}`. Modified `src/main/index.ts` (registers overlay IPC, restores on launch, closes overlay with the main window), `src/main/store.ts` (two new `STORE_FILES` entries), `src/preload/index.ts`/`index.d.ts` (`overlayApi`: `getSources`/`isVisible`/`setVisible`/`setClickThrough`), `main.tsx` (`?overlay=1` routing), `App.tsx` (a small toggle button next to the settings gear), `src/renderer/src/data/itemInfo.ts` (`allKnownItemNames()`).

**Verified**: `npm run typecheck`/`npm run test` pass (173/173, up from 163). Live-verified under `xvfb-run` with a transient Playwright Electron driver against the built app (same technique as Item 7): toggling the button in the main window opens a real second `BrowserWindow`; `desktopCapturer` returns a genuine "Entire screen" source (confirmed via a direct IPC call, real PNG thumbnail included) even in this headless container; selecting that source, clicking "Capture Now", and letting the full pipeline run (`getUserMedia` → canvas → PNG bytes → `recognizeText()` → `parseInventorySnapshot()`) completes end-to-end with no errors and records a snapshot; the click-through checkbox and the overlay's own close button (which also closes the second window and clears the main window's toggle state) both work.

---

## Item 7 — Bulk show/hide plan cards & breakdown (Crafting Calculator) ✅ *Done*

**Approach**: a single toggle button in the "Crafting Plan" panel header that shows/hides, together, every flagged (in-plan) item's recipe card (in the item browser grid below) and its full breakdown (in the plan summary above) — scoped only to plan items, leaving any other manually-revealed card untouched. Flags, doesn't gate: reuses the existing per-card reveal (`revealedCards`, local state in `CraftingCalculatorView.tsx`) and per-item breakdown (`breakdownEnabled`, in the plan store) mechanisms rather than introducing a new visibility concept — this button just bulk-applies both at once. Button state is derived (`allPlanCardsShown`), not separately tracked, so it can't drift out of sync with the underlying reveal/breakdown state.

**Files**: new `setAllBreakdown(enabled)` action in `craftingCalculator/store.ts` (mirrors the existing `toggleBreakdown`, but sets `breakdownEnabled` to all of `flagged` or `[]`). `views/CraftingCalculatorView.tsx`: reads `flagged`/`breakdownEnabled` from the store, computes `allPlanCardsShown`, and a `toggleAllPlanCards()` handler that bulk-updates both `revealedCards` and calls `setAllBreakdown`. Reused the existing `.btn` class (`craftingCalculator.css`) — no new CSS needed.

**Verified**: `npm run typecheck`/`npm run test` pass (101/101). Also verified live — built the app and launched it under Playwright's Electron driver (`_electron.launch`) with a virtual display (`xvfb-run`), since this is a headless environment: flagged an item, confirmed the button reads "Show all plan cards" → click reveals the item's card in the grid and expands its breakdown tree in the plan panel (button now reads "Hide all plan cards") → second click reverses both (card disappears from the grid, breakdown collapses).

---

## Post-v2.0 refinements (user feedback pass)

A round of small fixes and polish requested after using the shipped v2.0 feature set, covering Ship Planner, the overlay tool, and Base Planner.

- **Ship Planner: hide parts with no cost data instead of flagging them.** Reverses the original flag-don't-hide call for this specific case: a part nobody can price or craft (e.g. `Large Pressure Chamber`) isn't useful to see in a build-cost planner, so `PartCatalog.tsx` now filters `HULL_FRAMES`/`SHIP_PARTS` by `itemExists()` before grouping, and the "No cost data" badge/tooltip is gone entirely rather than shown. A part already added to a build *before* this change (or restored from an old save) still shows up in the new Added Parts summary below, with a working Remove button — nothing gets silently stuck in a build with no way to see or remove it. `noCostDataPieceCount` in `shipLogic.ts` is unchanged (still correct for that grandfathered case), just its comment updated.
- **No more naming the external reference site anywhere.** Every mention of the specific fan-maintained SpaceCraft database/tool site used during Ship Planner data collection — a UI tooltip (the "No cost data" badge, now moot per the point above), and several code comments and roadmap passages describing data provenance — was reworded to a generic "an external reference tool"/"external fan-maintained site" description. The provenance narrative itself (what was cross-checked against what, and why it's trustworthy) is preserved; only the specific site name is removed, from both the app and this document.
- **Overlay: visible "Overlay" label, not just an icon.** `App.tsx`'s toggle button was an unlabeled ▢ glyph; it now reads "▢ Overlay" (new `.app-tabbar-overlay-btn` CSS override for auto-width instead of the settings-gear's fixed 32×32 square).
- **Overlay: fixed a real click-through deadlock.** The overlay window and its own click-through checkbox both defaulted to click-through **on**, which is a dead end — `setIgnoreMouseEvents(true)` makes every click, including one on the checkbox meant to turn it back off, fall straight through to whatever's behind the window. There was no way back short of closing the whole overlay from the main window. Fixed by defaulting to **interactive** (not click-through) instead, so the overlay's controls work immediately when it opens; click-through is now a deliberate opt-in once the user is done configuring it. As a genuine escape hatch for when click-through *is* on, added a global shortcut (`Ctrl+Shift+O`, via Electron's `globalShortcut`, registered app-wide only while the overlay window exists and unregistered on close/quit) that toggles it regardless of window focus — which matters specifically because a click-through/unfocused window can't otherwise receive any input at all. `src/main/overlay.ts` is now the source of truth for click-through state (`clickThroughEnabled`, `isOverlayClickThrough()`), broadcasting every change to the overlay renderer over a new `overlay:clickThroughChanged` IPC event so the checkbox stays in sync regardless of whether the checkbox or the shortcut triggered it. New `overlay:isClickThrough` IPC query + `overlayApi.onClickThroughChanged()` preload subscription (this app's first push-based, as opposed to request/response, IPC channel).
- **Ship Planner: editable Added Parts summary.** New `components/AddedPartsList.tsx`, rendered in `ShipTotalsPanel.tsx` between the stat sections and "Build cost" — lists every part currently in the active build (name resolved via `HULL_FRAMES_BY_KEY`/`SHIP_PARTS_BY_KEY`, sorted alphabetically) with its quantity in an editable number input and a Remove button, both wired to the existing `setPartQty()` store action (`setPartQty(key, 0)` already deletes the entry, so Remove needed no new store logic). Separate from `PartCatalog.tsx`'s own per-row quantity inputs, which are scoped to whichever category `<details>` happens to be expanded — this gives one place to review and adjust everything already added without hunting through the full catalog.
- **Base Planner: "Active base" toggle restyled to match the other buttons.** `.layout-active-toggle` (`LayoutBar.tsx`) was bare text next to real button-styled siblings ("+ New", "Duplicate", "Rename", "Delete"). Given the same background/border/border-radius/padding/font treatment as `.base-planner-view button`, plus a teal `.active` state (matching this file's own existing `.reorder-row.active`/`button.primary` teal-for-active convention) when the current layout is marked active.

**Verified**: `npm run typecheck`/`npm run test` pass (177/177). Live-verified under `xvfb-run` + a transient Playwright Electron driver against the built app: the overlay button reads "▢ Overlay"; no "spacecraft.tools" or "No cost data" text anywhere in the Ship Planner DOM; `Large Pressure Chamber` doesn't appear in the catalog even with every category `<details>` forced open; adding a part shows it in a new Added Parts row positioned before the "Build cost" label, editing its quantity and clicking Remove both work correctly against the real store; the overlay opens with click-through genuinely off (its checkbox is clickable, confirming the window receives input), clicking the checkbox correctly enables click-through, and an external toggle (the same code path the global shortcut calls) correctly syncs the checkbox back around via the broadcast; the Base Planner's Active base toggle now computes to the exact same background/border/radius/padding as its sibling buttons.

---

## Post-v2.0 refinements #2

A second feedback round, covering a real overlay-positioning regression, a real inventory-OCR format bug found from actual gameplay screenshots, more Ship Planner table/UI polish, and completing Base Planner's recipe-preselection story for every crafting machine (not just Smelter/Xenic Farm).

- **Overlay button positioning fix.** The Overlay and Settings buttons each had their own `margin-left: auto`, and CSS flexbox splits free space *equally* across every auto-margin sibling in a line rather than letting the first one claim it all — so instead of sitting flush together, an unwanted gap opened up between them. Fixed by wrapping both in a new `.app-tabbar-icon-group` div carrying the single `margin-left: auto`, with a small `gap: 8px` between the buttons themselves.

- **Overlay: inventory OCR now actually recognizes items.** Real screenshots (a Warehouse and a Base Command Center, both showing a building's inventory open) revealed two real bugs, not one:
  1. The game shows each stack as `Name < qty >` — a stepper-style control — not the `Name x<qty>` suffix `inventoryParsing.ts` assumed by analogy with Corp Request cards. The parsing regex is rewritten to locate the *last* run of digits on a line (via a negative lookahead so an earlier number on the same line, e.g. a "18893 / 20000" storage-capacity header, can't be mistaken for an item quantity) and treat everything before it as name text, tolerant of whatever non-digit glyphs OCR actually produces for the stepper arrows rather than assuming literal `<`/`>` characters.
  2. The screenshots also showed the game splits this view into two side-by-side panels — "Your Inventory" (the player's own inventory) docked left, the interacted building's own storage docked right — and the earlier implementation had no way to tell them apart, so a whole-screen capture would conflate both into one snapshot. New `'overlayInventoryPanel'` region in `ocrRegions.ts`: crops to the right quarter of the captured frame before OCR, at any resolution (a coarse, resolution-independent heuristic — the two screenshots confirmed both panels sit at the far screen edges with a wide gap between them, so exact pixel calibration like `corpRequestsPanel` has isn't needed here). `OverlayWindow.tsx`'s capture flow now passes this region; the corp-requests import path is untouched.

- **Ship Planner: Added Parts and Build cost are now collapsible, and restyled to match the Crafting Calculator.** Both sections are wrapped in `<details className="plan-collapsible">` (mirroring `PartCatalog.tsx`'s existing per-category collapse pattern), and both tables were rebuilt on the same `plan-mats-table`/`plan-row`/`plan-header-row`/`plan-total-row`/`plan-cell` class vocabulary the Crafting Calculator's own materials-needed table uses (scoped separately under `.ship-planner-view`, so no cross-tool CSS collision) — replacing what had become two different bespoke table stylings (one for each section) that also didn't match the Crafting Calculator. The Build cost table now shows real per-material Value/Weight columns (via `itemValue()`/`itemCraftWeight()`) and a Total row, matching that table's shape exactly instead of just a flat name/qty list.

- **Ship Planner: "Send to Crafting Plan" button matched to Base Planner's.** Was "Send materials to Crafting Plan"; now reads "📦 Send to Crafting Plan", identical to `GridControls.tsx`'s existing button in Base Planner.

- **Ship Planner: stat coloring against the game's own requirement thresholds.** The roadmap's Phase 2 "Known gaps" list already flagged this as deferred work — done now, and against real constants pulled from the game's own `constant` sheet (`data.cdb.json`), not invented cutoffs: `ShipStatMinIntegrity: 0.2` (a confirmed hard floor — Integrity below 20% now shows red), `ShipStat_WarnSystemSupport: 1.1` and `ShipStat_WarnIntegrity: 0.5` (confirmed early-warning ratios — amber before the red state hits), plus the existing `isUnderpowered` check (Engine Force below ship Weight) now actually colors the Engine Force stat red instead of only showing a text note below it. A third constant in the same sheet, `ShipStat_WarnManeuvrability: 0.6`, is deliberately **not** applied — this planner's `maneuverability()` formula returns an unbounded raw number (e.g. 25.04 in the golden test build), not a 0–1 ratio, and no consuming formula for that constant was recoverable from the data alone, so applying 0.6 to it directly would be a guess dressed up as a fact. New `isIntegrityCritical`/`isIntegrityWarning`/`isSystemSupportCritical`/`isSystemSupportWarning` in `shipFormulas.ts`, wired into `ShipTotalsPanel.tsx`'s `Stat` component via a new `status?: 'critical' | 'warning'` prop.

- **Crafting Calculator: "Hide unowned recipes" toggle restyled** to match the Base Planner's "Active base" toggle from the previous refinement pass — same background/border/padding treatment, teal `.active` state when checked, in the shared `theme.css` (used across tools, unlike the tool-scoped toggles above).

- **Base Planner: recipe pre-selection extended to every crafting machine, and power now genuinely reflects the selected recipe everywhere.** Two related gaps closed together:
  - `Palette.tsx` (the building list you place *from*) had pre-placement selection UI for Smelter (`variant` config) and Xenic Farm (`options` config), but nothing for the five `recipe`-config machines (Assembler, Factory, Chemical Factory, Crystallizer, Bottling Plant) added back in Item 2a — placing one always silently defaulted to "no recipe chosen" regardless of what the player might have wanted, unlike Smelter/Farm. New recipe `<select>` in the palette (mirroring `FloatToolbar.tsx`'s existing post-placement picker), a new `armedRecipeChoice` state slot in `BasePlannerView.tsx`, and a new `recipeChoice` parameter threaded through `placeBuilding()` in `store.ts` so a freshly placed instance starts with the chosen recipe instead of always resetting to empty.
  - Every building's power display — the palette's own preview, the placed-instance tooltip, the per-instance settings panel, and the summary/breakdown totals — previously showed either a static per-building number or a vague "⚡ varies" placeholder for *any* configured building, never anything based on the actual recipe selected. New `recipePower()`/`recipePowerForKey()` in `machineRecipes.ts` (parses the `"4 MA·s"`-style power string craftingCalculator recipes carry, `null` if unmodeled). `layoutLogic.ts`'s power resolver is refactored into a new exported `resolvePower(def, settings, customPower)` — the same function `instancePower()` (used by the tooltip and summary/breakdown totals) now delegates to — with a `recipe`-type branch that uses the selected recipe's real power when modeled, falling back to the building's existing static default otherwise (never silently drops to 0 or nothing). `Palette.tsx` now calls this same function with a settings object built from whatever's currently armed, so the palette's power preview is real for variant/options/recipe buildings, not just a placeholder — this single shared function is what makes "everywhere" true without four separate implementations to keep in sync.
  - **Follow-up, same day**: checked at first against real game data and found every Assembler recipe with modeled power happened to equal Assembler's own static default, and every other recipe-config machine had no modeled power at all — a correct read of what `items.json` held *at the time*, but the user asked the right follow-up question: does the CastleDB export itself actually have this data, even if `items.json` never captured it? It does. Cross-referencing `data.cdb.json`'s `craft` sheet's `autoPowerCost` prop against `items.json` found real, previously-uncaptured power data for **all 9 of Crystallizer's recipes** (10–40, matched 1:1 by recipe inputs) and **4 of Chemical Factory's 22 recipes** (Carbonic Superfuel ×2, Water's Brine Purification recipe specifically — not its other two Water recipes, which the source data genuinely has no power for — and Levinium Ingot), all previously `null`. Populated directly into `items.json` in the same `"N MA·s"` format the existing Assembler/Smelter power strings already use. Deliberately **not** extended to Smelter's remaining `null` entries (e.g. Copper Ingot) found during this same check: Smelter's `power` values are correctly sourced from the Ore/Nugget/Alloy/Crystal *type* system already (buildings.json's variant-power values, confirmed matching Iron Ingot's 4 recipes exactly), and the CDB's Smelter `autoPowerCost` is a flat `4` on *every* Smelter recipe regardless of type — using it to backfill Copper Ingot's gap would silently overwrite the correct type-specific convention with a wrong generic one, so those gaps are left alone rather than "fixed" with the wrong data. Factory, Bottling Plant, and Seed Extractor genuinely have zero `autoPowerCost` entries anywhere in the source data — confirmed absent, not uncaptured.

**Verified**: `npm run typecheck`/`npm run test` pass (192/192, up from 177). Live-verified under `xvfb-run` + a transient Playwright Electron driver: the Overlay/Settings buttons sit exactly 8px apart with no gap; the Assembler palette entry now shows a populated recipe dropdown (255 real options) instead of no picker at all; `Large Pressure Chamber` still correctly absent from the Ship Planner catalog; the Ship Planner's Build cost table genuinely hides when its `<summary>` is clicked and computes to the same border/radius/overflow styling as the Crafting Calculator's materials table; the Base Planner's Active base toggle and the Crafting Calculator's Hide-unowned-recipes toggle both compute to the identical background/border/radius. After the `autoPowerCost` backfill: selecting Crystallizer's Diamond recipe in the palette now shows real `⚡-40` (up from a blank/0 default) — the first end-to-end proof this whole recipe-power mechanism produces a visibly different number against real game data, not just a synthetic test case.

---

## Post-v2.0 refinements #3

A third feedback round: two toggle-button cleanups, a real font mismatch, a correction to the System Support/Efficiency coloring introduced in refinements #2, a layout-stability fix, and a research pass into game-data-confirmed ship validity requirements.

- **Base Planner "Active base" and Crafting Calculator "Hide unowned recipes" toggles: checkbox removed.** Both were a `<label>` wrapping a hidden `<input type="checkbox">`, styled so the teal `.active` border/text already fully conveyed the on/off state — the checkbox itself was redundant, and its own tiny box (`.layout-active-toggle input[type='checkbox']`/`.hide-unowned-toggle input[type='checkbox']`, `margin: 0` only) added nothing visually. Both are now plain `<button type="button">`s with `aria-pressed` carrying the same on/off semantics a checkbox would have, wired to the same store actions (`toggleActive`/`toggleHideUnowned`, both no-arg functions, so switching `onChange`→`onClick` needed no signature changes) via `LayoutBar.tsx`/`HideUnownedToggle.tsx`. The now-dead checkbox CSS rules were deleted from `basePlanner.css`/`theme.css`.

- **Ship Planner: Added Parts/Build cost table font now matches the Crafting Calculator's.** The port done in refinements #2 gave `.plan-cell.name` an explicit `font-family: var(--font-mono)`, but the Crafting Calculator's own equivalent table never sets a font on its data rows at all — they inherit the default body font (Inter); only the header row and numeric `<input>`s are intentionally mono. Item names were rendering in monospace when they should read in the same body font as everything else. Removed the mono override from `.plan-cell.name` entirely (now inherits `--font-body`, confirmed live at `Inter, sans-serif`) and aligned the remaining row styling with the Crafting Calculator's rule shape exactly: `font-size: 12px` now lives on `.plan-row` itself (was `12.5px` on the table container), and `.plan-header-row` gained `border-top: none` to avoid a double border against the table's own outer border.

- **System Support/Efficiency coloring: the "critical" (red) state was wrong, and has been removed.** Refinements #2 mapped "Requirement > Support" (System Efficiency below 100%) to a red/critical state — flagged by direct playtesting as incorrect: a ship stays fully operable below 100% System Efficiency. Re-checked against the game's own data (`data.cdb.json`) rather than guessing a replacement: the `skill` sheet's `StationEditShip` entry is the real ship editor's own validation-message catalog, and it draws a hard line between "Low*" conditions (block saving the ship entirely — `LowIntegrity`, `LowHull`, `LowForce`, `LowSystemSupport`, `LowPowerProduction`, `LowPowerStorage`) and "Warn*" conditions (non-blocking — `WarnSystemSupport`, `WarnIntegrity`, `WarnManeuvrability`). `WarnSystemSupport`'s own text ("your system efficiency will be highly affected, resulting in ship overheating, reduced speed and other troubles") describes exactly the degraded-but-operable behavior confirmed by play — not a build-blocking failure — and no distinct ratio for a harder `LowSystemSupport` threshold exists anywhere in the `constant` sheet or elsewhere in the export. Rather than invent one, `isSystemSupportCritical()` was removed outright and `isSystemSupportWarning()` (still the confirmed `ShipStat_WarnSystemSupport: 1.1` ratio — support under 1.1x requirement) is now the *only* status this stat can show, amber at most, covering the full range including once Requirement has actually exceeded Support. `ShipTotalsPanel.tsx`'s `systemSupportStatus` now only ever resolves to `'warning'` or `undefined`. Integrity's existing critical/warning split is untouched — `ShipStatMinIntegrity` is a distinctly-confirmed hard floor separate from its own warn ratio, unlike System Support, so `LowIntegrity`/`WarnIntegrity`'s two-tier split was already implemented correctly.

- **Ship Planner: fixed stat box layout shift on 2-line wrap.** "Requirement / Support" (and similar `"X / Y"` stats) grid-wraps to 2 lines once either number gets long enough, and without a reserved height that reflow pushed every stat box below it further down the page — enough to cause missclicks on a quantity input/stepper mid-adjustment. `.hull-stat-value` now carries a fixed `min-height` sized for exactly 2 lines at its own `font-size`/`line-height` (confirmed live: `40px` min-height, `20px` line-height, i.e. `16px × 1.25 × 2`) plus `display: flex; align-items: center` so a 1-line value stays vertically centered in the reserved space instead of sitting flush at the top.

- **Ship-part validity requirements: research pass (see chat response for the full answer).** The same `StationEditShip` validation catalog used for the System Support fix above directly confirms a real, hard-coded "exactly N cockpits" rule (`CockpitConsistency: "A ship must have exactly ::count:: cockpit."`) and surfaces several other real requirements this planner doesn't currently model: `HanglingPieces`/`CollidingPieces` (spatial connectivity/collision — not applicable, this planner has no spatial model, by original design), `TooManyItemTag` (a ship can't have more than one of some tagged item category), `MaxDecorativePointsExceeded` (a real cap on Decoration Capacity usage), `LowPowerProduction`/`LowPowerStorage` (a ship needs *some* power production and storage present, not just a non-negative net). None of these are implemented as checks in this planner yet — this pass is data-gathering only; not itself a code change.

**Verified**: `npm run typecheck`/`npm run test` pass (191/191 — one net fewer than the previous 192 count due to `isSystemSupportCritical` being removed rather than fixed in place, with its test cases folded into the remaining `isSystemSupportWarning` coverage). Live-verified under `xvfb-run` + a transient Playwright Electron driver against the built app: both toggles render as checkbox-free buttons with correct `aria-pressed`; a populated Ship Planner materials row's name cell computes to `Inter, sans-serif` (not mono); `.hull-stat-value` computes to a `40px` min-height / `20px` line-height.

---

## Post-v2.0 refinements #4: Ship Planner validity checks

Implements the ship-part validity requirements surfaced by the previous round's research pass, plus a follow-up question about FTL Engines specifically. New `shipValidity.ts` — pure, tested predicate functions, each mapped 1:1 to a confirmed real rule, deliberately not extended beyond what the source data actually confirms:

- **FTL Engine and Shield are both capped at 1 per ship — confirmed via a real bitflag, not inferred.** The `itemTag` sheet's `flags` column is a genuine CastleDB Flags-type field; its own schema names bit 0 `InstallOnce` (`"typeStr": "10:InstallOnce"`). Checking every tag in the sheet, only two carry it: `FTLEngine` (`flags: 1`) and `Shield` (`flags: 1`) — every other tag (Engine, Booster, Battery, weapon tags, etc.) has none. This is exactly the mechanism behind `StationEditShip`'s `TooManyItemTag: "A ship can't have more than one ::tag::."` message from the prior round. Cross-referencing the CDB `item` sheet's `props.tag` field against our own `shipParts.json` confirmed the precise item lists: the 6 "FTL Engine -"/"Advanced FTL Engine -" items (not the Mag-Plasma Tanks or Cosmic Navigator sharing the same "FTL Module" catalog category, which carry no tag), and 8 of the 9 "Shield" category items (not Magnetokinetic Shield Generator, whose CDB entry is explicitly `[NOT IMPL]` with empty `props` — no tag at all). New `installOnceTag?: string` field on `ShipPartDef`, set only on those 14 items.
- **Exactly 1 Cockpit.** `CockpitConsistency: "A ship must have exactly ::count:: cockpit."` — the CDB text is a template (`::count::` is never resolved to a literal number anywhere in the export), so the "exactly 1" enforced here is the user's own confirmed in-game experience, not something read directly off the data. All 11 "Cockpit"-category items share the CDB item type `ShipCockpit`, confirming the rule applies at the type level, matching our existing category grouping exactly.
- **Power production and power storage must both be present.** `LowPowerProduction`/`LowPowerStorage` ("A ship must have Power Production/Storage to operate") are simple presence checks against the totals this planner already computes (`powerGenerationSolar + powerGenerationGenerators > 0`, `powerStorage > 0`) — no new stat tracking needed.
- **Decoration Points must not exceed Decoration Capacity — and fixing this surfaced a real, pre-existing data bug.** `MaxDecorativePointsExceeded` needed a "points used" vs "capacity" split that turned out not to exist correctly in our data: Hull frames provide capacity via the `ShipDecoSupport` attribute (already modeled as `decorationCapacity`), but the CDB confirms Ship Decorative items *spend* a separate `DecoPointsCost` attribute — and `shipParts.json` had mislabeled that cost with the exact same `decorationCapacity` key Hull uses for capacity. Since every stat is linearly summed with no exceptions (the game's own blanket rule), a decorative item's cost was silently being *added to* the capacity pool instead of *consumed from* it — a ship could never actually exceed its decoration budget in this planner, regardless of what was added. Renamed the 3 affected items' stat key to `decorationPointsCost` in `shipParts.json`, added a new `decorationPointsCost: 'Deco Points'` label, and exposed both `decorationCapacity`/`decorationPointsUsed` as their own `ShipTotals` fields plus a new "Decoration" stat tile in `ShipTotalsPanel.tsx`.

New `checkCockpitCount`/`checkInstallOnceCounts`/`checkPowerProduction`/`checkPowerStorage`/`checkDecorationCap` in `shipValidity.ts`, wired into `computeShipTotals()` (`shipLogic.ts`) as a `validityIssues: ShipValidityIssue[]` field, rendered in `ShipTotalsPanel.tsx` as a new red `.hull-invalid-note` box (distinct from the existing amber `.hull-pending-note`, since these are real "won't save in-game" failures per the game's own "Low\*" validation tier, not soft warnings) listing every currently-failing rule. Deliberately not modeled (see the prior round's research pass for why): `HanglingPieces`/`CollidingPieces` (spatial — out of scope by design) and `TooManyItemTag` beyond FTL Engine/Shield (no other tag in the source data carries the `InstallOnce` flag).

**Verified**: `npm run typecheck`/`npm run test` pass (202/202, up from 191 — 11 new `shipValidity.test.ts` cases). Live-verified under `xvfb-run` + a transient Playwright Electron driver against the built app: adding a second distinct FTL Engine and a second distinct Shield each correctly add their own "can't have more than 1" line; the missing-cockpit/power-production/power-storage lines all appear on an empty-ish build and the cockpit line disappears the moment exactly 1 Cockpit is added, with the rest of the list unaffected; the new Decoration stat tile correctly reads "0 / 6 DP" against a placed Hull frame's real capacity. The decoration-cap-exceeded branch itself is covered by `shipValidity.test.ts` rather than live UI — Ship Decorative items are currently hidden from the part catalog entirely by the pre-existing "hide parts with no cost data" policy (none of the 3 have crafting-cost data yet), so a user can't currently place enough of them through the UI to trigger it; the check will start firing live the moment that data gap is closed.

---

## Post-v2.0 refinements #5: Patches on equipped modules

Implements backlog item #72 — attaching Patch items (a real, fully-modeled game
mechanic) to equipped ship modules with `PatchSlots`. The CDB has 62 `Patch`-type
items, each with a compatibility gate (`mustHaveAnyOf`) and one or more numeric
`effects`; 47 of them already have real crafting recipes in
`craftingCalculator/data/items.json`, so cost-tracking reuses `itemInfo.ts`'s
existing helpers rather than inventing a new pricing model.

- **Scope: 50 of the 62 patches, across 9 families.** System, Heat Absorber,
  Power Efficiency, Fuel Efficiency, Battery (Overload), Weapon (Precision/Wild
  Shot/Sure Shot), Generator (Power), Radar (Range), Shield (Tough/Fast/Heavy),
  and FTL Engine (Edge Explorer/Mag-Plasma/Light Dodging/Charted Skies). The
  remaining 12 — a "Laser"/Mining family — are deliberately excluded: this
  planner has no "Mining Tool" ship-part category modeled at all, a real,
  separate data gap worth its own future backlog item rather than bundling a
  half-supported mechanic into this one.
- **The CDB's raw attribute names don't mechanically match this planner's own
  normalized stat keys.** Hand-verified by cross-referencing raw CDB item
  attributes against `shipParts.json` for `"Cart Pusher" Thruster`, `Gun
  Turret`, `Simple Resource Detector`/`Mimetic Detector`, and `Boiler
  Heater`/`Electric Heater`: the original data-collection pass renamed several
  (`EngineConsumption` → `powerConsumption`, `RadarRange` → `maxRange`, `Damage`
  → `structuralDamage`, ...). A hand-built mapping table in the data-prep script
  covers every confirmed pairing; anything without a confirmed match (FTL fuel/
  jump attributes like `FTOilConsumptionFactor`, `ExplorationLevelReduction`,
  `FTLDamageAbsorption` — this planner doesn't model FTL fuel/jump range at all)
  gets `statKey: null` and renders as informational-only text, never applied to
  any total.
- **Compatibility is baked as static data, not computed at runtime.** New
  `ShipPartDef.patchFamilies?: string[]`, computed once via a data-prep pass
  (same convention as the previous round's `installOnceTag`) from confirmed
  stat-key presence — e.g. a part qualifies for "Battery" iff it has a
  `powerStorage` stat, "Shield" iff it has any of `shieldMaxCharge`/
  `damageNegation`/`regenSpeed`. FTL Engine patches reuse the existing
  `installOnceTag === 'FTL Engine'` marker instead, since none of their effects
  have a corresponding tracked stat to gate on. Baked onto all 41 items that
  already carry a `patchSlots` stat.
- **Applying every patch effect, letting stat-key presence be the filter, reproduces the CDB's own multi-skill redundancy for free.** A single patch (e.g. "Module Patch: Power Efficiency") lists 4 separate CDB effect entries targeting `PowerUsage`/`BoostConsumption`/`EngineConsumption`/`RegenPowerConsumption` — different raw attributes for different equipped-module skill contexts. Rather than encode the game's own skill graph, `applyPatches()` (`shipLogic.ts`) just tries every effect against the part's actual stat bag and applies whichever keys are present — an Engine genuinely has both `powerConsumption` *and* `boostPowerConsumption`, so both correctly shrink together from one patch.
- **Patches apply per part key, not per physical instance** — consistent with `ShipParts`' existing "part key → quantity" granularity (this planner has no per-instance identity at all). New `ShipBuild.patches?: Record<string, string[]>` and `setPartPatches()` store action; a part key's assigned patches apply identically to every unit of that key, capped client-side at the part's own `patchSlots` value. No same-family/tier exclusivity rule is enforced — confirmed no CDB `mustNotHave` exists between patch tiers, so none is invented.
- **Patch cost flows into the existing Build Cost pipeline unchanged.** Since a patch is a physical consumable used once per patched unit, `computeShipTotals()` adds `bestRecipeInputs(patch.itemName) * qty` into `materialsNeeded` and `itemValue`/`itemCraftWeight * qty` into the running totals for every assigned patch — identical in shape to how a part's own recipe inputs are already summed. The 9 Weapon patches currently have no recipe data (`itemExists()` returns false) and are filtered out of the picker by `patchLogic.ts`'s `compatiblePatchesForKey()`, reusing the exact "hide, don't flag" policy `PartCatalog.tsx` already applies to parts — no new policy needed.

New `data/patches.json`/`patches.ts` (`PATCHES`, `PATCHES_BY_KEY`, `patchesForFamily()`), `patchLogic.ts` (`patchSlotsForKey`, `compatiblePatchesForKey`), and a `PatchPanel` in `AddedPartsList.tsx` — a per-row "Patches" toggle revealing every compatible patch (grouped by family, tier order) as checkboxes, disabled past the slot cap, with each patch's effect described via the existing `statLabel()` convention.

**Verified**: `npm run typecheck`/`npm run test` pass (215/215, up from 202 — 13 new tests across `patchLogic.test.ts` and a new `shipLogic.test.ts` "patch effects" block). Live-verified under `xvfb-run` + a transient Playwright Electron driver against the built app: added 2× BESS Module (Power Storage 80,000 MAs), opened its Patches panel, checked "Battery Patch: Overload I" (+25% Power Storage) — the slot counter updated from "0/3" to "1/3", Power Storage recomputed to exactly 100,000 MAs (80,000 × 1.25, confirming the percent effect applied correctly and flowed through to the ship totals), and "Magnetic Coil" (the patch's own recipe input) appeared in the Build Cost materials table.

---

## Post-v2.0 refinements #5b: base-stat audit + Mining Laser category

A direct response to two user questions: (1) verify `shipParts.json`/`hullFrames.json`'s base stat values against the CDB export, using BESS Module's Power Storage as the check ("should be 40,000 MAs"), and (2) why were Mining Lasers excluded from the Laser patch family in refinements #5 above.

**Base-stat audit.** Wrote a script comparing every `shipParts.json`/`hullFrames.json` entry's stat values against the raw CDB item's `attributes` (plus its `skills[]`, mode-aware) by value-set, not just key names, since name mismatches were already known from #5. First pass over-flagged 17 items — all false positives from the audit script itself (an overly broad "Fake*" exclusion that also caught legitimate `FakeFTLEngineClass`/`FakeFTLOptimalMaxWeight` display fields, and forgetting `ItemDurability` maps to our own `durability` key). Re-run with corrected exclusions found exactly **2 real, confirmed discrepancies**, both tiny and both in `Battery`-category items predating this session's work: `BESS Module` and `Battery Module` had `selfDischarge: 0`, but the CDB's `BatteryWastage` is `0.0001` for both (`Crude Battery`'s own `0.008` was already correct, ruling out a systematic bug — just these two). Fixed both values in `shipParts.json`. **BESS Module's Power Storage itself was already correct at 40,000** — live-testing during refinements #5 above happened to report 80,000/50,000 because the Electron test profile's persisted store carried state (2× quantity, then a leftover Overload I patch) across separate `xvfb-run` sessions sharing the same `userData` directory; re-verified with `--user-data-dir` pointed at a fresh profile and confirmed exactly 40,000 MAs for a single unit. Hull frames: zero discrepancies (the handful of raw "mismatches" were just the CDB omitting a zero-valued attribute entirely rather than stating `0`, which our data already represents correctly as `0`).

**Mining Lasers were a real, separate gap — not an intentional design exclusion.** The CDB has 9 real `MiningTool`-type items with genuine `PatchSlots`: `Crude`/`Simple`/`Overclocked Mining Laser`, `Cooling Laser`, `Hi-Pi Laser`, `Overclocked Hi-Pi Laser`, `Giant Laser`, `Overclocked Giant Laser` (a 10th, `Simple Hose Pump`, is a different `FluidPumpingTool` type and not a mining laser). None were in `shipParts.json` at all — refinements #5 read this as "no Mining Tool category exists" and scoped the whole Laser patch family out rather than adding one; the user's question was the right call to actually add it. Added all 9 as a new "Mining Laser" category:
- `Crude`/`Simple Mining Laser` are dual-mode, exactly like the existing Missile Launchers — a `Mine` skill (mining stats) and a `MinerAttack` skill (combat stats), captured via the same `stats`/`modes: {mining, attack}` split already established for missile launchers. The other 6 are `Mine`-only, stats captured directly at the top level.
- New normalized stat keys, hand-verified against raw CDB attributes: `miningTier` (`MiningTier`), `miningPower` (`MiningPower`), `activeHeatGeneration` (`ActiveHeatGeneration` — the CDB's own attribute name is literally "Heat Generation" too, but kept as a distinct key from the existing passive `heatGeneration`/boost-only `boostHeatGeneration`, since it specifically covers "heat generated by using an activated tool," a real, separate mechanic from either), and `sustain` (`Sustain`, only on the two dual-mode lasers' combat stats). `NoNaturalHeatDissipationOnNotColdEnvironement` (present on most of these) is a boolean environmental flag, not a rollup stat this planner has any mechanism for — deliberately left untracked, matching how other unlock-gate/flag-only attributes are already excluded.
- Regenerated `patches.json` to include all 12 Laser-family patches (`Mining Tier`/`Mining Power` map to the new stat keys; `Last Yield`/`Increased Output`/`Rare Find` are loot-table odds this planner has no mechanism for, so render as informational-only text like FTL's null-statKey effects already did).
- Re-baking `patchFamilies` surfaced a **second real, pre-existing bug**: the original bake script (refinements #5) only checked an item's top-level `stats` for family gating, missing stats that live inside `modes` — so the two dual-mode Missile Launchers were never tagged `PowerEfficiency` despite both their `mining`/`attack` modes carrying a real `powerUsage`. Fixed the bake script to check `stats` ∪ every `modes.*` bag together; both Missile Launchers now correctly get `PowerEfficiency`, and the two dual-mode Mining Lasers correctly get `PowerEfficiency`/`Weapon` alongside `Laser`.
- Fixed an unrelated copy-paste bug found live-testing this: `AddedPartsList.tsx`'s null-effect description hardcoded "(this planner doesn't model FTL fuel/jump mechanics)" — technically wrong once shown for a Laser-family loot patch (nothing to do with FTL). Reworded to a mechanic-neutral "(a mechanic outside this planner's scope, not a bug)" that's accurate for both.
- 3 of the 9 new items (`Crude Mining Laser`, `Giant Laser`, `Overclocked Giant Laser`) have no crafting-cost data in `items.json` yet and are correctly hidden from the catalog by the existing `itemExists()` policy, same as any other part.

**Verified**: `npm run typecheck`/`npm run test` pass (218/218, up from 215 — 3 new `patchLogic.test.ts` cases covering the Laser family, a slot-less Mining Laser, and the Missile Launcher `PowerEfficiency` fix). Live-verified under `xvfb-run` + Playwright with a **fresh, isolated Electron profile** (`--user-data-dir`, to rule out cross-run state pollution after the confusion above): 1× BESS Module reads exactly 40,000 MAs Power Storage; "Mining Laser (5)" appears as a real catalog category (the 5 with cost data); adding Simple Mining Laser and opening its Patches panel shows System, Power Efficiency, and Laser families, with Mining Tier/Mining Power patches showing real `+1`/`+20%`-style effects and Last Yield/Increased Output/Rare Find correctly showing the corrected informational-only text.

---

## Post-v2.0 refinements #5c: full data-provenance tracking + mining loot-bonus aggregation

Three follow-up asks from the same conversation as #5b: (1) a complete, systematic, *persisted* audit of every hull frame and ship part against the CDB, not just spot checks, with a lasting record of what's confirmed vs. what would have to come from elsewhere; (2) confirm the Mining Tier patch really only has 2 tiers (I/II, not III); (3) the Laser family's Last Yield/Increased Output/Rare Find Probability patches were only ever shown as "no effect tracked" text on the individual patch checkbox — the user's own worked example (5 lasers × Increased Output III should read "+500%", not "+100%" repeated five times) called for these to actually sum across every patched laser and its quantity like every other stat does.

- **Full audit, mode-aware, all 165 items.** Extended the #5b audit script to compare *every* hull frame and ship part's full value set against the CDB (not just the earlier spot-checked handful), correctly handling dual-mode items by matching each mode against its own CDB skill (`Mine`/`MiningMissile` for `modes.mining`, `MinerAttack`/`GunFire`/`MissileAttack` for `modes.attack`) rather than comparing a merged bag. First pass over-flagged 9 items purely from the script's own gaps (missing the `NoNaturalHeatDissipationOnNotColdEnvironement` exclusion, and not recognizing Missile Launchers' actual skill names) — once fixed, **all 115 ship parts and all 50 hull frames matched the CDB exactly, with zero exceptions.** This also **overturned a stale claim**: `HullStats.partsHeatInterface`'s doc comment said it was "hand-authored... not derivable from other stats," implying no CDB backing — checking it directly found it matches the CDB's own `HeatInterfaceParts` attribute value-for-value across all 50 hull frames. Comment corrected.
- **Persisted, not just reported.** New `cdbVerified?: boolean` on both `HullFrameDef` and `ShipPartDef`, baked `true` onto all 165 current entries. New `dataProvenance.test.ts` asserts every item in both files carries it — a durable, automatically-enforced record (not just a one-time claim in this doc) that fails the day someone adds a new item without checking it against the CDB, or documenting why they couldn't.
- **Mining Tier: confirmed exactly 2 tiers, I and II — not a bug.** Checked both our `patches.json` and the raw CDB `item` sheet directly: only `Patch_MiningTier_1`/`Patch_MiningTier_2` exist. The game itself never shipped a tier III for this specific patch (unlike every other Laser-family patch, which does go to III).
- **Mining loot-bonus patches now apply and aggregate for real**, instead of always describing themselves as having "no effect": `MiningLastYield`/`MiningOutputIncrease`/`MiningSecondaryChanceIncrease` are now real, mapped stat keys (`miningLastYield`/`miningOutputIncrease`/`miningSecondaryChanceIncrease`) rather than `null`. Since no Mining Laser has a base value for any of these — the patch is the *only* source — `applyPatches()` (`shipLogic.ts`) now initializes a flat (non-percent) effect from `0` when the target stat is entirely absent from the part's bag, rather than always skipping it; a *percent* effect on an absent stat still correctly stays a no-op (percent-of-nothing has no meaning). Once introduced, the existing linear-sum-by-quantity pipeline handles the rest automatically — exactly reproducing the user's example: 5× a laser patched with Increased Output III (+100% each) now sums to a real `+500%`, summed correctly across different laser types too if more than one carries the same patch. New "Mining" section in `ShipTotalsPanel.tsx` (shown once any Mining Laser stat is present in `raw`) displays all 5 mining stats as ship-wide totals.
- **New `PatchEffect.unit` field**, populated from the CDB `attribute` sheet's own registered unit (independent of the `percent` math-mode flag) — needed because `MiningOutputIncrease`/`MiningSecondaryChanceIncrease` are flat-add effects (`percent: false`) that are nonetheless denominated in percentage points (the CDB's own unit for both is `%`); the old display logic used `percent` itself to decide the `%` suffix, which would have shown "+100" instead of "+100%". Regenerated all 62 patch entries with this field; nothing else changed for the other 9 families.
- **Found and documented, not fixed, a narrower related limitation**: Crude/Simple Mining Laser (the 2 dual-mode Mining Lasers) default to their "attack" mode for ship totals — the same simplification already accepted for Missile Launchers — so their `miningTier`/`miningPower` base values (which live only in `modes.mining`) never surface in the ship-wide Mining Tier/Power totals, and a Mining Tier/Power patch applied to either of them modifies nothing rather than adding to a hidden base value. The 3 loot-bonus stats are unaffected (they don't exist in either mode, so a patch introduces them the same way regardless) — this is exactly why the Mining section's visibility gate had to check all 5 mining stats, not just Tier/Power, and it's also why the user's own Increased-Output example already worked correctly end-to-end despite this gap. Documented in `shipLogic.ts`; not fixed, since a real fix means either a per-weapon mode selector or merging both modes' stats (which would also change Missile Launchers' currently-correct attack-only totals) — bigger than what was asked here.

**Verified**: `npm run typecheck`/`npm run test` pass (222/222, up from 218 — 2 new `dataProvenance.test.ts` cases plus 2 new `shipLogic.test.ts` cases for the introduce-from-zero behavior). Live-verified under `xvfb-run` + Playwright with a fresh Electron profile: added 1 Hull frame + 5× Simple Mining Laser, checked "Laser Patch: Increased Output III" (shows "+100%" on the individual patch row, correctly per-unit) — the new Mining section reads "Increased Output: +500%", exactly the user's worked example, not "+100%" repeated.

---

## Post-v2.0 refinements #5d: per-allocation patches + a shared Base Planner recipe picker

Three more follow-ups from the same conversation: Mining Laser sorting to the
bottom of the Ship Planner catalog, patches being all-or-nothing per part type
when the user's real scenario needs a split (10× Simple Mining Laser, 5 with
one patch tier, 5 with another), and two long-standing Base Planner recipe UI
gaps the user tied together into one proposed fix — a shared recipe-selection
popup.

- **Category sort.** `PartCatalog.tsx`'s Hull and "Other Ship Parts" groupings
  used `Object.entries()` in first-seen insertion order, not alphabetical —
  Mining Laser, added at the end of `shipParts.json` in the previous round,
  landed at the very bottom of the list. Both groupings now
  `.sort(([a], [b]) => a.localeCompare(b))` before rendering.

- **Per-allocation patches (Ship Planner).** `ShipBuild.patches` was
  `Record<partKey, string[]>` — one patch loadout applied to *every* unit of
  a part key, with no way to express "5 of these 10 lasers have one loadout,
  the other 5 have a different one" (a real scenario: patch availability
  varies, so a full fleet of the same part type won't always be uniformly
  patched). New `PatchAllocation { qty; patchKeys }`; `ShipBuild.patches` is
  now `Record<partKey, PatchAllocation[]>` — one or more named quantity
  groups per part key, each carrying its own loadout, with any placed
  quantity not covered by an allocation implicitly unpatched (no entry
  needed for "no patches", matching the existing absent-key convention).
  Still no true per-instance identity — an allocation is a quantity split,
  consistent with this planner's existing "part key → quantity" granularity
  everywhere else.
  - `shipLogic.ts`'s `computeShipTotals()` now resolves a part's base stat
    bag once, then for *each* allocation clones it, applies that
    allocation's patches, and accumulates `patchedValue × allocation.qty`
    into `raw` — plus the unpatched remainder's `baseValue × remainderQty` —
    via a new shared `accumulateStatsGroup()` helper (used for both, so
    thrust-array pushes, the Power Tools/Generator power-generation split,
    etc. all stay correct in every group without duplicated logic). Patch
    material cost scales by each allocation's own qty, not the part's full
    qty, matching who actually needs a physical copy of that patch.
  - Every allocation's *effective* qty (clamped cumulatively against the
    part's real placed qty, defending against stale/corrupt persisted data)
    is computed once up front and reused for both the stats and the cost
    loop — an earlier draft clamped each independently, which would have
    double-counted cost if multiple allocations were simultaneously
    over-committed; caught before merging via the "clamps an over-committed
    allocation" test case.
  - `store.ts`: `setPartPatches(key, patchKeys)` → `setPartPatchAllocations(key,
    allocations)` (same "replace wholesale" shape). New exported
    `clampAllocations()` trims a part key's allocations to fit a new total —
    used both by `migrateBuild()` (a build persisted under the old flat-array
    shape becomes one allocation covering that key's full quantity at
    migration time) and by `setPartQty()` when a part's qty shrinks below
    its allocations' combined total. Zeroing a part's qty still drops its
    allocations entirely, as before; growing a part's qty leaves existing
    allocations untouched (more unallocated headroom, not auto-assigned to
    any group).
  - `AddedPartsList.tsx`'s `PatchPanel` is now a list of `AllocationRow`s,
    each with its own qty input (capped at that allocation's current qty
    plus whatever's still unallocated) and the existing family-grouped
    patch checkboxes, slot-capped per allocation via the existing
    `patchSlotsForKey()`. A trailing "N of M \<part\> unpatched" line plus a
    "+ Add patch group" button (disabled once nothing's left to allocate,
    defaulting the new group's qty to the full remaining headroom).

- **Shared recipe-selection popup (Base Planner).** Two real, independent
  gaps in the existing per-instance recipe pickers: `Palette.tsx`'s
  pre-placement `<select>` rendered only `{o.itemName}` per `<option>` — if
  multiple recipes on a machine share an output name (confirmed: the
  Assembler has 3 real "Wire" recipes, from Copper/Iron/Aluminum Ingot at
  different quantities), every one of them read as an identical, indistinguishable
  "Wire" in the dropdown. Separately, `FloatToolbar.tsx`'s post-placement
  `<select>` already showed inputs and output but silently omitted power
  when `recipePower()` returned `null` (several machines genuinely have no
  `autoPowerCost` for most/all recipes) — some options in the same list
  showed power and others didn't, with no way to tell "zero power" apart
  from "not modeled" apart from a rendering gap. New
  `RecipePickerModal.tsx` (mirrors `DialogHost.tsx`/`BlueprintManager.tsx`'s
  overlay/panel convention) replaces both `<select>`s with a button that
  opens a row-per-option list — output (with real quantity, not just name),
  every input with its own quantity, output/hr, and power (explicit "not
  modeled" text instead of blank) — always shown the same way for every
  option, resolving the Wire ambiguity as a side effect of just having room
  to show the real data. Both call sites keep their existing store actions
  (`onSetRecipe`/`updateBuildingSettings`) untouched — only the picker UI
  changed, not the settings shape.

**Verified**: `npm run typecheck`/`npm run test` pass (234/234, up from 222 — 3 new `shipLogic.test.ts` cases for multi-allocation math, and a new `store.test.ts` with 9 cases covering `clampAllocations()` and the qty-shrink/zero/grow store interactions). Live-verified under `xvfb-run` + Playwright with fresh Electron profiles each time: confirmed Mining Laser now sorts alphabetically between "Light" and "Module" (not last); opened the Assembler's recipe picker and confirmed all 3 Wire recipes show distinct inputs/output/rate/power, with "not modeled" rendering correctly for recipes lacking power data; placed 10× Simple Mining Laser, created a 5-unit allocation with "Increased Output III" and a second 5-unit allocation with "Increased Output II" — the Mining section correctly read **+750%** (5×100 + 5×50), with the panel's "0 of 10 unpatched" line tracking both groups accurately throughout.

---

## Post-v2.0 refinements #5e: remove the non-functional "Have" field from the Crafting Calculator breakdown tree

Bug report: adding 1× Large Solar Panel to the crafting plan and opening its
full breakdown showed a "Have" (stock) input next to raw-material leaf nodes
(a-Carbon, Iron Ore, etc.) — every occurrence of the field there was reported
as redundant and asked to be removed outright, not just for raw materials but
under any circumstances it could appear.

Tracing `BreakdownTree.tsx`'s `BreakdownNodeView`, the "Have" input rendered
only in the third branch of a `node.recipe` / `node.acquireOnly` / else
conditional — i.e. exactly the leaf-raw-material case, confirming the report.
Cross-checking against `planSummary.ts` and `craftLogic.ts` showed the field
was worse than merely duplicated — it was inert. `planSummary.ts`'s own
comment on its `stockRemaining`/`takeFromStock` pool states it exists "for
the illustrative tree only"; the authoritative numbers come from
`buildCraftsRequired()` in `craftLogic.ts`, which for any non-crafted node
(a true raw material) counts its **full demand** toward "Materials needed"
**regardless of stock** (`craftLogic.ts`'s own comment: "full demand counts
toward Materials needed regardless of stock"). So editing "Have" on a raw
material inside the breakdown tree never affected the Materials needed
table, the overall gain/loss, or any other authoritative total — its only
effect was the tree row's own "covered by stock" vs. "acquire N×" label,
recomputed fresh from the same underlying `stock` map on every render. Stock
for craftable items is already editable — and *does* feed the authoritative
totals — via the "Have" columns on the "Items to craft" and "Crafts
Required" tables in `PlanSummaryPanel.tsx`; the breakdown tree correctly
omits the field for those nodes (the `node.recipe` and `node.acquireOnly`
branches never rendered it). Removed the `stockInputEl` block and its
`stock`/`setStock` store reads from `BreakdownNodeView` entirely, along with
the now-dead `.bd-stock` CSS rule; the "covered by stock" / "acquire N×"
status label is unchanged and continues to reflect whatever stock value was
set (if any) via those other tables.

**Verified**: `npm run typecheck` and `npm run test` (234/234) pass with no
changes needed to existing tests — no test exercised the removed input.
Live-verified under `xvfb-run` + a fresh-profile Playwright Electron driver:
flagged Large Solar Panel, opened its full breakdown, and confirmed zero
`.bd-stock` elements and zero "Have" labels anywhere in the panel — every
raw-material leaf (a-Carbon, Iron Ore, Titanium Ore, Wire, Water, etc.) now
shows only its `ACQUIRE N×` status with no input alongside it.

---

## Post-v2.0 refinements #6: decoration items, Added Parts grouping, patch sort order (Ship Planner)

Four reports from the same conversation; three fixed here, one still needs
more information from the user before it can be safely diagnosed.

- **No way to add decoration items (or 14 other real, non-craftable ship
  parts).** `PartCatalog.tsx`'s Hull/Other-Ship-Parts filters gate on
  `itemExists()`, which only ever checked `ITEMS` (craftable items) —
  `RAW_INFO` (Crafting Calculator's non-craftable-item map, used for real
  materials with known value/weight but no recipe) was never consulted, even
  though `itemValue()`/`itemCraftWeight()`/`itemExists()` are the exact
  boundary functions meant to answer "does this item have real cost data".
  This silently hid all 3 "Ship Decorative" items (Big/Round/plain Intake
  Vent, Round Hatch — all real, `pending: false` `RAW_INFO` entries with
  value 0/weight 0, by design) plus 12 more real ship parts across other
  categories (Crude Battery, Crude Resource Detector, both Advanced FTL
  Engine variants, Gun Turret, 8-Tube Missile Launcher, ...) — 15 total,
  confirmed via a full cross-check of every `shipParts.json`/`hullFrames.json`
  `itemName` against `items.json` and `rawInfo.json`. `dataAccess.ts`'s own
  `materialInfo()` already established the right convention (ITEMS first,
  then RAW_INFO, `pending` stubs aside) for exactly this situation —
  `itemInfo.ts`'s `itemValue`/`itemCraftWeight`/`itemExists` now follow the
  same fallback. The only items still correctly hidden are the 3 with truly
  no data anywhere (Crude Mining Laser, Giant Laser, Overclocked Giant
  Laser). Same root cause also silently zeroed the affected items' Build
  Cost contribution wherever `itemValue()`/`itemCraftWeight()` were read
  directly (not just the catalog filter) — fixed as one change. New
  `data/__tests__/itemInfo.test.ts` locks in the ITEMS→RAW_INFO→0 fallback
  and the pending-stub exclusion. One pre-existing test's premise flipped as
  a direct, expected consequence: `patchLogic.test.ts`'s "excludes Weapon
  patches" case assumed they had no cost data at all — they do (RAW_INFO,
  non-craftable "Consumables · Patch" entries) — updated to assert inclusion
  instead of assuming the old gap.

- **Added Parts grouped by Hull vs. Other.** `AddedPartsList.tsx`'s flat,
  alphabetical-only part list now inserts a group-label divider (`Hull` /
  `Other`, same top-to-bottom order as `PartCatalog.tsx`) whenever the
  group changes, keyed off the same `HULL_FRAMES_BY_KEY[key]` check
  `displayNameFor()` already uses — alphabetical-by-name sort is unchanged
  within each group.

- **Patch sort order was inconsistent — some tier-only, some name-then-tier
  by accident.** `patchesForFamily()` (`data/index.ts`) sorted strictly by
  `tier`, despite its own doc comment claiming otherwise. A family with a
  single patch name across all its tiers (`System`, `PowerEfficiency` — each
  covers just one Efficiency patch) happened to already read as "grouped by
  name" purely because there was only one name to begin with — the user's
  own example (Simple Mining Laser's System/Power Efficiency patches "all
  tiers together"). A family with several distinct names (`Laser`: Mining
  Tier, Mining Power, Last Yield, Increased Output, Rare Find; `Weapon`:
  Precision, Sure Shot, Wild Shot) sorted by tier alone instead interleaved
  every name within each tier level. New `patchBaseName()` strips a patch's
  trailing roman-numeral tier suffix (confirmed universal — all 62 patches
  match `/ I{1,3}$/`) and `patchesForFamily()` now sorts by that base name,
  then tier — every family reads as grouped-by-name now, whether it has one
  distinct name or several.

- **Maneuverability display mismatch — not fixed, needs more information.**
  Reported: a build shows `0.33` in the planner vs. `32.8` in-game (all other
  stats reportedly match). `maneuverability()`'s constants
  (`maneuverabilityScale: 280`, `maneuverabilityWeightPower: 1.5`) are
  already golden-tested against a real, independently-confirmed screenshot
  value (`maneuverability(8, 20)` = `25.04`, matching in-game exactly, no
  `×100` needed) — so a blanket display-scale fix would contradict an
  already-verified fact rather than confirm a new one. Every ship part
  carrying `steeringStrength` (6 Engines, 4 Wings) holds a small, plausible
  raw value (2–30, same order of magnitude as the golden test's `8`), and no
  `patches.json` effect targets `steeringStrength` at all — ruling out both
  a base-data typo and a patch-effect bug as the general cause. Given
  weight-derived stats (Integrity%, Speed) are reportedly unaffected, a
  general weight-computation bug is also unlikely (Integrity% is
  quadratically sensitive to weight and would visibly break too). The
  remaining candidates all require the specific build to check: which
  hull/engine/wing combination and quantities were used, and whether a real
  CastleDB `data.cdb.json` export (referenced in Item 1's provenance but not
  committed to this repo) has a Maneuverability-specific formula or
  attenuation rule this planner doesn't yet model for multiple
  steering-contributing parts. Left unchanged pending that information
  rather than guessing at a fix that might silently break the already-golden
  case.

**Verified**: `npm run typecheck` and `npm run test` pass (241/241, up from
234 — 7 new `itemInfo.test.ts` cases, plus `patchLogic.test.ts`'s
Weapon-patch and family-sort cases updated to match corrected behavior).
Live-verified under `xvfb-run` + a fresh-profile Playwright Electron driver:
"Ship Decorative" now lists all 3 items and a Round Hatch can be placed and
removed; placing a Steel hull piece, an engine, and a Round Hatch together
shows Added Parts grouped `HULL` (Steel) then `OTHER` (engine, Round Hatch,
alphabetical); Simple Mining Laser's patch panel now shows Weapon and Laser
family groups with each patch name's I/II/III tiers contiguous instead of
interleaved.

---

## Post-v2.0 refinements #7: Ship Planner build import/export

Requested directly in service of the still-open maneuverability mismatch
above — a way to hand over a real build's exact data instead of describing
it by hand. Mirrors Base Planner's existing `GridControls.tsx` export/import
convention (Blob + anchor `download` click; hidden `<input type=file>` +
`FileReader` + `JSON.parse`) so both planners behave the same way.

- **Export** (`BuildSelectorBar.tsx`): downloads
  `spacecraft-ship-<sanitized-name>.json` containing `{ name, parts, patches,
  computedTotals }` — `computedTotals` is `computeShipTotals(parts, patches)`
  run at export time, a read-only snapshot (every derived stat: Maneuverability,
  Engine Force, Integrity%, etc.) included purely for reference/troubleshooting
  and ignored on import, which only ever re-derives from `name`/`parts`/`patches`.
- **Import**: new `importBuildData()` store action overwrites the *active*
  build's `name`/`parts`/`patches` in place (keeping its own `id`, same as
  Base Planner's "import replaces the active item's data" convention) —
  routed through the existing `migrateBuild()` so an imported file from an
  older app version (flat-array patches shape) normalizes exactly like a
  persisted-then-loaded build would, and an imported allocation whose total
  exceeds its own part's qty gets clamped via the existing `clampAllocations()`
  rather than trusted blindly.

**Verified**: `npm run typecheck` and `npm run test` pass (245/245, up from
241 — 4 new `store.test.ts` cases: overwrite-with-own-id, name-omitted keeps
current name, old-shape patches migration, over-committed-allocation clamp).
Live-verified under `xvfb-run` + a fresh-profile Playwright Electron driver:
placing a Steel hull piece and 2× "Cart Pusher" Thruster, Export produces
exactly `{ name: "My Ship", parts: { 'steel-4x3x1': 1, 'engine__cart-pusher-thruster':
2 }, patches: {}, computedTotals: { maneuverability: 50.09, engineForce: 600,
totalPieceCount: 3, ... } }` (`maneuverability(16, 20)` = `280×16/20^1.5` =
`50.09`, confirming the formula is unaffected by this change); clearing the
build empties Added Parts, and importing that same file restores both parts
exactly. (The app's own `Content-Security-Policy` blocks `fetch()`ing a
`blob:` URL, so the verification script read the Blob directly via
`Blob.prototype.text()` instead — a test-harness detail, not a product
change; the real Export button's native OS download is unaffected by that
CSP, identical to Base Planner's already-shipped export.)

---

## Post-v2.0 refinements #8: Maneuverability display was missing a ×100 conversion

Resolves the mismatch flagged in refinements #6/#7: a real build showed
`0.33` in the planner vs. `32.8` in-game. The user correctly suspected this
was "purely a display issue" rather than a wrong calculation, and provided
the real CDB export (`data.cdb.json`, from their Google Drive) to check.

- **The formula's constants were exactly right — confirmed directly against
  the real game files, not just the external reference tool.** The `constant`
  sheet's `ShipManeuvrabilityScale: 280` and `ShipManeuvrabilityWeightPower:
  1.5` are byte-for-byte the same numbers already in `shipFormulas.ts`'s
  `maneuverability()`. So the underlying physics formula was never wrong.
- **The actual bug: the "golden" 25.04 this formula was tested against was
  never checked against a real screenshot** — re-reading refinements #1's own
  verification note, it says the two golden test builds came from "the
  external reference tool," not the game itself. That's a materially weaker
  claim than "matches in-game exactly," which is how it got summarized in
  refinements #6. The user's real, in-game-read value from this round —
  `32.8` for a build whose raw inputs (`steeringStrength` 184, `weight`
  2908.8) computed to `0.3284` unscaled — is the first *actual* in-game
  confirmation this stat has had, and `0.3284 × 100 = 32.84` matches it
  almost exactly.
- `maneuverability()` now multiplies by 100 directly in the formula (same
  convention `integrityPercent()` already uses — bake the percent-style
  scale into the formula layer, not the UI), with a doc comment recording
  this provenance so a future contributor doesn't "fix" it back. No display
  code changed — `ShipTotalsPanel.tsx`'s `t.maneuverability.toFixed(2)` was
  already correct, it was just being handed an unscaled number.
- Not done here: wiring up the confirmed `ShipStat_WarnManeuvrability: 0.6`
  threshold into a warning color (matching `isIntegrityWarning`'s pattern).
  It wasn't part of what was asked, but it's now clearly actionable — compare
  against the *scaled* value (60), not the raw ratio — left as a note in
  `shipFormulas.ts` for whenever it's wanted.

**Verified**: `npm run typecheck` and `npm run test` pass (246/246, up from
245 — the two existing golden-build assertions (`shipFormulas.test.ts`,
`shipLogic.test.ts`) updated from `25.04` to `2504.4` (×100 of the
unchanged raw formula), plus a new test asserting the real player-reported
build (`steeringStrength` 184, `weight` 2908.8 → `32.84`) directly. Live-verified
under `xvfb-run` + a fresh-profile Playwright Electron driver: imported the
user's real exported build file via the new Ship Planner import feature and
confirmed the rendered Maneuverability stat reads `32.84`, matching their
in-game `32.8` reading.

---

## Post-v2.0 refinements #9: Mining Tier (and 3 more stats) don't stack — confirmed via `AggregateByMax`

Backlog item from refinements #8: "Mining Tier does not stack from every
laser, only the highest mining tier from a single active laser applies."

- **Found the real mechanism in the CDB, not just Mining Tier's own
  description.** `data.cdb.json`'s `attribute@props` sub-sheet documents its
  `flags` column as a named bitfield, and one of its bits is literally
  `AggregateByMax`. Checking every attribute in the sheet for that bit set
  (rather than special-casing just `MiningTier`) turned up **four** stats
  flagged this way: `MiningTier` (flags 1026), `SpotLightAngle`/"Light
  Angle" (flags 1025), `MaxScanningTier`/"Scanning Tier" (flags 1026), and
  `RadarRange`/"Max Range" (flags 1024 — confirmed via `shipParts.json` to
  be the *only* attribute any category uses for our `maxRange` key, all on
  Radar). All four get the exact same fix: the single highest contributing
  part's own value counts, not the sum. A fifth flagged attribute,
  `ProjectileSpeed` (`AggregateByPriority`, "value comes only from Ammo
  first, then Skill, then Tools (sum)"), is a materially different
  category-priority rule this planner doesn't model — left alone, filed as
  its own backlog item rather than guessed at.
- New `MAX_AGGREGATED_STATS` set in `shipLogic.ts`, checked inside
  `accumulateStatsGroup()`'s existing per-statKey loop: for a flagged key,
  `raw[statKey]` becomes `Math.max(raw[statKey], value)` (or just `value` if
  nothing's contributed yet) instead of the default `+= value * qty` — every
  other stat's accumulation is untouched. Works correctly across the existing
  per-allocation-group
  machinery for free: a patched allocation's own (already-patched) per-unit
  value competes for the max exactly like an unpatched instance's base
  value would, so a single patched laser can still become the ship's new
  highest Mining Tier even with lower-tier lasers also equipped.

**Verified**: `npm run typecheck` and `npm run test` pass (251/251, up from
246 — 5 new `shipLogic.test.ts` cases: Mining Tier takes the max across
different laser types, a patched single instance can become the new max,
Radar Max Range/Scanning Tier each independently take the max, Light Angle
takes the max across identical parts instead of scaling by qty, and a
same-part-different-stat case confirming ordinary stats keep summing
normally alongside a max-aggregated one). Live-verified under `xvfb-run` +
a fresh-profile Playwright Electron driver: re-imported the same real build
from refinements #8 (1× Hi-Pi Laser, base Tier 3, patched with "Mining Tier
II" to Tier 5, plus 8× Cooling Laser at Tier 2 each) — Mining Tier now reads
`5` (the single highest laser), not the old, incorrectly-summed `21`
(`1×5 + 8×2`); Maneuverability still reads `32.84`, confirming this change
didn't disturb the unrelated fix from the previous round.

---

## Post-v2.0 refinements #10: Power Usage split into categories — and a real gap it uncovered

Backlog item from refinements #8: "separate power usage out into categories
(engines, boost, mining lasers)."

- **The single "Usage" figure was silently missing Engine/Booster/Shield-regen
  draw entirely, not just poorly categorized.** `data.cdb.json`'s `attribute`
  sheet flags `PowerProduction`, `PowerUsage`, `EngineConsumption`
  (`powerConsumption`), `BoostConsumption` (`boostPowerConsumption`), and
  `RegenPowerConsumption` all with `IsPowerContributor` (bit 13) — the
  game's own marker that these all count toward the same overall power
  balance. `ShipTotalsPanel.tsx`'s old "Usage" row only ever read
  `raw.powerUsage`, a *different* stat key from the other three — Engine's
  baseline draw, Boost draw (Engine + Booster), and Shield's regen draw were
  computed into `raw` (the generic per-stat sum already covers every key)
  but never surfaced or added into the displayed total at all.
- **`nightPowerConsumption` (CDB `EngineConsumptionReductionInDark`) is
  correctly excluded** — checked and confirmed it carries `IsPercent`/
  `DisplayNegative` flags, not `IsPowerContributor`: it's a discount
  percentage on Engine Consumption in darkness, not an independent draw.
  This planner doesn't model day/night state, so the key stays
  informational-only, deliberately left out of every total.
- **"Mining Lasers" isn't its own CDB attribute** — Mining Laser shares the
  plain `PowerUsage` key with Light, Cockpit, Shield, Weapon, Tool Special,
  Heat Module, Heat Tools, and Radar. Splitting it out needed a
  category-gated slice at accumulation time (mirroring the existing
  Solar-vs-Generator `powerGeneration` split), not a new stat key — new
  `powerUsageMiningLasers` tracked the same way, with everything else
  sharing `powerUsage` folding into `powerUsageOtherModules`.
- New `ShipTotals` fields: `powerUsageEngines`, `powerUsageBoost`,
  `powerUsageMiningLasers`, `powerUsageOtherModules`, `powerUsageShieldRegen`
  — `powerUsage` itself keeps its name but is now the *correct* grand total
  (`powerUsageEngines + powerUsageBoost + powerUsageShieldRegen +
  raw.powerUsage`, the last term already covering the Mining
  Lasers/Other-Modules split). `ShipTotalsPanel.tsx`'s single "Usage" row
  becomes six: Engines, Boost, Mining Lasers, Shield Regen, Other Modules,
  and Total.

**Verified**: `npm run typecheck` and `npm run test` pass (256/256, up from
251 — 5 new `shipLogic.test.ts` cases covering each new bucket independently,
Boost summing across both Engine and Booster categories, and Usage (Total)
matching the sum of every bucket). Live-verified under `xvfb-run` + a
fresh-profile Playwright Electron driver: re-imported the same real build
from refinements #8/#9 and confirmed `Usage (Mining Lasers)` (6,100) +
`Usage (Other Modules)` (238.16) = `6,338.16` — an exact match for what the
old single "Usage" figure showed before this fix — with the new total
correctly adding the previously-invisible `Usage (Engines)` (510),
`Usage (Boost)` (900), and `Usage (Shield Regen)` (90) on top, for a
corrected `Usage (Total)` of `7,838.16`.

---

## Post-v2.0 refinements #11: dual-mode default fixed to non-combat, plus a matching Heat Generated gap

The user noticed their in-game Simple Mining Laser reads 90 power usage /
900 heat generation, while the planner showed neither — the direct trigger
for two fixes: a wrong hardcoded default, and (found while verifying the fix)
the exact same "differently-named CDB stat silently never summed in" bug
that hit Power Usage last round, this time for Heat Generated.

- **Dual-mode default was hardcoded to `'attack'`; the game has no combat
  implemented at all.** The 4 dual-mode items (Crude/Simple Mining Laser,
  8-Tube/Single-Tube Missile Launcher — `ShipPartDef.modes`) always resolved
  their `'attack'` stats bag for ship totals. Per the user's own play, the
  real Simple Mining Laser shows 90 power / 900 heat in-game, matching
  `modes.mining` exactly (`modes.attack` is 250/1350) — confirming `'mining'`
  (the non-combat mode) is the correct default while combat is unimplemented.
  `resolvePart()`'s hardcoded mode is now `DEFAULT_DUAL_MODE = 'mining'`.
  Side benefit: Crude/Simple Mining Laser's `miningTier`/`miningPower` (only
  present in `modes.mining`) were silently never counted at all under the
  old `'attack'`-only default — fixed as a consequence, not a separate patch.
- **New per-part-key mode override**, since combat may eventually be
  modeled and some builds may want to preview it: `ShipBuild.modeOverrides`
  (`Record<partKey, string>`, absent-key-means-default, same convention as
  `patches`), a new `setPartMode()` store action, and a "Combat mode"
  checkbox in `AddedPartsList.tsx` next to each placed dual-mode part
  (generic across both item types — `'attack'`/`'mining'` are just the CDB's
  own mode-key names, reused for Missile Launchers even though "mining"
  isn't literally what their non-attack mode means for them). Cleaned up
  the same way patches are: `setPartQty(key, 0)` and `clearBuild()` also
  clear a part key's mode override; `importBuildData()`/export round-trip it.
- **Heat Generated had the identical gap Power Usage did last round.**
  `statLabels.ts` labels both `heatGeneration` (CDB `HeatGeneration`, "for
  modules that will be active only if temperature > base temperature" —
  passive cold-weather heaters) and `activeHeatGeneration` (CDB
  `ActiveHeatGeneration`, "for activated tools" — mining lasers, weapons)
  "Heat Generation", but `ShipTotalsPanel.tsx`'s "Heat Generated"/`netHeat`
  only ever summed the first. Found while confirming the mode-default fix
  actually matched the user's reported 900 — it didn't, until
  `activeHeatGeneration` was folded into both totals too.

**Verified**: `npm run typecheck` and `npm run test` pass (267/267, up from
256 — 3 new `shipLogic.test.ts` cases for the mode default/override/qty-
scaling, 2 more for the Heat Generated fix, plus 7 new `store.test.ts` cases
for `setPartMode` and `modeOverrides` cleanup/migration/import behavior).
Live-verified under `xvfb-run` + a fresh-profile Playwright Electron driver:
placed a real Simple Mining Laser and confirmed `Usage (Mining Lasers)`
reads `90` and `Heat Generated` reads `900` by default — an exact match for
the user's real in-game reading — toggling the new "Combat mode" checkbox
switches both to `250`/`1,350` (its `modes.attack` values), and toggling
back restores `90`/`900`.

---

## Post-v2.0 refinements #12: active/inactive toggle for modules with a real active skill

Backlog item from refinements #6: "toggle certain modules active/inactive
(mining lasers, resource detectors, shields — should be anything with an
active skill)." Confirmed scope with the user against the CDB's `skill`
sheet before building, since "anything with an active skill" turned out to
span far more than the three named examples once checked directly.

- **Found the real mechanism: the CDB `skill` sheet.** Each skill lists
  `displayAttributes` — the exact stats that only apply while it's in use —
  and each item's `props.skills` names which skill(s) it carries. Checked
  every item in the user's approved scope individually (not by category —
  Radar's "Gravitron" and Shield's "Magnetokinetic Shield Generator" both
  carry *no* skill at all despite their category, confirmed correctly
  excluded). Final set, all cross-checked: 8 Mining Lasers (`Mine`), 4 Radar
  items (`RadarPing`/`DetectItem`), 8 Shields (`Shield`), 2 Scanning tools
  (`Scan`), 2 Missile Launchers' non-combat mode (`MiningMissile`) — 24 items,
  new `ShipPartDef.hasActiveSkill: true`.
- **Discovered and added a missing real item along the way**: fluid intake
  tools (`FluidGather` skill) weren't in `shipParts.json` at all. Traced the
  CDB's "Simple Hose Pump" (`FluidPumpingTool1`) to a real, craftable item
  already in `items.json` (value 289, weight 10, matching the CDB's price
  exactly) with a genuine crafting recipe — just never added to the Ship
  Planner's own catalog. Added under Tool Special (mirroring Scanalyzer's
  single-skill-tool convention): `systemRequirements` 250, `patchSlots` 2,
  `solidStorage` 10 (CDB `StorageUnits`), `powerUsage` 55, and a new
  `fluidPumpingSpeed` stat key (CDB `FluidPumpingSpeed`) for its skill's own
  contribution. 25th `hasActiveSkill` item.
- **New `ShipBuild.activeOverrides`** (`Record<partKey, boolean>`,
  absent-key-means-active, same convention as `modeOverrides`), a
  `setPartActive()` store action, and an "Active" checkbox in
  `AddedPartsList.tsx` next to each placed `hasActiveSkill` part.
- **New `ALWAYS_ON_STATS`** in `shipLogic.ts` — the stats that count even
  while inactive: System Support/Requirements/Penalty, weight/frame/hull,
  passive heat properties, decoration footprint, and patch slots (a patch
  can stay fitted to a module you've switched off) — everything about a
  module being *installed*, not in use. `accumulateStatsGroup()` now takes
  an `active` flag and skips every other stat *before* accumulation when
  false, so a flat patch effect can't "introduce from zero" a stripped stat
  either (matching "do not apply their bonuses" literally, not just zeroing
  the result after the fact). `computeShipTotals()`'s Mining-Laser
  power-usage slice (refinements #10) is gated the same way.
- **Not applied to `nightPowerConsumption`** — already established
  (refinements #10) as a percent-based discount modifier, not an independent
  draw; unaffected by this feature either.

**Verified**: `npm run typecheck` and `npm run test` pass (279/279, up from
267 — 6 new `shipLogic.test.ts` cases covering the default-active state, a
stripped inactive part still counting its always-on stats, the Mining-Laser
power-usage slice correctly reporting 0 (not omission) while inactive, a
flat patch effect *not* reintroducing a stripped stat, qty-scaling in both
states, and a stray `activeOverrides` entry on a non-`hasActiveSkill` part
being safely ignored; plus 8 new `store.test.ts` cases for `setPartActive`
and `activeOverrides` cleanup/migration/import behavior). Live-verified
under `xvfb-run` + a fresh-profile Playwright Electron driver: confirmed
"Simple Hose Pump" now appears under Tool Special; placed a Reactive Shield
and the new Simple Hose Pump, confirmed both "Active" checkboxes default
checked; toggling both off dropped `Usage (Shield Regen)` from `190` to `0`
and `Usage (Other Modules)` from `65` to `0` while `Requirement/Support`
stayed exactly `4,250 / 0` throughout — confirming the module still counts
toward System Support while switched off; toggling Shield back on restored
`Usage (Shield Regen)` to `190`.

## Post-v2.0 refinements #13: Projectile Speed's AggregateByPriority rule investigated, no change needed

Backlog item: "Projectile Speed uses `AggregateByPriority` (Ammo > Skill >
Tools), not sum." Investigated against the CDB rather than assumed, since
this flag (`AggregateByPriority`, bit 11) is a materially different,
category-priority rule from the already-implemented `AggregateByMax`
(Mining Tier etc. — refinements #9), and deserved the same rigor.

- **`ProjectileSpeed`'s CDB flags are 2049** (`Hidden` bit 0 + `AggregateByPriority`
  bit 11), documented as "Combat only. When set, the value used comes only
  from Ammo first, then Skill, then Tools (sum)."
- **Every `ProjectileSpeed` value in the entire CDB is defined at the
  weapon-item ("Tools") tier only**: Single-Tube Missile Launcher (mining
  0.15/attack 0.5), 8-Tube Missile Launcher (mining 0.5/attack 0.5), Small
  Gun Turret and Gun Turret (0.5 each, `GunFire` skill) — all as
  `item.props.skills[].attributes` entries. Checked every `ShipAmmunition`
  item (8 total: Seeker Missile, Blasting Missile, Anti-matter Torpedo,
  Pathway Kernel, Hypergate Beacon, Personal Capsule, Nitro Capsule, Small
  Cartridge) — none define `ProjectileSpeed`. Checked the `MiningMissile`,
  `MissileAttack`, and `GunFire` skills' own base `attributes` — none define
  it either.
- **Conclusion: the Ammo and Skill tiers never have a value to contribute in
  the real game data**, so the priority cascade always falls through to its
  own `(sum)` fallback across Tools — exactly what this planner's existing
  plain linear sum already computes. This planner also has no ammo-loadout
  selector or player-skill-tree feature to represent an Ammo/Skill-tier value
  even if one existed, so implementing the full cascade would be speculative
  generality with zero effect on any current output.
- **Also confirmed inert either way**: `ProjectileSpeed` is `Hidden` and
  absent from every `statCategory` grouping in the CDB, so the real game
  never shows a rolled-up total for it — this planner has no Combat totals
  section either, so `raw.projectileSpeed` is computed but never displayed
  as a ship-wide stat (per-part catalog rows still show each weapon's own
  value individually, same as any other stat key, unaffected by this).
- Documented the finding directly in `shipLogic.ts`'s `MAX_AGGREGATED_STATS`
  doc comment (previously said "left alone, tracked separately" — now
  records the completed investigation and its reasoning) so a future reader
  doesn't mistake the plain sum for an unfixed bug.

**Verified**: `npm run typecheck` and `npm run test` pass (280/280, up from
279 — 1 new `shipLogic.test.ts` case with two synthetic weapon parts
confirming `raw.projectileSpeed` sums linearly, 0.5×2 + 0.5×1 = 1.5, locking
in the current (CDB-correct) behavior against regression). No UI or data
changes — this round was investigation-and-documentation only, since the
current code was already correct.

## Post-v2.0 refinements #14: goal-directed Auto-Fill with locked loadout choices

Backlog item: given some manually "locked" part choices, auto-generate/
refine the rest of the loadout to optimize a chosen objective subject to
threshold constraints (e.g. "maximize Top Speed, keep System Efficiency
>= 100%"). Confirmed scope with the user up front (two `AskUserQuestion`
rounds) rather than guessing: **(1)** Auto-Fill may introduce brand-new part
categories and hull frames, not just adjust parts already placed — full
from-scratch generation, not a narrower "top up what's there" mode; **(2)**
the goal is defined via a **generic stat picker** (any stat, maximize or
minimize, plus any number of threshold constraints), not a curated preset
list — reuses the existing stat-label catalog so it works for every stat
this planner tracks today, with no hardcoded goal list to maintain.

- **New `ShipBuild.lockedParts?: Record<string, boolean>`** (types.ts),
  same absent-key-means-unlocked convention as `modeOverrides`/
  `activeOverrides`. New `setPartLocked()` store action and a "Lock"
  checkbox column in `AddedPartsList.tsx` (every row now: name/qty/mode/
  active/**lock**/patches/remove). `setPartQty`'s existing "drop stale
  overrides when a part's qty reaches 0" cleanup, and `migrateBuild`'s
  existing stale-entry hygiene, both extended to cover `lockedParts` too.
- **New `shipGoalStats.ts`**: the single canonical list of every stat a
  goal can target — every derived rollup `ShipTotals` exposes at its top
  level (System Efficiency, Integrity, Top Speed, Ship Points, Power
  Usage/Generation totals, etc.) plus every raw per-part stat key this
  planner tracks (reusing `statLabels.ts`'s `STAT_LABELS` as the canonical
  key list, so the picker never drifts from what `ShipTotalsPanel.tsx`
  itself already shows). One `getGoalStatValue(totals, key)` reader shared
  by the picker UI and the search itself.
- **New `shipOptimizer.ts`**: a bounded greedy local search (hill-climbing),
  not an exact solver — this planner has no combinatorial-optimization
  dependency to reach for, and an exact search over the full ~166-key
  catalog with unbounded quantities isn't tractable anyway. Every step
  tries every single-unit change (add one, remove one of any *unlocked*
  key) plus, for the game's three "exactly one of these" slots (Cockpit,
  and each `installOnceTag` group — FTL Engine, Shield), a **swap** move
  (replace the current unlocked occupant with a different one) — without
  swap as its own move type, the search could never change *which*
  Cockpit/Engine/Shield is used, since adding a second one directly always
  fails the "exactly one" validity rule and would never be picked. Two-
  phase evaluation every step, both from a real `computeShipTotals()` call
  (never duplicated): **repair** (while any of `shipValidity.ts`'s hard
  rules or any user constraint is violated, take whichever change reduces
  total violation the most — hard validity rules are never optional, an
  Auto-Filled build should never come out unbuildable) then **optimize**
  (once everything is satisfied, take whichever change improves the
  objective most *without* breaking anything already satisfied). Stops at
  a local optimum or a `maxIterations` cap (default 150); the result
  reports `satisfied`/`hitIterationLimit` so an infeasible or still-
  improving search is visible, not silently presented as final.
- **New `AutoFillModal.tsx`** (mirrors `RecipePickerModal.tsx`'s overlay/
  panel convention): objective (maximize/minimize + stat dropdown),
  repeatable constraint rows (stat + `>=`/`<=` + value), a "Run" step that
  defers the search one tick so the "Searching…" state actually paints
  before the synchronous loop blocks the renderer, then a diff preview
  (every part key whose quantity would change, before → after) with
  "Apply"/"Back" — nothing is written to the build until the user applies
  it. New `applyAutoFillParts()` store action applies the result as one
  `setPartQty` call per changed key, so every existing per-key cleanup
  (patch-allocation shrink-clamp, stale mode/active/lock override removal)
  applies for free, exactly as if the player had edited each quantity by
  hand — no new cleanup logic needed. Wired into `ShipTotalsPanel.tsx` via
  a new "🎯 Auto-Fill" button, reachable even from a completely empty build
  (the from-scratch generation case).

**Verified**: `npm run typecheck` and `npm run test` pass (291/291, up from
285 — 5 new `shipOptimizer.test.ts` cases against a small synthetic catalog
sized for every move type: building a minimal valid ship from nothing,
never touching a locked part even when it blocks its own slot, swapping an
unlocked singleton part for a better one under the objective, adding
engines to improve Top Speed while respecting a System Efficiency
constraint and leaving locked parts untouched, and reporting
`hitIterationLimit`/`satisfied: false` for an out-of-reach constraint; plus
6 new `store.test.ts` cases for `setPartLocked` and `applyAutoFillParts`).
Live-verified under `xvfb-run` + a fresh-profile Playwright Electron
driver: ran Auto-Fill on a completely empty build (maximize Top Speed,
System Efficiency >= 100%) and confirmed it added a real minimal valid
loadout (`"Pathfinder" Cockpit` + `Fusion Generator`) with zero build
issues; confirmed the Added Parts list's new Lock checkbox; locked the
Cockpit and re-ran Auto-Fill with an unconstrained "maximize Weight"
goal (deliberately unbounded, to stress-test the lock) — it correctly hit
the 150-iteration cap by stacking a hull frame up to qty 150 while the
locked Cockpit stayed at exactly qty 1 throughout, confirming locked parts
are never touched by the search end-to-end in the real app.

## Post-v2.0 refinements #15: Overlay button sizing matched to the settings cog

Backlog item: the Overlay toggle button in the main toolbar renders at a
different size than the settings cog next to it. Confirmed with the user
before touching it: an earlier round (refinements item, task #53 in the
tracker) deliberately added the "Overlay" text label so the button wasn't
just an unlabeled icon — matching the cog exactly would mean reverting that
back to icon-only, so rather than silently undoing an earlier explicit
decision, asked which way to resolve the conflict. Chosen: **keep the text
label**, but make every other dimension and all styling match the cog
exactly (only the width differs, since it carries more content).

- `App.css`'s `.app-tabbar-overlay-btn` (layered on the shared
  `.app-tabbar-settings-btn` base class both buttons already use) had
  `height: auto` with `padding: 6px 10px` — at its 11px font size this
  rendered a few pixels shorter than the settings cog's fixed 32px square,
  the actual "sizing" mismatch. Changed to `height: 32px` with `padding: 0
  10px` (vertical centering now comes from the existing `display: flex;
  align-items: center` instead of padding), matching the cog's height
  exactly. `border`/`border-radius`/`background`/`color`/hover/active
  styling were already shared via the base class and needed no change —
  confirmed via computed-style comparison, not assumed.

**Verified**: `npm run typecheck` and `npm run test` pass (291/291,
unchanged — a pure CSS fix, no new logic to cover). Live-verified under
`xvfb-run` + a fresh-profile Playwright Electron driver: read both
buttons' real bounding boxes (`height: 32` for both, confirmed equal) and
computed styles (`borderRadius: 6px`, `borderWidth: 1px`, identical
`borderColor`/`background`/`color` on both) directly from the built app,
not just the CSS source.

## Post-v2.0 refinements #16: three real Auto-Fill bugs found from an actual reported build

User report, with an exported build attached: running Auto-Fill (maximize
Boost Speed, System Efficiency >= 50%) against a real 5-part loadout only
ever added a Battery and a Generator, reported it couldn't reach the
constraint, and never touched Boost Speed at all — plus a request to be
able to exclude parts the player hasn't personally unlocked yet from the
search. Reproduced the exact reported build directly against the real
game data (not a synthetic fixture) before touching any code, confirmed
the bug, then fixed three separate, real issues in `shipOptimizer.ts`/
`shipGoalStats.ts`/`shipFormulas.ts`.

- **Bug 1 — the search went blind inside a clamped stat's floor.** System
  Efficiency is `clamp(2 - Requirement/Support, 1%, 100%)` — the reported
  build's Requirement (2900) so far exceeded Support (400) that the
  *displayed* value was pinned at its 1% floor, and stayed exactly there
  for the first couple of hull additions too (support 400→1000→2000 all
  still read as the identical clamped 1%). A search steering purely by the
  displayed value sees zero gradient between "add no hull" and "add one
  hull piece" in that state and gives up immediately — exactly what
  happened. Fixed by adding an unclamped, always-monotonic "search proxy"
  reading for both System Efficiency and Integrity (the only two clamped
  derived stats — new `systemEfficiencyUnclamped()`/
  `integrityFactorUnclamped()` in `shipFormulas.ts`, new
  `GoalStat.getSearchProxy` in `shipGoalStats.ts`), used by the search to
  steer itself while a separate check against the real, displayed
  (clamped) value still decides whether a constraint actually counts as
  met — so "satisfied: true" still means what the player would actually
  see on screen, never the internal proxy.
- **Bug 2 — a strictly single-move-per-step search can't find a
  compensating trade.** Once repaired to *exactly* the constraint's
  threshold (zero margin), adding an Engine to improve Boost Speed always
  broke System Efficiency again in a single step, and adding hull alone
  didn't help Boost Speed — so a search that only ever takes one
  fully-safe move per step stalls there permanently, unable to see that
  "add an Engine *and* enough hull in the same step" is both feasible and
  an improvement. Fixed with a bounded, one-level lookahead: each optimize
  step also tries pairing the single best objective-improving move
  (regardless of feasibility) with one immediate repair step on top of it,
  and takes that combined pair instead of the plain safe move whenever it
  nets a real objective gain. Refactored the move-generation/evaluation
  logic into reusable `candidateMoves()`/`bestMove()` helpers to support
  this without duplicating the sweep logic three times.
- **Bug 3 (feature request, not a bug) — filter by what's actually
  unlocked.** New `ownedRecipesOnly` parameter on `runAutoFill()`, gated by
  a new "Only use parts I own the recipe for" checkbox in
  `AutoFillModal.tsx` (default on). Reuses the existing per-recipe
  ownership store (`blueprintStore.ts`, already driving the Crafting
  Calculator/Base Planner's "flag unowned" UI) rather than inventing a
  parallel model — but that store's existing `bestOwnedRecipeIndex()`
  deliberately *falls back* to ignoring ownership when nothing is owned
  (correct for its own "flag, don't gate" display use, wrong for actually
  excluding a candidate), so this needed a new, non-falling-back
  `isItemOwned()` export instead.

Applying the reported build's exact loadout after the fix: System
Efficiency reaches 77.4% (was stuck at 1%) and Boost Speed reaches 65.15
(was stuck at 5, since no Engine/Booster had ever been added) — confirmed
against the real game data, not a synthetic scenario. Worth flagging back
to the user directly: the search also *removed* their FTL Engine, Mag-
Plasma Tank, Radar, and Shield, since none of those were locked — correct
per this feature's existing "everything unlocked is fair game, including
removal" design (confirmed with the user before Auto-Fill was originally
built), but a real, visible consequence they should know about — lock
anything worth keeping before running a speed-maximizing search like this.

**Verified**: `npm run typecheck` and `npm run test` pass (295/295, up
from 291 — 4 new `shipOptimizer.test.ts` cases: escaping System
Efficiency's clamped floor across several hull additions, pairing an
Engine addition with a compensating hull addition to beat a tight System
Efficiency constraint, excluding an unowned part in favor of an owned
alternative, and confirming an unowned part stays available when the new
checkbox is off). Live-verified under `xvfb-run` + a fresh-profile
Playwright Electron driver: imported the user's own exported build file
via the Import button, ran Auto-Fill with their exact goal/constraint, and
read the real post-Apply stats directly off the built app — 77.4% System
Efficiency, 65.15 Boost Speed, zero validity issues.

## Post-v2.0 refinements #17: Lock export bug, toggle restyle, Blueprint Manager relocated, ownership-filtered catalog, ratio constraints

Five follow-up items from using #16's Auto-Fill work for real.

- **Bug: `lockedParts` never made it into an exported build.** The user
  confirmed a build with locked parts came back unlocked after export then
  re-import. `store.ts`'s import side already handled `lockedParts`
  correctly (added alongside the lock feature itself) — only
  `BuildSelectorBar.tsx`'s `handleExport()` was missing it from the
  exported JSON, a one-sided omission. Fixed; confirmed against the real
  app by exporting a build with a locked part and reading the exported
  JSON directly.
- **Lock/Active buttons restyled.** Were checkbox + text label; now
  text-only buttons matching Base Planner's "Active base" toggle (task #56)
  exactly — teal border/text when on, amber on hover otherwise. Factored
  the shared recipe (already duplicated once, between `.layout-active-toggle`
  and `.hide-unowned-toggle`) into one canonical global `.toggle-btn` class
  in `theme.css` rather than adding a third copy.
- **Blueprint Manager moved to the app's top bar.** It already operates on
  the single, app-wide recipe/ownership store — no reason it lived inside
  Crafting Calculator specifically once Ship Planner also reads from it.
  Moved the open button + modal state from `CraftingCalculatorView.tsx` to
  `App.tsx`, next to Overlay/Settings, reusing the same `.app-tabbar-labeled-btn`
  class the Overlay button already established for "cog height, but with a
  text label" (renamed from `.app-tabbar-overlay-btn`, now used by both).
- **Ship Planner's part catalog now hides parts with a deselected
  blueprint**, not just game-wide-unobtainable ones — a deliberate
  departure from Crafting Calculator/Base Planner's "flag, don't gate"
  convention, at the user's explicit request specifically for Ship
  Planner: a part you haven't personally unlocked can't really go in a
  real build. `PartCatalog.tsx` now also filters on `isItemOwned()`,
  reactive to the same ownership store as Auto-Fill's own filter.
- **New ratio constraints for Auto-Fill**: "Power Production >= 80% of
  (Engine + Boost Usage)" and "Heat Dissipation >= 80% of Heat Generation,"
  generalized as a `RatioConstraint` (sum of stats over sum of other stats,
  as a percentage) rather than two hardcoded named stats, so either side
  can combine whichever usage/generation categories the user actually
  cares about — a denominator of exactly "Engine + Boost combined" isn't
  expressible as a single existing stat otherwise. `AutoFillModal.tsx` gets
  a new "Ratio Constraints" section with two one-click presets (matching
  the two examples given) plus a "+ Custom ratio" option, each row backed
  by multi-select stat pickers on both sides. Added the previously-missing
  granular power/heat stats (`powerUsageEngines`, `powerUsageBoost`,
  `heatGeneration`, `heatDissipation`, etc.) to `shipGoalStats.ts` so
  they're actually selectable — they existed on `ShipTotals` already but
  hadn't been exposed to the goal picker. A ratio constraint whose
  denominator sums to ~0 (nothing of that type placed at all) is treated
  as trivially satisfied, not a divide-by-zero error.
  - **Investigated but not implemented: environment/temperature heat
    modifiers.** The user asked whether the CDB models heat generation
    differently across planet temperature classes (Normal/Hot/Very Hot).
    It does, and it's a real, fairly involved thermal mechanic — planets
    have named temperature bands (`PlanetTemperate` -10..10°C, `PlanetHot1`
    "Hot" 30..40°C, `PlanetHot2` "Very Hot" 55..75°C, `PlanetHot3`
    "Inferno" 105..130°C, plus three cold tiers down to -130°C), and the
    CDB's own attribute docs describe `HeatGeneration`/`HeatDissipation`
    modules as *conditionally* auto-activating ("only if temperature >
    base temperature" / "< base temperature") rather than being constant
    draws — plus a `HeatInterfaceShip` heat-transfer-rate mechanic and a
    dozen-plus related constants (`OverheatTemperature`, `ColdTemperature`,
    `CriticalHeatTemperature`, etc.). This is a genuine equilibrium
    simulation (ship temperature settles wherever generation/dissipation
    balances against environment-driven heat transfer), not a simple
    multiplier this planner could bolt on as one more constraint field —
    and this planner has no "which planet am I near" concept anywhere
    today to hang it off of. Flagged back to the user rather than guessing
    at a simplified approximation.

**Verified**: `npm run typecheck` and `npm run test` pass (298/298, up
from 295 — 3 new `shipOptimizer.test.ts` cases: a ratio constraint forcing
Power Production to keep pace with Engine+Boost usage while maximizing
Thrust, a ratio constraint forcing Heat Dissipation to keep pace with a
fixed, locked Heat Generation source, and a zero-denominator ratio
constraint counting as trivially satisfied). Live-verified under
`xvfb-run` + fresh-profile Playwright Electron drivers: confirmed the
Blueprints button sits in the top bar at the same 32px height as Overlay
and the old Crafting Calculator button is gone; deselected Fusion
Generator's blueprint via the relocated Blueprint Manager and confirmed it
disappeared from Ship Planner's Power Generator catalog; confirmed the
Lock button renders as `toggle-btn` and gains the `active` class when
toggled on; exported a build with a locked part and read the exported
JSON directly, confirming `lockedParts` is now present; added both ratio
constraint presets in the real Auto-Fill modal, confirmed their
numerator/denominator selections match the intended stats, and ran a
search that satisfied both.

## Post-v2.0 refinements #18: environment/temperature bands + Time to Overheat simulation

Follow-up to #17's "investigated but not implemented" note above. The user
asked to build the full thermal mechanic out, referencing a fan-made
external ship planner (`spacecraft.tools/ship-planner`) that models the
same mechanic with a "time until overheat" readout. That site was blocked
by this session's network egress policy (destination host not on the
allow-list — reported rather than routed around), so the user scraped its
client-side JS source and worked reference examples into a detailed
investigation document via a separate local session, and separately pulled
a consolidated `thermal_system` extract from the game's own CastleDB export
via Google Drive. Both sources were cross-checked against each other before
writing any code: every constant the reference tool's JS actually uses has
a confirmed real-game counterpart in the CDB's `tuning_constants`
(`NaturalHeatPlanetAdjustScale: 3.5e-5`, `NaturalHeatSpaceAdjustScale: 7e-5`,
`ByproductHeatProdColdPlanetScale`/`ByproductHeatDiffHotPlanetScale: 0.4`,
`ShipStatHeatInterfaceScale: 350`/`Power: 0.62` — already in use by this
planner's existing `heatInterfaceShip()` — `OverheatTemperature: 50`,
`OverheatCooldown: 0.25`), giving high confidence the port is both correct
and complete for what it claims to model.

- **Two temperature scales.** All the physics operates in unitless
  "internal" simulation units; the player only ever sees "display" °C.
  `displayTemperature()`/`internalTemperature()` (new in `shipFormulas.ts`)
  are exact ports of the reference tool's own conversion functions and each
  other's algebraic inverse.
- **5 selectable environments**, deliberately matching the reference tool's
  own dropdown exactly rather than the CDB's fuller planet-temperature
  list: Space (no fixed equilibrium — radiates toward heat 0), Frozen
  (-75..-55 internal), Temperate (-10..10, **default**), Hot (30..40), Very
  Hot (55..75). The CDB additionally defines `PlanetCold1`/"Cold" (its own
  note: "Please don't use. Does not really work mechanically"),
  `PlanetHot3`/"Inferno", and a distinct "Dead Frozen" tier — none exposed
  by the reference tool either, so none are exposed here.
- **`simulateShipHeat()`** ports the reference tool's core per-timestep
  function: a "natural" heat-exchange term (exponential approach toward the
  environment's own equilibrium heat), a "byproduct" term from active heat
  generation (scaled by System Efficiency — *multiplied* in the cold
  bucket, *divided* in the hot/space buckets, so a low-efficiency ship is
  safer when cold but more dangerous when hot), and a "control" term
  (radiator/engine cooling if net-positive, passive heat-source warming if
  net-negative).
- **Time to Overheat**: forward-simulated in 0.25s steps (matching the
  CDB's real `OverheatCooldown` constant) for up to 150 simulated seconds,
  against the precise internal threshold `internalTemperature(190)`
  (≈49.926) — **not** the CDB's own rounded `OverheatTemperature: 50`
  constant. Using the rounded value directly was a real bug caught during
  this session's own re-verification (see below): the ~0.15% precision gap
  measurably shifted every computed time. `null` return means "Never"
  within the simulated horizon. Deliberately scoped to only this one
  threshold, matching the reference tool exactly — the CDB's own
  `st.HeatState` bytecode enum confirms a fuller real in-game ladder exists
  (Cold/Freeze/CriticalCold/CriticalHeat too), but the reference tool this
  planner is matching implements only Overheat.
- **Wired end-to-end**: `ShipBuild.environment` (new optional scalar field,
  defaults via `DEFAULT_SHIP_ENVIRONMENT` when absent — a scenario input,
  not a per-part-key record, so no stale-entry migration needed, unlike
  `patches`/`modeOverrides`/etc.), a new environment `<select>` in the Heat
  panel showing each option's display-°C range, 3 new Heat stat rows (Heat
  Change/sec, Temperature Change/sec, Time to Overheat), and 3 new
  selectable Auto-Fill stats in `shipGoalStats.ts`. `timeToOverheatSeconds`
  maps its `null` ("Never") case to `+Infinity` in its `get()` reader, since
  bigger is always safer for this stat — it then naturally satisfies any
  `>=` threshold and only a `<=` against an infinite threshold of its own.
  `shipOptimizer.ts`'s `evaluate()`/`bestMove()`/`runAutoFill()` all thread
  the build's environment straight through to `computeShipTotals()` — a
  fixed scenario parameter the search itself never changes, only parts are
  searched. Export/import (`BuildSelectorBar.tsx`/`store.ts`) round-trip it
  like every other build field.
- **Bug caught during this work**: the first port hardcoded the overheat
  threshold as the CDB's own rounded `50` instead of computing
  `internalTemperature(190)` at runtime like the reference tool does.
  Caught by writing regression tests that reproduce the reference tool's
  own documented worked examples exactly (not loosely) — 3 of 4 new
  `simulateShipHeat` tests came back measurably wrong (e.g. `8.726...`
  where the reference tool's own reported figure was `8.653...`) until the
  threshold was switched to computing the precise value at call time.

**Verified**: `npm run typecheck` and `npm run test` pass (312/312). Golden
regression tests in `shipFormulas.test.ts` cover the display/internal
temperature conversion (round-trip + each environment's documented range),
an environment sweep showing a fixed heater overheats sooner in a hotter
environment, a radiator strong enough to prevent overheating entirely, and
System Efficiency's opposite-direction effect in the hot vs. cold buckets.
New `shipOptimizer.test.ts` cases confirm a build's environment actually
changes Auto-Fill's computed Time to Overheat, that maximizing Time to
Overheat as an objective adds cooler modules, and that a Time to Overheat
constraint drives the same. Live-verified under `xvfb-run` + a fresh-profile
Playwright Electron driver against the real built app: confirmed all 5
environment options render with correct display-°C ranges, default
selection is Temperate, switching to Very Hot correctly changes Time to
Overheat, and both new heat stats appear as selectable Auto-Fill
objectives.

### Post-#18 addendum: re-verification against both sources, and one flagged, unresolved discrepancy

After #18 shipped, both source documents (the investigation doc's verbatim
reference-tool JS, and a fresh re-download of `thermal_system.json`'s
`tuning_constants`) were re-checked independently against the shipped code —
not from memory, a literal fresh pull of both. Every formula, environment
definition, and constant matched exactly except one:

- **`OverheatTemperature`**: the CDB's own `tuning_constants` gives a flat
  `50`. The reference tool's own UI/code hardcodes `190` and runs it
  through `internalTemperature()` (`Y()` in the tool's own minified source)
  before comparing against simulated heat — `internalTemperature(190)` ≈
  `49.926`, not exactly `50`. This planner deliberately uses the tool's
  `190`/`internalTemperature()` path (see the long comment on
  `overheatThresholdDisplay` in `shipFormulas.ts`), not the CDB's raw `50`,
  because the goal was replicating the reference tool's exact reported
  numbers — confirmed to 10+ significant figures against its own worked
  examples (§3a/§3b/§3c of the investigation doc) — not building the most
  literal simulation from the raw game constant.
- These two numbers almost certainly describe the same real threshold in
  two different unit spaces (CDB's `50` reads as already-internal;
  `displayTemperature(50)` ≈ `190.48`, which a site author would plausibly
  round to "190" for a UI label) — but that reading is **unconfirmed**, since
  neither source documents which unit space its own constant is in.
- **If a real in-game overheat is ever observed to disagree with this
  planner's "Time to Overheat" prediction**, this is the one place already
  flagged as a candidate cause — try swapping `overheatThresholdDisplay: 190`
  for a hardcoded internal `50` (skip the `internalTemperature()` call at
  its point of use in `simulateShipHeat()`) as the first thing to test,
  rather than starting a fresh investigation. Every other constant/formula/
  environment-range this planner uses was independently confirmed to match
  the CDB exactly, so this is the one and only spot with any known
  ambiguity.

## Post-v2.0 refinements #19: Cold/Critical Cold/Critical Heat thermal ladder

Follow-up to #18: the reference tool only implements a single Overheat
threshold, but the game's own `st.HeatState` runtime enum (pulled from
compiled bytecode) has six states — `Normal`/`Overheat`/`CriticalHeat`/
`Cold`/`Freeze`/`CriticalCold`. User asked to build out the cold side.

- **`Freeze` deliberately not modeled.** Searched both the consolidated
  `thermal_system` extract and the full raw `data.cdb.json` export for any
  `FreezeTemperature`-style constant — zero matches anywhere. `Freeze` only
  appears as an enum value and in an alert-text catalog, with no confirmed
  numeric threshold to place it at between Cold and CriticalCold. Rather
  than guess (e.g. the midpoint between Cold and CriticalCold), it's left
  unmodeled — a real in-game state name with no crossing point in this
  planner. Flagged to the user before implementing; confirmed to skip it.
- **`CriticalHeatTemperature`/`ColdTemperature`/`CriticalColdTemperature`**
  (all confirmed `tuning_constants` entries: `100`/`-25`/`-100`) added as a
  two-tier ladder on each side, going beyond the reference tool's own scope
  (which only ever implements Overheat). Used as literal internal-units
  values straight from the CDB, under the same "CDB's raw constant is
  probably already internal units" reading the addendum above establishes
  for `OverheatTemperature` — unconfirmed for these three specifically, but
  there's no reference-tool runtime value to check them against the way
  `190`/`internalTemperature()` could be checked for Overheat, so this is
  the most consistent reading available. If that reading is ever proven
  wrong, it's wrong for all four thresholds together, not independently.
- **Generalized, not duplicated**: the previously Overheat-only forward
  simulation loop in `simulateShipHeat()`/`shipFormulas.ts` became
  `simulateTimeToThresholds()`, tracking a near+far threshold pair in one
  direction (rising or falling) per pass — two passes per call (one each
  direction) instead of duplicating the loop four times.
- **A real, load-bearing finding, not a guess**: traced through the model's
  own physics and confirmed by sweeping every environment against extreme
  parts (100,000-unit radiators, 1% System Efficiency, near-zero Heat
  Interface) that **Critical Cold is unreachable by any possible ship**
  given this planner's 5 environments. The `control` term's cooling branch
  is capped so it can never push heat below `0` in a single step, and every
  environment except Frozen has a resting equilibrium at or above `0`
  internal, so heat only ever approaches `0` from above — it can't cross
  further into deep negative territory. Frozen's own equilibrium (`-65`
  internal) is the coldest available, already past Cold (`-25`) but short
  of Critical Cold (`-100`), and every environment's equilibrium is a fixed
  point once reached (zero net heat generation means zero net heat change,
  forever) — so nothing can push a ship any colder than wherever its chosen
  environment already rests. Flagged to the user before shipping; confirmed
  to add the stat anyway (correct, if currently always "Never" — becomes
  meaningful the moment a colder environment, e.g. the CDB's own "Dead
  Frozen"/`PlanetCold3` at `-130` to `-105`, is ever added).
- **Wired end-to-end** the same way as #18's `timeToOverheatSeconds`: new
  `ShipTotals` fields (`timeToCriticalHeatSeconds`/`timeToColdSeconds`/
  `timeToCriticalColdSeconds`), 3 new Heat panel stat rows (Critical-tier
  rows use `critical` styling, Cold uses `warning` — same convention as
  Overheat), 3 new selectable Auto-Fill stats in `shipGoalStats.ts` (same
  null→`+Infinity` "bigger is safer" convention).

**Verified**: `npm run typecheck` and `npm run test` pass (319/319 — up
from 316, 3 new `shipFormulas.test.ts` cases confirming Critical Heat is
reached strictly later than Overheat on the same trajectory, that a bare
Very Hot hull sits at a true fixed point past Overheat but never reaches
Critical Heat, and that no environment except Frozen's own already-there
equilibrium ever reaches Cold/Critical Cold even under extreme parts; 3 new
`shipOptimizer.test.ts` cases confirming Auto-Fill can maximize Time to
Critical Heat by adding coolers, that environment threading reaches the new
cold-side stats correctly, and that a Time to Cold constraint evaluates
correctly). Live-verified under `xvfb-run` + a fresh-profile Playwright
Electron driver: confirmed all 3 new stat rows render, Frozen shows "Time
to Cold: 0.0s" / "Time to Critical Cold: Never", Very Hot shows "Time to
Overheat: 0.0s" / "Time to Critical Heat: Never" (matching the bare-hull
fixed-point finding exactly), and all 3 new stats appear as selectable
Auto-Fill objectives.

## Post-v2.0 refinements #20: a real Auto-Fill bug found from a reported build, plus consistency/UI cleanup

Five items from a single round of user feedback, the centerpiece being a
genuine Auto-Fill bug reproduced against the user's own exported build
(`spacecraftshipautotest.json` — locked Cockpit/FTL Engine/Mag-Plasma Tank/
Radar/Shield, no hull/generator/battery/engine) with their exact reported
goal: maximize Boost Speed, System Efficiency >= 50%, Power Production >=
90% of (Engine + Boost usage). The reported result had **zero Engines** —
not just suboptimal, entirely unflyable.

- **Root cause, confirmed by direct reproduction before touching any code**:
  with no Engine placed, the power-ratio constraint's denominator is ~0, so
  it's trivially satisfied (see `RatioConstraint`'s own doc comment — "no
  Engines" reads as "nothing to be a percentage of"). The instant *any*
  Engine gets added, that denominator jumps from ~0 to a real number
  (Engine draw plus, especially, Boost draw — often hundreds of MA) while
  power production stays small (one starter Generator), so a single Engine
  addition can turn a trivially-satisfied ratio constraint into a badly
  violated one needing *several* Generator additions to fix, not one. The
  search's own combo lookahead (see #16/#18/#19's writeups) only ever tried
  *one* repair step after the objective-improving move — nowhere near
  enough here — so it correctly judged every single-Engine addition as
  unfixably worse and never took it, leaving Boost Speed pinned at its
  zero-Engine floor of 5 forever. Confirmed by direct computation before
  any fix: adding 1 cheap Engine + 1 small hull piece restored System
  Efficiency fine, but dropped the power ratio to ~11% against a 90%
  requirement — nowhere close, and completely invisible to a one-step
  repair.
- **Fix: `repairToConvergence()`** — the combo lookahead's single repair
  step became a full repair *chain* (repeatedly taking whichever move most
  reduces violation until satisfied or nothing helps, same logic the outer
  loop's own repair phase already uses, factored out and reused). A second,
  subtler bug turned up immediately once this shipped: plain violation-
  reduction scoring can't tell "add 8 Generators" apart from "undo the
  Engine that caused this" — reverting the Engine is a strictly *bigger*
  one-step violation reduction (straight back to the previously-satisfied
  state) than any incremental repair move, so an unprotected repair chain
  reliably backtracked and erased the very move it was supposed to build
  on. Fixed with a `protectedKeys` parameter — the repair chain simply
  can't touch whichever candidate key(s) the objective move just increased,
  removing the backtrack option entirely and forcing genuine forward
  repair. Reproducing the user's exact build+goal after both fixes: Boost
  Speed went from a stuck **5** to **49.1**, with 4× "Long Haul Booster"
  Engines, 2× Fusion Generator, a battery, and real hull — fully valid,
  fully satisfied.
- **Hull material choice (Thermal Titanium vs. Levinium+Solid), investigated
  and resolved as a side effect of the same fix, not a separate bug.** In
  the original (buggy) run, the search never got far enough to need much
  hull at all — Thermal Titanium happened to be the first cheap choice that
  cleared the System Efficiency floor early, and a search that's already
  stuck can't discover a materially different hull strategy since that
  would need reverting multiple already-placed pieces, which single-move
  greedy search doesn't do. Once the repair fix let the search actually
  chase Boost Speed properly, needing real hull to support 4 Engines, it
  independently switched to **Levinium** (confirmed via `hullFrames.json`:
  much better System-Support-per-weight than Thermal Titanium, and weight
  matters directly to Boost Speed's own formula) — with zero code changes
  targeting hull selection specifically. Separately confirmed by hand
  against the real stats: Levinium alone has far better Support/weight but
  terrible Frame/weight (hurting Integrity badly at scale); Solid Frame has
  zero Support but excellent Frame/weight; Thermal Titanium sits at a
  reasonable middle point. Which combination is actually "best" depends on
  which stat the search is optimizing for — Effective Hull/Integrity were
  never the configured objective in the reported run, so the search
  correctly had no reason to optimize for them.
- **"Fully maximize, don't stop at the minimum passing value" + optional
  Min/Max objective bounds.** Added `AutoFillGoal.objectiveMin`/
  `objectiveMax`: the bound *beyond* the optimization direction
  (`objectiveMin` for maximize, `objectiveMax` for minimize) is a required
  floor/ceiling, folded into the same constraint-evaluation machinery as
  any other `GoalConstraint` (targeting the objective's own stat key, so it
  gets the same real-vs-search-proxy handling for free); the bound *in* the
  optimization direction (`objectiveMax` for maximize, `objectiveMin` for
  minimize) is an optional satisficing target — once the real value reaches
  it, the search stops chasing further gains on that objective, clipping
  both sides of every gain comparison to the same capped value so the
  greedy search naturally sees zero further improvement past it. Leaving
  both unset (still the default) means "no cap" — keep optimizing as far as
  possible, which combined with the repair-to-convergence fix above is what
  actually delivers on "absolutely maximise that stat" for the common case
  with no bounds set at all. New Min/Max number inputs in
  `AutoFillModal.tsx`, both optional, labeled dynamically based on the
  selected direction.
- **Blueprint Manager's "Mark all owned"/"Mark all unowned" buttons were
  silently unstyled.** Both already used `className="btn"`, but `.btn` is
  scoped per-feature-view everywhere else (`.crafting-calculator-view
  .btn`, `.ship-planner-view .btn`, `.corp-requests-view .btn`) —
  `BlueprintManager` is a global, app-wide component (opened from the top
  bar, not nested inside any feature view), so those rules never applied at
  all and the buttons rendered as bare default browser buttons. Fixed with
  a new global `.btn` rule in `theme.css`; higher specificity on every
  existing `.foo-view .btn` rule means this changes nothing for any
  already-styled button, only fills in the gap for components outside a
  feature view.
- **"Hide unowned recipes" moved from a Crafting-Calculator-only toolbar
  button into a persisted, global Settings checkbox**, and its effect now
  reaches everywhere, including Ship Planner. Previously this was a
  session-only local Zustand store (`useHideUnownedStore`) read only by
  Crafting Calculator's own toggle and Base Planner's recipe pickers — Ship
  Planner's `PartCatalog.tsx` had a completely separate, *hard* gate
  (`isItemOwned()`, unconditional) hiding any part with no owned recipe no
  matter what, a deliberate departure from the app's "flag, don't gate"
  convention decided in refinement #17. The user asked for real
  consistency: one global setting controlling visibility everywhere, same
  behavior in every tool. `hideUnownedRecipes` moved into the persisted
  `useSettingsStore` (alongside `showUnobtainable`); `useOwnedRecipes()`
  now reads/writes it there instead of its own local store; Ship Planner's
  hard filter was replaced with the same `isRecipeVisible()` flag-or-hide
  check every other tool already uses, plus a new `OwnershipBadge` on each
  part row so an unowned-but-visible part is flagged instead of silently
  indistinguishable from an owned one. `HideUnownedToggle.tsx` and its
  dedicated `.hide-unowned-toggle` CSS were deleted (fully superseded by
  the Settings checkbox, not left as dead code).
- **Trimmed the "Show unobtainable items" settings description** — removed
  the long explanatory paragraph, kept just the label, per explicit
  request ("too long and not needed").
- **Power Production ratio preset default changed from 80% to 100%**
  (`AutoFillModal.tsx`'s `POWER_RATIO_PRESET`) — the Heat Dissipation
  preset's own 80% default is untouched, this was specifically about power.

**Verified**: `npm run typecheck` and `npm run test` pass (325/325 — up
from 319). New `shipOptimizer.test.ts` cases reproduce the exact class of
bug found: a combo needing multiple repair moves (not one) after an
objective move breaks a ratio constraint, a dedicated check that the
repair chain doesn't undo the objective move it's supposed to be building
on, and 4 cases covering `objectiveMin`/`objectiveMax` as both a required
bound and a satisficing cap in both directions. Live-verified end-to-end
under `xvfb-run` + a fresh-profile Playwright Electron driver, including
re-running the user's *exact* reported scenario against their *exact*
exported build file: confirmed the Blueprint Manager buttons now render
with real theme styling, the Settings dialog shows both checkboxes with
the trimmed/added description text, Ship Planner's part catalog shows
fewer rows with the global toggle on than off (proving it's a real,
reactive flag rather than a hard gate), the Power ratio preset now starts
at 100%, the Min/Max objective inputs render, and — the actual fix under
test — importing the user's build and running their exact goal now adds
4× Long Haul Booster Engines, 2× Fusion Generator, and real hull, with
`result.satisfied: true`, instead of the originally-reported zero-Engine,
unflyable result.

## Post-v2.0 refinements #21: multi-restart Auto-Fill search, with progress and cancel

User direction: an Auto-Fill run doesn't need to be instant — spending
minutes trying "hundreds, thousands, or more combinations" is fine and
expected — but it must never *look* hung for hours. Progress/cancel was
called out as nice-to-have; the actual priority was making a bigger time
budget buy a better build.

- **Measured before building anything, and the obvious approach turned out
  to be worthless *for the realistic case*.** The assumption going in
  (recorded in the previous backlog entry) was "raise `maxIterations`."
  Benchmarked against the real reported build — Boost Speed **with** its
  two constraints — at caps of 150 / 500 / 1000 / 2000: **identical result
  every time**, same parts, same 49.10 Boost Speed, same ~1s runtime,
  converging after ~31 iterations regardless. Greedy hill-climbing halts
  the moment no single move improves anything, so extra iteration budget is
  never consumed. Raising the cap alone would have been a no-op shipped as
  a feature.
  - **Correction/nuance found later (see the objective-sweep note below):**
    that result is specific to a *constrained* goal. Constraints are what
    make the objective bounded and therefore convergent. Without them the
    cap binds at every value tested and the objective grows without limit —
    so "raising the cap does nothing" is true of constrained searches, not
    of the search in general.
- **What actually works: multi-restart ("basin hopping").** New
  `runAutoFillSearch()`/`runAutoFillSearchSteps()` repeatedly re-run the
  existing single greedy descent from randomly *perturbed* versions of the
  best-known loadout, keeping the best result across all restarts. The
  unperturbed descent is always the first candidate, so this can only match
  or beat the old behavior, never do worse. Perturbation is deliberately
  crude (bump a few random unlocked part quantities, biased toward adding
  since removals are already easy for a descent to find) — the following
  descent does the real optimizing, the perturbation only has to land in a
  different basin.
- **Confirmed to matter, with a measured local-optimum escape.** On the
  reported build the gain is modest but real: 49.10 → **49.17**, via a
  structurally different loadout (7 engines rather than 6), found within
  ~10s and stable after. The stronger evidence is the trap case: starting
  from a deliberately over-seeded hull, a single descent is stuck at
  **46.19**, while multi-restart from that same start reaches **49.17** — a
  6.5% improvement, escaping a local optimum plain greedy can never leave.
  Also cross-checked search quality against a ~50k-combination brute force
  over single-material engine/hull/generator grids: best found there was
  **48.37**, *worse* than the greedy result, confirming the mixed-material
  solutions the search finds are genuinely good and this isn't papering
  over a weak search.
- **Time budget, not iteration count, is the user-facing knob** — since
  iteration count provably doesn't govern anything, and wall-clock is what
  the user actually reasons about. New "Search effort" selector: Quick
  (~2s), Standard (~15s, default), Thorough (~60s), Exhaustive (~5 min).
  The budget bounds "stop starting new descents", so a single in-flight
  descent can overshoot slightly — bounded overshoot, not a hard interrupt.
- **Progress and cancel, driven by a generator.** `runAutoFillSearchSteps()`
  is a generator yielding an `AutoFillProgress` after each descent;
  `runAutoFillSearch()` drains it synchronously (tests), while
  `AutoFillModal.tsx` drives it one step at a time with an `await` between,
  so the renderer can paint and register clicks. One implementation, two
  drive modes, no duplicated search logic. The modal shows a progress bar
  (elapsed vs. budget), a live loadouts-tried counter, and the best
  objective found so far, plus a "Stop & keep best so far" button —
  cancelling returns the best result found, reusing the existing
  "closest loadout found" result framing rather than discarding the run.

**Verified**: `npm run typecheck` and `npm run test` pass (331/331, up from
325 — 6 new `runAutoFillSearch` cases: never worse than a single descent,
deterministic for a given seed, stops at `maxRestarts`, honours
`shouldCancel` mid-run while still returning a satisfying result, reports
monotonically non-worsening progress after every descent, and respects a
time budget instead of running to `maxRestarts`). Live-verified under
`xvfb-run` + a fresh-profile Playwright Electron driver against the user's
own imported build: sampled the running search four times and watched the
progress bar advance (5.1% → 14.8%), the counter climb (16 → 73 loadouts),
and best-so-far improve in real time (43.53 → 43.67) — proving the UI
genuinely paints during a long search rather than freezing — then clicked
Stop mid-run and got a fully-satisfying loadout back (44.25 Boost Speed, 84
loadouts tried in 9.6s, 8 part changes).

### Does #21's behaviour generalise beyond Boost Speed? Objective sweep

All of #21's benchmarking used one objective (Boost Speed — maximize, on a
continuous unclamped stat). Swept 12 objectives covering the structurally
different kinds (maximize/minimize, continuous/discrete, clamped/unclamped,
nullable) from the same real build with locked parts and **no** constraints,
single descent vs. an 8s multi-restart search:

| Objective | Single | Multi-restart | Outcome |
|---|---|---|---|
| Boost Speed | 76.17 | 91.45 | better |
| Top Speed | 22.04 | 37.32 | better |
| Ship Points | 4,314 | 27,012 | better |
| Maneuverability | 85,847 | 172,854 | better |
| Power Storage | 5.96M | 23.9M | better |
| Total Build Value (min) | 34,683 | 20,283 | better |
| Effective Hull | 2,700 | 2,702 | marginal |
| System Efficiency | 100.00 | 100.00 | same (at the clamp ceiling — optimal) |
| Integrity | 192.11 | 192.11 | same |
| Time to Overheat | ∞ | ∞ | same (degenerate — see below) |
| Total Parts (min) | 7 | 7 | same (trivial minimum) |
| Weight (min) | 128 | 128 | same (trivial minimum) |

- **The "never worse than a single descent" guarantee held in all 12 cases**
  — that property generalises by construction, and is the one thing that
  holds unconditionally.
- **Unconstrained maximize objectives are unbounded, which is why the cap
  binds there.** Re-benchmarked three of the cap-hitting objectives at
  150/400/1000 iterations: every run hit the limit, and the value kept
  climbing — Boost Speed 76 → 89 → 111, Maneuverability 86k → 231k → 579k,
  Power Storage 5.96M → 15.96M → 39.96M. Power Storage grows *exactly*
  linearly at 40,000 per iteration: one more battery, every step, forever.
  There is no optimum to converge on, so the search consumes whatever
  budget it's given and returns an increasingly absurd ship. This is not a
  cap-tuning problem — raising the default would just buy slower, sillier
  unconstrained results (a 1000-iteration run already takes ~50s). The real
  fix is user-side: constrain the goal, or use #20's `objectiveMax`
  satisficing bound. Worth considering a UI hint when a maximize goal is
  run with no constraints at all.
- **`timeToOverheatSeconds` is degenerate as a *maximize* objective.** Any
  build that never overheats maps to `+Infinity` (see shipGoalStats.ts), so
  every such build ties and the search stops immediately (converged in 2
  iterations). It behaves correctly and is genuinely useful as a
  *constraint* ("≥ 30s"); maximizing it is close to meaningless. Not a bug
  — a consequence of the null→Infinity convention — but a sharp edge.
- **Restart throughput varies enormously**: 2–3 restarts vs. up to 399
  within the same 8s budget, because descent cost is objective-dependent.
  The objectives that benefit most from restarts (speed-type goals) are
  also the slowest per descent, so Standard (~15s) buys them far fewer
  attempts than it buys a cheap objective — an argument for Thorough on
  those specifically.

## Post-v2.0 refinements #22: "Optimal FTL Engine" weight bound, and raising the iteration cap

Follow-up to #21's finding that unconstrained maximize goals are unbounded.
User-supplied domain knowledge closed the gap: exceeding the equipped FTL
Engine's rated weight doesn't block FTL travel, it just costs more
mag-plasma, so a player normally wants the engine to actually support the
ship — which puts a natural soft ceiling on total weight.

- **Investigated the data before implementing, and it changed the design.**
  The stat is `Optimal up to` on the FTL Engine. Two things turned up that
  the original request didn't account for, both confirmed directly against
  `data.cdb.json` (not our extract):
  1. **Only 3 of the 6 FTL Engines publish it** — Light (500), Mid-weight
     (1500), Heavy (5000). Eco, Advanced Solo and Advanced Support have no
     value at all. That matters because **Advanced Support has nearly double
     the Heavy's raw `FTLEngineWeightCapacity` (4800 vs 2400)** — it's
     arguably the better heavy-ship engine, yet publishes no optimal weight.
     Leaving it selectable would let the search equip it and grow weight with
     no cap, defeating the option entirely.
  2. **The stat's CDB id is literally `FakeFTLOptimalMaxWeight`.** The "Fake"
     prefix marks it as an authored display guideline, not a computed
     mechanic. The real mechanic is continuous: jump fuel cost scales as
     roughly `(weight / FTLEngineWeightCapacity) ^ FTOilWeightCostPower`
     (0.9, from the constants sheet), so exceeding "optimal" is a smooth cost
     increase rather than a cliff — exactly as the user described. That's why
     this ships as a default-on *planning preference*, not a hard validity
     rule.
  - Resolution (user decision, after being shown the above): when the option
    is on, the FTL Engine slot is restricted to engines that publish an
    optimal weight. Guarantees a real ceiling (max 5000t) at the cost of
    excluding Eco/Advanced while enabled. The alternative — deriving an
    estimated optimal for the missing three by scaling their weight capacity
    — was rejected as inventing data the game doesn't state.
- **Implementation**: `optimalFtlEngine` flag on `runAutoFill`/
  `runAutoFillSearch`. `buildCandidatePool` drops FTL Engines with no
  published optimal; `evaluate()` adds a violation proportional to how far
  total weight exceeds `optimalFtlWeightCap(parts)`. Handled inside
  `evaluate()` rather than as a pre-built `GoalConstraint` because the
  ceiling isn't fixed — it moves as the search swaps engines, so it has to be
  re-read from each candidate loadout. A **locked** FTL Engine is never
  swapped (locked choices are absolute), so its own rating becomes the cap;
  a locked engine with no published optimal correctly imposes no cap.
- **Important limit, measured not assumed — this does *not* bound
  everything.** Auditing which parts actually carry weight: **only Cockpits
  (11) and Wings (8) do**, plus hull frames. Every Battery, Generator,
  Engine, Shield, Radar, Mining Laser etc. has *zero* weight. So the FTL
  weight cap bounds **hull growth**, and therefore anything weight-sensitive
  (Boost Speed, Top Speed, Maneuverability, Integrity), but it does **not**
  bound accumulation of weightless parts — "maximize Power Storage" with no
  constraints is still unbounded, because batteries cost nothing in weight.
  It becomes a true global bound only in combination with a System
  Efficiency constraint (more parts → more SP requirement → more hull → more
  weight → capped). See the module-slot item below: there is a second,
  stronger bound we don't model yet that would close this properly.

### Performance: the cap raise was harmful on its own, and why

Raising `DEFAULT_MAX_ITERATIONS` 150 → 2000 was requested as a natural
follow-on ("if weight is now capped, can the iteration cap go up or away?").
Benchmarked against real data before and after, it turned out to be a
**regression** until two other things were fixed. Recording the numbers
because the failure mode is entirely invisible from reading the code:

| | before fixes | after fixes |
|---|---|---|
| 5 searches, 12s budget each (60s budgeted) | **509s** wall clock | **61s** |
| restarts completed per search | **1** | 4+ |

Two root causes, both fixed:

1. **The repair sub-loop shared the descent's cap.** `repairToConvergence`
   is called from *inside* the descent loop and was passed `maxIterations`
   as its own `maxSteps`, making total work O(maxIterations²) — 22.5k
   evaluations at 150, 4M at 2000 (178×). Now a separate
   `MAX_REPAIR_STEPS = 150`: repair converges in a handful of steps in
   practice, so it's a runaway guard on a chain expected to be short, not a
   depth budget, and it stays fixed while the descent cap grows.
2. **Nothing bounded a descent by wall clock.** `timeBudgetMs` only gated
   *starting* a new restart, so one unbounded descent ran to 2000 iterations
   however long that took — which is how a 12s budget became ~100s, all of
   it inside restart #1. `runAutoFill` now takes an optional `deadline` and
   checks it once per outer iteration (each is already an O(candidates)
   sweep, so the `Date.now()` is free). A greedy descent's current position
   is always a real evaluated loadout, so returning a partial descent is
   safe.

**Rationing the budget per descent was tried and rejected.** Capping each
descent at ¼ of the budget did buy 4 restarts instead of 1, but dropped max
Boost Speed on real data from **259.9 to 173.2** — that descent is still
improving when the ration runs out. Restarts only pay off *after* a descent
converges, and a converged descent returns immediately without ever reaching
the deadline. So descents are bounded by the overall budget only: the ones
that actually hit it are exactly the ones where depth beats breadth.

Net: the cap raise is retained, but it is no longer the primary bound —
wall-clock is, which is what makes raising it safe. It is deliberately not
*removed*, since a genuinely unbounded objective still needs a finite
descent for the deadline check to be reached at a sane frequency.

**One accepted cost: seeded determinism now holds only while the time budget
isn't binding.** Once a descent is cut mid-flight by its deadline, two runs
with the same seed legitimately diverge — measured at a 1200ms budget as 772
vs 797 Engines on an unbounded objective. This is inherent to any
wall-clock-bounded search rather than a defect: you can have an honest time
budget or exact reproducibility under one, not both, and an honest budget is
worth more here. The seed still fully determines *which* basins get
explored; the clock determines how far each gets to go. `shipOptimizer.test.ts`'s
determinism test therefore bounds itself by `maxRestarts` with a
deliberately slack budget, and asserts `hitTimeBudget === false` so the
precondition for the guarantee is checked rather than assumed.

Test-suite note: the same tests now pin their own `TEST_MAX_ITERATIONS`
instead of inheriting `DEFAULT_MAX_ITERATIONS`. They assert search
*mechanics* (does the combo move fire, does repair avoid backtracking, are
restarts counted) on a fixture whose objective is unbounded, so inheriting
the default coupled test runtime to a production tuning value — the 150 →
2000 change alone pushed this file from ~13s to 189s and produced nine
spurious failures. Runtime is back to ~6s for the same 36 tests.

## Post-v2.0 refinements #23: Auto-Fill was adding parts that do nothing

Reported from real use: auto-filled builds contained "strange parts...
things like headlights". Reproduced and root-caused rather than guessed at.

- **21 ship parts cost 0 SP and 0 weight**, making them invisible to every
  constraint *and* to every objective: all 3 Lights, all 3 Decoratives, all
  8 Ammunition (whose stats bags are genuinely empty — a confirmed fact, not
  a data gap), both Shuttles, both Stealth Projectors, Power Projector,
  Gravitron, Magnetokinetic Shield Generator. Headlight's only stat with a
  cost is `powerUsage: 0.08 MA`, and the power-ratio constraint's
  denominator is Engine + Boost usage only, so even that is invisible.
- **The descent can't add them — but it also can't remove them.** A move is
  taken only when its gain exceeds `EPSILON`; removing a free part scores
  exactly 0. So nothing in the hill-climb ever cleans one up.
- **`perturb()` is what puts them there.** It draws uniformly from the whole
  candidate pool and 65% of its changes are additions of 1–4 units. The junk
  then rides along whenever that restart wins on the strength of its *other*
  perturbations, since `isBetter()` compares objective only.
- **Reproduced on the reported build/constraints** (max Boost Speed,
  System Efficiency ≥ 50, power ratio ≥ 90): seed 24301 returned
  `Power Projector x2`; seeds 7 and 99 returned none — all three with an
  identical objective of **49.17**. Identical result, different junk, which
  is both the tell and the reason it only showed up on *some* builds.

**Fix: `pruneFreeRiders()`**, run at the end of every descent. Greedily
removes one unit at a time from anything the search added, accepting the
removal only when it worsens neither the objective nor the violation score.
It loops to convergence rather than doing a single pass, since two parts can
be jointly load-bearing while each looks free in isolation.

The floor it may never cut below is **what the user actually placed** — a
part they put there themselves is intent, not clutter, even when the search
can prove it inert. Getting that floor right was the whole fix: the first
attempt defaulted it to `build.parts`, which in a restart is the
*perturbed* loadout, so it protected precisely the injected junk it was
meant to remove (`Power Projector x2` survived unchanged). `userParts` is
now threaded through `runAutoFill` explicitly, and the multi-restart search
passes the true original build rather than the per-restart start point.

After the fix, all three seeds return zero free-riders at the same 49.17
objective, with restart counts unchanged (169/129/139) — nothing of value
was traded away, and there is no measurable cost: the pass is a handful of
evaluations against the thousands a descent already performs.

## Post-v2.0 refinements #24: Shuttles aren't ship parts, and `[NOT IMPL]` items

Two user-reported data corrections, both settled directly against
`data.cdb.json`.

### Shuttles were never ship parts

Shuttle and Freighter were in `shipParts.json` under a `Shuttle` category.
They shouldn't be: they're base-logistics devices for automating goods
transport between bases, and **the CDB says so plainly** — their type chain
is `Shuttle → Automate → FactoredMaterial → AnyResource`, which never passes
through `ShipElement` (the root of `ShipPart`, `ShipTool` and `ShipModule`).
That was our import error, not a game-data quirk. Both rows removed from
`shipParts.json` (116 → 114); they remain in `items.json` as ordinary
craftable items, since they *are* real craftables — just not ship parts.
No code referenced the `Shuttle` category or either key, so nothing else
moved. `shuttleRange`'s stat label stays — the stat still exists on the item.

### `[NOT IMPL]` items are unobtainable, and existing flags didn't catch them

The user noticed Power Shuttle carries `[NOT IMPL]` in its description and
doesn't exist in game, and asked whether other items share it. **51 do.**
The important finding is that this signal is **almost entirely independent
of the `unlockType 3` (Cannot_Unlock) mechanism we already model**:

| NOT IMPL item's recipe | count |
|---|---|
| unlockType 0 or 1 (looks perfectly obtainable) | **26** |
| unlockType 3 (already caught by existing flag) | 12 |
| no craft row at all | 13 |

So neither flag subsumes the other, and only 12 of 51 were already handled.
**Power Shuttle is unlockType 0** — by recipe data it looks entirely
craftable, which is exactly why it was showing as available. The
description text is the only signal that catches these.

Changes:
- `Recipe.tier` widened from `'cannotUnlock'` to
  `'cannotUnlock' | 'notImplemented'`. Both behave identically (gated on the
  existing "Show unobtainable items" toggle, off by default) — the reason is
  recorded rather than collapsed precisely *because* the two signals barely
  overlap, so a future reader can tell which evidence applied.
  `isRecipeAvailable()` now gates on `tier !== undefined` rather than
  matching one literal, so adding a third reason later needs no change here.
- **`shipParts.json`: 19 parts newly flagged `hidden`** — all 5 named
  Cockpits (LR Interceptor/Raptor/Marauder, AE Skygazer, M&K Foreman),
  Fusion Generator, Isotopic Generator, LR Nitrogenerator, Power Projector,
  Paradoxical Battery, Heavy Shield, Magnetokinetic Shield Generator, both
  Stealth Projectors, 8-Tube Missile Launcher, and 4 Ammunition. Joins the 3
  already flagged (Heat Condenser, Kinetic Shield Projector, Thermal
  Shield). This also drops them from Auto-Fill's candidate pool, since
  `buildCandidatePool()` already skips `hidden`.
- **`items.json`: 18 items flagged `hidden`, 30 recipes tagged
  `notImplemented`.**
- `hullFrames.json` needed no change — all 11 Alloy X frames were already
  flagged, and Alloy X is the one material where the two signals coincide.
- Base Planner needed no change: none of its 27 buildings are NOT IMPL
  (8 unimplemented buildings exist in the CDB — Hypergate, Observatory, Sun
  Station, Cosmic Condenser, Fusion Plant, Heat Capacitor, Advanced Fuel
  Power Plant, Atmo-dome Generator — but none were ever imported).

**This partly subsumes #23's free-rider bug at the source.** Power Projector
— the exact part that reproduced it — is now excluded from the pool
entirely, as are Paradoxical Battery, both Stealth Projectors and
Magnetokinetic Shield Generator. `pruneFreeRiders()` is still required
though: **11 zero-cost parts remain legitimately selectable** (all 3 Lights,
all 3 Decoratives, Gravitron, 4 real Ammunition). Those are genuinely
obtainable and a player may want them, so they can't be filtered from the
catalog — only kept from being *added* by a search with no reason to want
them. The two fixes are complementary, not redundant.

**Sanity-checked in game — all confirmed (see #33).** The flag is data-only
and fully reversible, and nothing is deleted: everything reappears with
"Show unobtainable items" on, so removing the `hidden` / `tier` keys for an
item is the whole fix if one is ever wrong.

## Post-v2.0 refinements #25: unbottling recipes were being used as production routes

Came out of a user question — "do we track gases and liquids as crafted or
gathered?" The answer was reassuring, but checking it surfaced a real bug.

**How fluids are modelled (the answer, for the record).** As *gathered*, and
already in the same shape as crystals: the 7 fluids with recipes carry a
`Gathering · Liquid` category plus `minedFrom` nodes plus a technically-
available craft recipe, structurally identical to `Gathering · Crystal`.
Mag-Plasma, Radon, Helium and Polluted Water are modelled as pure gathered
raws in `rawInfo.json` (`Gathering · Plasma` / `· Gas` / `· Liquid`) with no
craft entry at all — correct, and not the coverage gap they first looked
like when checking `items.json` alone. Ethanol, Thermal Paste and Xenic Oil
have no `minedFrom` because they come from farm produce, not gathering.

**The bug.** The game's recipe list includes unbottling rows (`fluid <- full
bottle`), and `recipeGain` loved them: ten units out for one bottle in.
`bestRecipeIndex` was picking `Sulphuric Acid <- 1x Sulphuric Acid Bottle
=> 10` over the genuine `Chemical Factory <- Water + Sulfur` route — but
that bottle is itself made from 10x Sulphuric Acid. `craftLogic`'s cycle
detection kept it from hanging, so the symptom was a quietly wrong
materials list and depth rather than a crash.

**Fix: a general self-reference guard**, not a special case for bottles, so
any future cycle in the data is caught too. `selfReferentialRecipe()` asks
whether every input can be obtained *without already having the output*, and
recipes failing that are dropped from automatic selection in
`bestRecipeIndex`, `bestOwnedRecipeIndex` and `depthOf`.

The subtlety that makes it work: the naive reading — "does any input
transitively mention this item" — **over-fires badly**. Water has a recipe
from Sulphuric Acid, so that version condemns `Sulphuric Acid <- Water +
Sulfur` as well and leaves the item with no usable recipe at all. The right
question is whether an input is reachable by *some* route not requiring the
output, and **gathering counts as such a route** — an item with `minedFrom`
bottoms out as obtainable regardless of its recipes. That's what rescues
Water, and it's why the check is `obtainableWithout()` rather than a plain
reachability walk.

Verified across the whole catalog: **15 recipes across 9 items** are now
excluded, every one of them an unbottling row, and **0 of 312 items** ends
up without a valid recipe. Effects:

- `Sulphuric Acid` now picks `Chemical Factory <- Water + Sulfur` — the fix.
- `Stainless Bottle` (7 unbottling rows) and `Confinement Bottle` (1) keep
  their Assembler recipes, which they already picked — now for the right
  reason rather than by luck of the arithmetic.
- Depths corrected where a circular route had been passing as the shortest
  path: Water 3 → 2, Water Bottle 3 → 4.
- `Brine Water` needed a second change — see below.

### Follow-up: gathered-only items shouldn't be "craftable" at all

The user pushed back on the Brine Water outcome, correctly: it's gatherable
in game, from Brine Water Geysers. Which raised the question of whether
geyser sourcing is recorded anywhere.

**It is, and our data already had it.** The CDB carries an explicit
`resource@props@geyser` sheet with a `fluid` field — 6 real geysers (Water,
Brine Water, Vitriol→Sulphuric Acid, Mercury, Helium, Radon) plus 3 debug
rows all pointing at Water. Every one of those that exists in `items.json`
already carries a `minedFrom` entry with rarity `Geyser`; Helium and Radon
are in `rawInfo.json` as pure raws. Nothing needed tagging. That existing
data is exactly what `obtainableWithout()` keys off, which is why the
Sulphuric Acid fix worked in the first place.

But it exposed the other half of the problem. Brine Water's *only* recipe is
self-referential, so `availableRecipeEntries` fell back to it, and
`isCraftable()` — which was just "does an ITEMS entry exist" — kept it as a
crafted node. A plan for it recursed into Brine Water Bottle, hit
`craftLogic`'s cycle guard, and emerged demanding the very Brine Water it
was supposed to be producing.

`isCraftable()` now also requires at least one usable recipe
(`hasUsableRecipe()`), so an item the data gives no way to *produce* is
reported as something you acquire — which for Brine Water means "go gather
it", the true answer. `depthOf()` likewise returns 1 for such items rather
than a depth measured through a route no plan will ever take.

Safe to change because `isCraftable` has exactly two call sites, both in
`craftLogic`, both the craft-vs-acquire decision itself. And the blast
radius is one item: a whole-catalog scan finds **Brine Water is the only
one of 312 with no usable recipe**.

That fixed the breakdown — `buildCraftsRequired` now returns no craft rows
and `materials: { 'Brine Water': 10 }` — but live-checking the actual panel
showed it *still* rendering "Brine Water via Brine Water Bottle" at the top.
`planSummary.ts` builds the flagged-target rows straight from
`bestOwnedRecipeIndex`, never consulting `isCraftable`, so the panel
contradicted itself: a craft row citing the bottle sat directly above a
breakdown correctly saying "acquire 10x Brine Water". That path now checks
`hasUsableRecipe` too, rendering `via —` with zeroed recipe-derived cost and
byproduct maths and no recursion into the bottle. Worth noting the unit
tests all passed while this was still wrong — only driving the real UI
caught it.

One unintended change crept in and was reverted: the default target quantity
had been reading `bestOwnedRecipeIndex`'s output even when a different
recipe was selected, and restructuring briefly switched it to the selected
recipe's. Harmless-looking, unrelated to this fix, and not something to
change silently — restored exactly, with only the gathered case (which has
no meaningful batch size, so defaults to 1) differing.

Unbottling remains manually selectable throughout — it *is* a real action in
game if you already hold full bottles. It just isn't a way to produce the
fluid from raw materials, which is the only claim this guard makes.

## Post-v2.0 refinements #26: internal module slots

Implemented after the user confirmed the rule in game. **A hull part with
System Support > 0 provides exactly one module slot; every other part
provides none — including Cockpits and Wings, which can carry System Support
themselves.** So the predicate is "hull part with SP > 0", not "any part with
SP > 0". Solid frames have `sp: 0` and no slots, consistent either way.

- **Internal vs external is read straight from the CDB's `itemType` tree**,
  where `ShipModule` is literally named *"Internal Module"* and `ShipTool`
  *"External Module"*. All 114 catalog parts resolve by name, and every one
  of our categories falls entirely inside a single branch — none is mixed —
  so `INTERNAL_MODULE_CATEGORIES` is a restatement of the game's own
  classification rather than a hand-drawn line. Internal: Battery, Control
  Module, FTL Module, Heat Module, Inventory Module, Module, Power
  Generator, Shield.
- `computeShipTotals` counts `moduleSlotCapacity` / `moduleSlotsUsed`,
  detecting hull via `HULL_FRAMES_BY_KEY` rather than parsing resolvePart's
  `"Hull (Material)"` label, so it can't drift if that string changes.
  `checkModuleSlots` joins the other hard validity rules, and a
  Module Slots row sits beside Decoration in the totals panel.

**This is the bound that finally caps weightless accumulation, and it's now
measured rather than predicted.** Maximizing Power Storage with no
constraints used to run away forever (batteries weigh nothing). On the
reported build it now settles at **114 batteries / 114 slots, 1496t against
the locked Mid-weight FTL Engine's 1500t optimal** — every extra battery
demands another hull piece, hull has weight, and the FTL cap (#22) bounds
that. The two rules compose exactly as intended.

### The subtle part: counted issues gave the search no gradient

Every other validity rule is all-or-nothing, so scoring `issues.length *
1000` works for them. Slots are a magnitude, and treating them the same way
**deadlocked the descent**: from a bare Cockpit, adding a Generator resolves
Power Production but creates a slot violation, leaving the count at 2 — no
improvement, so never taken. Adding hull first improves nothing either,
because there is no shortfall yet. A greedy single-move repair sees a flat
landscape in every direction and stops with an invalid ship. Auto-fill from
an empty build returned `{cockpit: 1}` and gave up after one iteration.

`evaluate()` therefore scores the slot shortfall by magnitude *instead of*
counting it as an issue: `countedIssues * 1000 + slotShortfall * 500`. The
Generator now trades 1000 for 500 and gets taken, and each hull piece after
it is a further visible gain. `satisfied` still demands `validityIssues` be
empty, so this shapes only the search's gradient, never the verdict.

**Test fixture, two corrections.** The synthetic fixture placed Generator +
Battery on a single hull piece — a ship that can't exist under the real
rule — so baseline builds went to 2 hull pieces, and the multi-repair test
to 4 (it needs room for a Battery plus 2 Generators, with hull locked). The
fixture's Heater/Cooler were also recategorised `Heat Module` → `Heat
Tools`: they stand in for Radiators, which really are external and consume
no slot, so tests placing 100 of them stay about heat rather than becoming
about slots. Category only affects power splitting in `shipLogic`, so no
heat behaviour changed.

One genuine cross-rule interaction surfaced in the FTL tests and is worth
recording rather than papering over: **a Small FTL Engine (optimal 100t)
cannot support a ship large enough to house its own modules.** Generator,
Battery and the engine are 3 internal modules needing 3 hull pieces at 50t
each, so any valid ship already weighs 155t. Those tests moved to the Large
engine (400t); the conflict is real, not a fixture artifact.

## Post-v2.0 refinements #27: back up and restore everything

One action exporting *all* persisted data to a single file, and the inverse
restore — distinct from Ship Planner's per-build export/import
(refinements #7), which only ever handles one build.

Every Zustand store already persists to its own JSON file via
`createElectronStorage` (see `store/persist.ts` and `src/main/store.ts`), so
an export is "read every one" and a restore is "write every one back". The
pure build/parse halves live in `store/backup.ts` free of `window.store`, so
they're unit-tested without Electron; the async wrappers around them are
thin. UI sits in the Settings dialog, reached from the title bar cog.

**7 of the 9 stores are included.** Two are deliberately left out, both
machine-specific rather than user data: `windowState` (the main window's
position and size — restoring it onto a different monitor layout would put
the window somewhere unhelpful or offscreen) and `overlayWindow` (whether
the overlay window is currently open, written by the main process — live
window state, and a restore shouldn't reach out and open a window).

Three decisions worth recording:

- **A restore reloads the app.** Zustand's `persist` hydrates once at
  startup, so the live stores would still hold pre-restore state and write
  it straight back over the files on the next change. Reloading re-hydrates
  everything from what was just written, and also clears derived caches
  (`dataAccess`'s depth/self-reference caches, machine sync) that a
  piecemeal `rehydrate()` would leave stale.
- **An absent store key is left alone; an explicit `null` clears.** An older
  backup simply predates a store, and wiping the user's current data for it
  would be a silent loss they never asked for. `null` is different — that's
  what "this store was empty when exported" round-trips as.
- **Unrecognised store keys are reported, not dropped silently**, so
  restoring a newer export tells the user which sections were skipped
  rather than quietly losing data they believed was in the file.

`parseBackup` guards the destructive path. The realistic mis-click is
picking a single-build export, so that case is named explicitly in the
error: *"it may be a single Ship Planner build, which imports from the Ship
Planner's own Import button."*

### A real bug this surfaced: confirm dialogs were unclickable from a modal

`DialogHost` is mounted once at the app root, so it renders *before*
`SettingsDialog` in the DOM — and both used `.prompt-dialog-overlay` at
`z-index: 100`. At equal z-index the later element wins, so the restore
confirmation appeared *underneath* the Settings dialog: visible, but its
buttons could not be clicked. Anyone using Import all data would have hit
it. Fixed with a `.dialog-host-overlay` class at `z-index: 200`, since a
confirm/alert raised *from* another modal must always sit above it. Latent
for any modal asking for confirmation — this feature was just the first to
do it, and only driving the real UI caught it (the unit tests were green
throughout).

Verified end to end under Electron: export writes a 7-store file with
window state excluded, wiping every data file on disk drops the app back to
a default build, restoring returns the original build and rewrites all
seven files, and a single-build file is rejected with the message above.

## Post-v2.0 refinements #28: Permit Manager, and splitting recipe availability

Reported problem: a player could mark Levinium 4x3x2 unowned while leaving
the other two Levinium hull pieces owned — impossible in game, where the one
"Very Light Alloys" permit grants all of them. Recipe availability actually
works two ways, and the Blueprint Manager was modelling only one.

### What the CDB turned out to support

`permit.unlocks.craft[]` is an explicit permit → recipe mapping, and
`craft.unlockType` is the game's own "how do you obtain this" enum:

| unlockType | meaning | our recipes |
|---|---|---|
| 0 | Permit | 260 (+15 downgraded, below) |
| 2 | Blueprint drop | 68 |
| 1 | no known source | 16 |
| 3 | Cannot_Unlock | 17 |
| 4/5/6 | study actions, dismantle, base decor | not modelled |

**All 376 of our recipe rows matched a CDB craft uniquely** (on output name +
input set, matching against every output so byproduct-shaped unbottling rows
resolve too), with zero ambiguity — so the split is exact rather than
heuristic. The user's own example confirms the reading: `Wire` (1x Copper) is
unlockType 0 from "Modular Systems", while `BP_IronWire` and
`BP_AluminiumWire` are unlockType 2 with no permit.

There are **no per-recipe "Blueprint: X" items** in the CDB — one generic
`Blueprint` item exists and the game names instances at runtime from the
craft. So blueprint-ness comes from unlockType, not an item list.

### The naming problem, and the field that dissolved it

55 of the 107 craft-granting permits have an empty `name`, including
`P_ThermalPlating`/`P_ThermalPlating2` which grant 19 hull pieces between
them. No second source has names — the Drive `permit.csv` is the same export.

`permit@requires` resolved it. Requirements come in three kinds — another
permit, an **item**, or a character attribute — and the discriminator is
exact:

| | requires permits/attributes | requires an item |
|---|---|---|
| **Named** (52) | all 52 | none |
| **Nameless** (55) | 22 (also item) | all 55 |

Nameless ⟺ item-triggered. Those are the permits the game auto-grants on
discovering a material (`P_Iron` ← Iron Nugget) and never shows as permits,
exactly as the player described. So they are **computed, not listed**: the
Permit Manager shows only the earnable ones, and a derived permit resolves
from its prerequisites. Owning "Ship of Steel" turns on the Thermal Steel
hulls with no `P_ThermalPlating` row for anyone to find.

The player's recollection that Thermal Steel needs *both* "Molecular
Materials" and "Ship of Steel" is right, and the data has it — as two
separate permits: Molecular Materials grants the **Thermal Sheet** input,
Ship of Steel grants the **hull pieces**. Nothing needed hand-tagging.

### Design

- `permits.json` is generated from the CDB and committed (the export isn't).
  Each recipe in `items.json` gains an `unlockSource`.
- Ownership splits into `ownedPermits` + `ownedBlueprints`, with
  `ownedRecipeKeys` **derived** from both. That keeps the ~20 existing call
  sites unchanged, and makes the invariant structural: partial ownership of a
  permit group has nowhere to live in the model, rather than merely being
  unreachable through the UI.
- The Permit Manager enforces the tech tree — checking a permit checks its
  prerequisites, unchecking one cascades to its dependents — so "Better
  Titanium without Ship of Steel" is equally unrepresentable.
- Migration from the old flat set: blueprint recipes carry across directly; a
  permit is taken as owned only if *every* recipe it granted was marked
  owned, since anything less was expressing a state the new model rejects.

### Four data traps found while building

1. **11 unlockType-0 crafts are referenced by no permit at all**, plus a few
   more only by `[NOT IMPL]` permits. Gating those would have made real items
   ("Long Haul Booster", "Silent Thruster") permanently uncraftable, so they
   are tagged `'default'` — available from the start. 15 recipes.
2. **`Locked` is a sentinel, not a permit.** The four faction "Experimental
   Sponsorship" permits pair it with an attribute requirement
   (Exploration ≥ 6), meaning "earned by rank, not bought from the tree".
   Treating it as a real prerequisite made all four unsatisfiable.
3. **Emitting only craft-granting permits left holes in the tree** —
   `P_Technology1` grants nothing we model but sits between two nodes that
   do, so prerequisite resolution silently failed there. Structural permits
   are now back-filled transitively.
4. **`[NOT IMPL]` permits leaked into the UI** via that back-fill, showing
   three rows literally titled "[NOT IMPL]". Flagged in the data and excluded
   from selection — a permit that doesn't exist isn't one you can have
   earned. Caught only by driving the real UI.

### unlockType 1 treated as unobtainable

16 recipes, player-confirmed: all tier-III Patches, the Barrier/Heavy
Shields, and Thermite. Three carry `PH` (placeholder) craft ids, Heavy Shield
already reads `[NOT IMPL]`, and Thermite's only input — Aluminum Powder — is
itself unimplemented with no recipe at all, so it is literally unmakeable.
Decisive check: the four tier-III patches the player *does* own (Mag-Plasma
III, Light Dodging III, Charted Skies III, Radar Range III) are all ordinary
unlockType-2 blueprints, so tier alone was never the signal. Tagged
`tier: 'noKnownSource'`, gated behind "Show unobtainable items".

**Follow-up: "no craft route" is not the same as "unobtainable", and for
three of the sixteen it isn't.** Sweeping every top-level CDB sheet — loot,
contracts, missions, shop buyouts, dialogue rewards, starting inventories —
for references to the sixteen found:

- **Solid Explosive has a second, perfectly ordinary recipe.** Craft
  `Gunpowder` (5× Sulfur + 2× a-Carbon at the Atelier) is granted by the
  `P_Explosives` "Chemical Explosives" permit at ₵800. Only the `Thermite`
  route is dead. Three contracts asking the player to *deliver* it (500,
  3000, 3000) confirm it's real. The per-recipe model already handled this
  correctly — `unlockSource` is per recipe, so the item was never hidden and
  only `Thermite` carries the flag — but "16 unobtainable recipes" was
  wrongly summarised as 16 unobtainable *items*.
- **Two of the ten patches drop as loot.** `Patch_PowerEfficiency_3` and
  `Patch_SystemIntegration_3` are both in the `SurvivalLair_Loot_Legendary`
  table (alongside Weapon Patch: Precision III, which is craftable anyway).
  Uncraftable, but obtainable. Correctly still equippable in the Ship
  Planner — `patches.json` gates on neither `hidden` nor `tier`, so only the
  Crafting Calculator recipe is flagged, which is the accurate outcome.
  Caveat: nothing in the export references that loot table by id, so it is
  presumably wired up in game code; the CDB alone can't confirm it's live.
- The other **13 — the 5 shields and 8 patches — appear only in `craft` and
  `item`**, nowhere else in the export. Player-confirmed absent in game, so
  hiding them is right.

`noKnownSource` therefore means "no crafting route", not "cannot be had".
Splitting loot-obtainable into its own state was considered and deliberately
deferred — nothing currently behaves differently on the distinction.

### Verified

Live under Electron: Permit Manager lists 41 rows with real names and
credit costs, no nameless ids and no `[NOT IMPL]`; searching "Levinium" finds "Very
Light Alloys · ₵30,000" (search covers what a permit unlocks, not just its
name). Unchecking it flips **all three** Levinium hull pieces to Unowned
together and re-checking restores all three — the reported bug is now
unrepresentable. Blueprint Manager drops from 376 recipes to 58 items,
contains no Levinium hull, and shows Wire with exactly its two blueprint
recipes (Iron Ingot, Aluminium Ingot). Full suite 391 pass, 14 new.

## Post-v2.0 refinements #29: Ship Planner part search

The Ship Planner catalog is 26 collapsed groups spanning 165 parts, and the
only way to reach one was to know which group it lived under and open it.
The Crafting Calculator has had a search box since v1; this is the same
affordance in the tool that needed it more.

- **One `search-input` above the parts tables**, styled identically to the
  Crafting Calculator's (same panel background, radius, mono font, teal
  focus outline) rather than approximated — it's the same control, so it
  reads as the same control.
- **Matches part name and group heading**, the latter being material for
  hull and category for everything else. So "Levinium" finds the three hull
  pieces via their material and "booster" finds parts across three separate
  categories (Booster, Control Module, Engine) via a mix of both. Stats are
  deliberately *not* searched: every part exposes a long stat string, so
  "10" or "heat" would match nearly the whole catalog.
- **Groups auto-expand while filtering.** A result the user still has to go
  and open isn't a search result. Clearing the box collapses them again,
  which is also how the catalog starts out. Manual toggles in between are
  left alone, since React only writes `open` when the query's truthiness
  actually flips.
- **An empty section disappears rather than showing an empty box.** Most
  searches are for one part, so keeping both headings would leave a dashed
  "no matches" panel under one of them nearly every time; a single "No parts
  match your search." appears only when *both* sections are empty.

Filtering is presentation-only — it composes with the existing `hidden` /
"Show unobtainable" / "Hide unowned" filters rather than replacing them, and
touches neither the build nor Auto-Fill's candidate pool.

**Verified** live under Electron, since the behaviour is entirely UI and the
repo has no component-test harness (all suites are pure logic): search box
present; "levinium" → Hull heading only, one group, auto-expanded, exactly
the 3 pieces; "booster" → Other Ship Parts only, 3 groups; "mining laser" →
the 5 lasers plus the Mining Laser Control Mod matched by name; a nonsense
query → 0 groups, no headings, one message; setting a qty on a *filtered*
row still adds it ("Levinium 4x3x2" appears in Added Parts); clearing
restores all 26 groups, collapsed. Full suite 391 pass.

## Post-v2.0 refinements #30: the last unapplied warning constant

`ShipStat_WarnManeuvrability: 0.6` had been deliberately left unwired across
two earlier rounds. The reason given each time was that this planner reports
Maneuverability as an unbounded raw number (≈25 in the golden build), so
comparing it to 0.6 would be a guess dressed up as a fact.

**The blocker had already been removed and nobody noticed.** Refinements #16
found the missing ×100 display scale — a real player build reading 32.8 in
game computed 0.3284 here — which means the game's own raw value *is* a
0–1-ish ratio after all, and 0.6 compares against it directly. The
`maneuverability()` doc comment even recorded the implication ("if this is
ever wired up, compare against the scaled value, 60") without the caveat
above it being revisited. The lesson is about the caveat, not the formula:
a documented "can't do this yet" needs re-checking when the thing blocking
it changes, or it silently becomes false.

- **Player screenshots settled it.** The in-game *ship detail* screen colours
  nothing; the *ship builder*'s corner stats window does. A real ship reading
  Maneuverability **34.1** renders that stat coloured there — and 34.1 < 60.
- New `isManeuverabilityWarning()` in `shipFormulas.ts`, comparing against
  `warnManeuverability * 100` to match `isIntegrityWarning`'s existing
  convention of scaling the constant rather than un-scaling the stat.
- **Warning, never critical.** The data has no second, lower maneuverability
  constant to serve as a hard floor, and the player confirms a ship below
  this stays fully operable — degraded like System Support rather than
  blocked. (The game itself appears to use a single colour for all of these;
  the amber/red split is this planner's own refinement.)
- Gated on the build being non-empty, since maneuverability is 0 with nothing
  placed — below the threshold, but not a finding about the ship.
### The ×100 has a name: `DisplayBase100`

The scale was originally derived empirically, by matching one screenshot.
Following the question further found the actual mechanism, which removes the
guesswork entirely. The `attribute` sheet's `Maneuvrability` row carries
`flags: 16384`, and the `attribute@props` schema names its own enum
positions — bit 14 is **`DisplayBase100`**. The game stores maneuverability
as a 0–1 ratio and multiplies by 100 to print it.

That closes the loop cleanly: the internal value really is 0.341, `0.6` is
in the same units as the stat it names, and the threshold is unit-consistent
rather than inferred. (The remaining single-sidedness — no screenshot of an
*un*coloured maneuverability — now only affects confidence in the exact
cutoff, not in the units.)

**Exactly two attributes in the whole CDB carry the flag**, and the second
one found a real display bug. `BatteryEfficiency` is `DisplayBase100` too,
and `shipParts.json` stores the CDB's raw `0.7` for a BESS Module with unit
`%` — so the catalog was printing **"Theoretical Efficiency: 0.7 %"** where
the game says **70 %**. Fixed at display time via a new
`statDisplayValue()` in `statLabels.ts`, deliberately *not* by editing the
stored number: `shipParts.json` matching the export value-for-value is what
the `cdbVerified` audit asserts, and changing it to 70 would have traded a
display bug for a data-provenance lie. Live-verified: BESS Module, Battery
Module and Crude Battery now read 70 %, Flywheel Battery 100 %.

Two further constants surfaced in the same sweep and were already correct
here: `ShipManeuvrabilityScale: 280` and `ShipManeuvrabilityWeightPower: 1.5`
match `maneuverability()`'s own values exactly.

Also confirmed incidentally: the builder window's `EngineForce` row pairs
`currentAttribute: ShipWeight` with `maxAttribute: EngineForce`, so it reads
weight-over-force, the same comparison as this planner's `isUnderpowered`.
(The screenshot's value was misread here as 28 368 t; the player confirms it
is 2 836.8 t against 5 000 t of force — comfortably within budget, so that
row was never the overweight case it was written up as. A decimal point at
screenshot resolution is not evidence.)

**Verified** live under Electron: 6× Steel 4x3x2 with no thrusters reads 0.00
and renders `hull-stat--warning` in amber (`rgb(255,182,39)`); adding 2
"Grasshopper" Thrusters takes it to 347.83 and back to normal white; Engine
Force and Speed alongside it stay unstyled throughout. Full suite 396 pass,
5 new — including one anchored directly on the player's real 34.1 ship.

**Known cosmetic divergence**: the game's own spelling is "Maneuvrability"
(missing the second *e*) in its constants and "Maneuverability" (US) on
screen, while the player uses "manoeuvrability" (British). This planner
matches the game's on-screen label so the two can be read side by side.

## Post-v2.0 refinements #31: three unobtainable parts, and two Auto-Fill rules

### "Long Haul Booster", LR "Speedster", "Silent Thruster" — my error in #28

A player reported these three appearing in both tools and being impossible to
disable. They share exactly one property, and #28 put it there.

#28's "data trap 1" found 11 unlockType-0 crafts (= "unlocked by a permit")
that **no permit in the game grants**, and reasoned that gating them "would
have made real items permanently uncraftable", so tagged them `'default'` —
available from the start, hence always owned and un-disableable. That was
backwards. A recipe nothing unlocks has no route to it; the orphaned grant
*is* the evidence of unobtainability, not an argument against it. The player
confirms none of the three exists in game. Several carry `PH` (placeholder)
craft ids — `GunTurretPH`, `Booster_0`, `Thruster_1`, `Thruster_2`.

Re-swept and split into the two buckets the original note had lumped
together, which want different reasons recorded:

- **Orphaned (no permit at all)** → `tier: 'noKnownSource'`. Aluminum Ingot
  #1, Silicon Ingot #0, Pressure-tight Pipe, Turquoise Bead, Small Pressure
  Chamber, Small Gun Turret, Seeker Missile, Pheromone Mix, and the three
  reported parts.
- **Granted only by a `[NOT IMPL]` permit** (P_Science6/7/9/10) →
  `tier: 'notImplemented'`. Activated Charcoal, Rad Suit Chip, Anti-matter
  Torpedo, Hypergate Beacon.

`unlockSource: 'default'` now has no members. Kept in the union — a genuinely
start-available recipe is a coherent thing for a future data pull to hold.

Aluminum Ingot and Silicon Ingot are the two that matter for blast radius:
both keep 3–4 other permit-sourced recipes, so only the dead route is
flagged and the items stay fully craftable.

**Their shared recipe is a hole in the game's own permit tree — confirmed in
game, not inferred.** Both flags are one craft: `AluminiumIngot_Emerald`,
3× Emerald → 1 Aluminum Ingot + 2 Silicon Ingot at the Smelter. The
crystal-smelting permits follow a strict `P_<Crystal>Crystal1` naming
pattern and each grants its own crystal's ingot craft — `P_QuartzCrystal1`,
`P_HematiteCrystal1`, `P_AzuriteCrystal1`, `P_MalachiteCrystal1`, and
`P_AquamarineCrystal1` → `AluminiumIngot_Aquamarine`, an exact structural
twin of the Emerald craft (same machine, same 3-in, same 1+2 out).
`P_EmeraldCrystal1` **exists, sits in the right place in the tree, and
unlocks nothing at all.** `P_EmeraldCrystal2` does correctly grant Emerald
gathering, so the crystal itself is obtainable — there is simply no way to
smelt it. The player checked directly: the Smelter will not accept Emeralds.
So this stays flagged, and the flag is a faithful model of the game rather
than a workaround. `P_Turquoise` has the same empty-unlocks shape, which is
consistent with Turquoise Bead having no usable recipe either.

Turquoise Bead and Pressure-tight Pipe are **items the player does hold** —
looted from shipwrecks — with no craft route. Only their recipes are
flagged; neither item carries `hidden`, so both stay visible and usable as
inputs everywhere. That is the intended shape for "real item, dead recipe",
and Pressure-tight Pipe already carried `minedFrom` data besides.

The six affected **ship parts**
also needed `hidden: true` in `shipParts.json` — that is the flag
`buildCandidatePool()` reads, and without it Auto-Fill would keep proposing
them however they were tiered in `items.json`. That was the player's actual
complaint.

Everything here is behind "Show unobtainable items" rather than deleted, so
any of these turning out to be real is a one-key revert.

### Power Storage must cover Power Usage

The game routes **all** draw through the batteries; generation only refills
them. So generation exceeding usage is not sufficient, and generation below
usage is survivable — what matters is whether the bank is deep enough at the
instant a draw is demanded. Player's worked example: 510 to fly plus 900 to
boost, against 2 Flywheel Batteries (1000) and 2400 generation — flies fine,
cannot boost at all, because 1410 exceeds the 1000 bank.

New `checkPowerStorageCoversUsage()` compares storage against
`ShipTotals.powerUsage`, the true total (engines + boost + shield regen +
mining + everything else), so it covers the worst case of simultaneous draw —
matching the example, where it is precisely the boost demand *on top of*
flight that has to fit. Not from a `Low*` message: the CDB's
`LowPowerStorage` only asserts storage > 0. This is on direct player
confirmation.

### "Always fit an FTL Engine"

Not a game rule — a driveless ship is perfectly buildable — but a ship
without one can never leave its system. Auto-Fill, seeing no objective value
in the drive, would strip an unlocked one, which the player hit. New
checkbox, on by default.

### Two scoring lessons, both the same lesson

Both new rules deadlocked the greedy search on first implementation, in the
same way the module-slot rule did in #26, and for the same underlying
reason: **an internal module costs a slot, so any rule satisfied by adding
one is competing with the 500 that slot violation scores.**

- **Power** was first scored as a pure proportional shortfall
  (`deficit/usage * 500`). A Battery closing a small deficit scored ~200
  against the 500 slot it cost, so it was never added — the search stopped
  at 4 engines. Fixed with a floor plus a graded tail: `600 + shortfall*400`.
  Any deficit at all costs more than one slot, so the Battery is taken and
  the next hull piece clears the slot, while a move that merely *narrows*
  the deficit stays visible through the tail.
- **FTL** was first folded into `constraintGap` as a unit of 1 — invisible
  at this scale, and an FTL Engine is itself an internal module. Scored at
  800 instead.

Neither was caught by reasoning; both were caught by a fixture. The first
surfaced as an existing test failing, and the correct response was to fix
the *fixture* (its battery was locked at 50 storage, capping the build at
~10 engines) rather than soften the rule — the rule was right, the fixture
predated it.

**Verified** live under Electron: catalog searches for "speedster", "long
haul" and "silent" return nothing; the Auto-Fill modal shows the new option
between the two existing ones; a run produces a build containing "FTL Engine
- Light" with zero validity issues and no flagged parts. Note the default
objective yields a build with no power draw, so the live run does not stress
the storage rule — that is covered by the unit tests, where a
thrust-maximizing build holds storage >= usage throughout. Full suite 403
pass, 7 new.

## Post-v2.0 refinements #32: Engine Force was never a validity rule

Came from a player question about #31's own verification run: *"how did that
result in no power draw? 1 engine is required for a ship to be valid, which
would automatically have some power draw."* Correct, and the run had produced
an engineless ship.

**The rule existed and was half-wired.** `shipFormulas.isUnderpowered()`
(weight > 0 && engineForce < weight) has been computed since the first Ship
Planner round — but only ever to *colour* the Engine Force stat red. It never
entered `validityIssues`, so Auto-Fill's repair phase could not see it and had
no reason to fit an engine at all. The game's own catalog lists *"The engine
force is insufficient. Increase the engine's Force or decrease Weight."* in
the blocking group, alongside the cockpit and power rules — not in the
`<warn>`-markup group with the three advisory ones. New
`checkEngineForce()`, stated against weight as the game states it rather than
as a part count, since that is the rule that actually has to hold.

### The weighting band, now with a principled shape

This made three graded terms competing in one score, and getting the bands
right took three deadlocks — each one caught by a fixture, none by reasoning.
The resolution is that **the band depends on what fixes a rule and what
creates it**:

| Term | Band | Why |
|---|---|---|
| Binary validity issue | 1000 | baseline |
| Module slot overflow | 500/slot | baseline |
| Power Storage deficit | 550 + 300·severity | fixed by a **Battery**, an *internal module* — must **exceed 500** or the slot it costs cancels it out |
| Engine Force deficit | 300 + 150·severity | fixed by an **Engine**, a `ShipPart` costing no slot — must stay **under 500**, because a deficit is typically *created* by adding hull, the very move that fixes a slot overflow |
| Require FTL Engine | 800 | binary; FTL Engine is an internal module, so must exceed 500 |

And **every graded term must stay under 1000**, because a move can fix a
binary rule while creating a graded deficit: adding the cockpit to an empty
build resolves `cockpit-count` but gives the ship weight it has no force for.
At a 1000 ceiling that trade nets exactly zero and the cockpit is never
added — the search stalled two moves in with no cockpit at all.

The first attempt priced power and force identically at 550+300. That
stranded hull: the fixture's Hull A weighs 50 and its Weak Engine lifted
exactly 50, so every hull piece opened a deficit costing more than the slot
it resolved, and the search stopped with no hull. Which exposed a second
thing —

### The fixture was unrealistic, and had been hiding behind a missing rule

Fixture engines were rated force 50 against a 50t hull piece: one engine per
hull piece, where the real catalog's Heavy FTL Engine is rated to 5,000t.
That was invisible while Engine Force wasn't enforced. Rescaled to 500/1000
so one engine carries ~10 hull, matching real proportions. 17 failures went
to 1.

The last one was a genuine premise change rather than a scale problem:
`objectiveMax caps a maximize goal` assumed the optimize phase started from
zero engines, which is no longer true now that repair fits one for force. Its
build now carries a locked Weak Engine so the optimize phase is measured on
its own.

**Verified** live under Electron: a default Auto-Fill run now returns Engine
Force 300t against Weight 300t (previously 0 against a ship with weight),
Usage 135 MA against 1,000 MAs storage, a `"Cart Pusher"` Thruster and an
`FTL Engine - Light` in the build, and zero validity issues. Full suite 408
pass, 5 new.

## Post-v2.0 refinements #33: the hidden ship parts, player-verified

Closes the "worth a sanity check in game" caveat that had been outstanding
since #24. Every one of the **30** ship parts currently flagged `hidden` has
now been checked against the game by the player, in two passes, and **all 30
are confirmed absent** — no item, no recipe, no blueprint, no drop.

Nine were confirmed alongside the reports that prompted #31 — Fusion
Generator, LR "Speedster", "Long Haul Booster", "Silent Thruster", Seeker
Missile, Small Pressure Chamber, Small Gun Turret, Anti-matter Torpedo,
Hypergate Beacon. The remaining 21 were listed out and checked as a set.

Worth recording is that the 21 rested on **three quite different grades of
evidence**, and the player's confirmation is what makes the weakest of them
safe to keep:

- **15 carry `[NOT IMPL]` in their own CDB description** — the game's own
  statement that the feature never shipped. Strongest class. Covers all five
  named Cockpits (AE "Skygazer", LR "Interceptor", LR "Marauder", LR
  "Raptor", M&K "Foreman"), Isotopic Generator, Power Projector, Paradoxical
  Battery, Heavy Shield, Kinetic Shield Projector, Thermal Shield, both
  Stealth Projectors, Heat Condenser and Personal Capsule.
- **4 have no crafting entry at all** — LR Nitrogenerator, Magnetokinetic
  Shield Generator, 8-Tube Missile Launcher, Nitro Capsule. Absence in our
  data, not a claim by the game. Note these could not simply be un-hidden if
  wrong: with no cost data they would silently under-report build cost, so a
  correction here means sourcing the recipe from the CDB first.
- **2 carry no recorded reason at all** — Big Mag-Plasma Tank and Medium
  Liquid Tank, swept up by the early "hide parts with no cost data" pass.
  These were the two flagged as most likely false positives when the list
  was put to the player (an ordinary Mag-Plasma Tank is real and in the
  player's own ship), and they are the ones the confirmation most usefully
  settles.

The lesson generalizing beyond this list: a `hidden` flag is only as good as
the evidence behind it, the grades are not interchangeable, and the two-key
sweep class deserves re-checking whenever the catalog is next revisited.

## Post-v2.0 refinements #34: patches, end to end

Four pieces, built in order so each is testable on its own.

### One patch per family — a bug the grouping was hiding

Player-confirmed rule: a module holds only one patch of a given family
however many slots it has. The panel *grouped* patches by family, which read
as if it enforced this, but nothing did — all three System tiers could be
ticked on a 3-slot module and this planner summed them. Selecting now
replaces the family-mate rather than refusing (picking System III over
System I is a tier change, not an error), each row labels what it displaces,
and a same-family swap stays legal at full slots because it is size-neutral.
`migrateBuild` dedupes builds saved before the rule.

An unknown patch key is **kept** rather than dropped there, which the store
fixtures caught: dropping unknowns would quietly destroy patches when
importing a build saved against a newer catalog.

### Availability: three sources, not two

- **37 `'blueprint'`** — real recipes, already governed by the Blueprint
  Manager through ordinary item ownership. Nothing new needed.
- **10 `'drop'`** — recipe rows all flagged unobtainable (the tier-III
  patches from #28, two confirmed in the legendary loot table). Obtainable,
  just not craftable, so they get their own ownership set and a section in
  the Blueprint Manager.
- **15 `'unimplemented'`** — no `items.json` entry at all. Every Weapon and
  Shield patch, for **combat the game has not shipped**; the player has never
  seen one drop. Not offered for ownership or for fitting.

The split needs no name matching: *"has no crafting entry at all"* isolates
exactly those 15, while Shield Patch: Tough I–III stay craftable because they
have recipes. A test guards that, so the exclusion can't widen to the whole
Shield family. **When combat ships, the change is to stop excluding
`'unimplemented'` in two predicates.**

Two structural notes worth keeping: the classification lives in its own
module because patchLogic needs the ownership store while the store needs the
patch list — splitting pure classification from ownership lookup breaks the
cycle. And the drop list is computed **lazily**; as a module-level const it
evaluated to `undefined` inside the store's initializer, its own module not
having finished loading.

### Preferred patch loadout

A cross-build preference in its own persisted store (registered for
backup/restore), not part of `ShipBuild` — the point is that it applies to
builds Auto-Fill has not created yet. Both invariants are re-applied on load
rather than trusted from the file, since a loadout saved before a catalog
change could violate either.

It applies in **both** places a part can arrive:

- **Manually placed** — via `defaultAllocationsFor` in `setPartQty`. The rule
  is deliberately narrow, because the failure mode is overwriting a decision
  already made: applied on first placement, extended when quantity grows, but
  only while the allocations are still exactly the default. A part edited by
  hand is never touched, so one deliberately left unpatched stays unpatched
  and a custom split stays split.
- **Auto-Filled** — via the new "Use my preferred patches" option.

Unavailable patches are filtered at *apply* time, not only at pick time: a
loadout is a standing preference and can outlive the ownership that made it
selectable.

### Making the search see patched stats

The search changes quantities every step, and with this option the patches
depend on those quantities — so they must be recomputed per candidate. Rather
than widen eight signatures with another flag, the `patches` parameter every
function already threaded **changed from a map to a resolver function**
(`(parts) => allocations`). The default resolver returns the build's own
patches, so the change is behaviour-neutral when the option is off — all 435
existing tests passed unchanged after the swap.

Proven by fixture: a patched Basic Generator makes 20 MA rather than 10, so a
Power Production floor of 40 is met with **2 generators instead of 4**.
Without the option the search sizes on unpatched numbers and the patches are
merely bolted on afterwards. A second test pins that a hand-patched part is
still left alone.

### A pre-existing limitation this surfaced

Writing that test exposed something unrelated to patches: **a user constraint
cannot currently push the search past a module-slot shortfall.** `constraintGap`
is normalized to ~1 per constraint while a slot shortfall scores 500, so
adding a module that overflows slots always looks worse than leaving the
constraint unmet — and repair is single-move, so it never finds
"add hull, then the module". The unpatched control case stalled at 1
generator against a floor of 40 for exactly this reason.

Not fixed here, and the test was given ample hull instead of being weakened,
so it tests patches rather than this. Worth its own round: the honest fix is
paired moves in the repair phase (the optimize phase already has them),
rather than inflating constraint weight until it happens to win, which would
put user constraints above the game's own validity rules.

**Verified** live: the Patch Loadout panel sets a Generator Patch: Power III
default; equipping one Large Solar Panel by hand reads 1,200 MA rather than
1,000, and three read 3,600. The Auto-Fill modal shows all four options with
"Use my preferred patches" on by default. Full suite 437 pass, 21 new.

## Post-v2.0 refinements #35: the repair phase can cross a valley

Closes the backlog item #34 opened, prompted by the player asking whether
repair really only tried one move.

**The precise answer was "not quite", and the distinction is the bug.**
Repair took *many* steps — one per outer iteration, to convergence — but each
had to strictly reduce violation. It was monotonic, not single-step, so it
could never accept a transiently worse state and therefore could not cross a
valley. Meanwhile the *optimize* phase had had a one-level lookahead since
refinements #16 (best objective move + full repair chain on top). The repair
phase simply never got the same treatment.

The reported shape: a Power Production floor needing more Generators than
there are module slots. Adding a Generator closes constraint gap worth ~0.25
but opens a slot shortfall worth 500, so it always scores worse; adding hull
first gains nothing, because there is no shortfall until the Generator
exists. The descent stalls with the constraint unmet, having placed one
Generator against a floor of four.

- **Same lookahead, scored on constraint gap.** `EvalResult` now exposes
  `constraintGap` separately from `violationScore`, because the move being
  looked for is exactly one that *worsens* the latter. Take the move that
  most reduces gap regardless of what it breaks, repair the fallout to
  convergence with the causing move protected, keep the result only if the
  whole package beats where it started.
- **Only attempted once the plain sweep has already failed**, so the common
  case pays nothing: one extra repair chain on a step that would otherwise
  have ended the descent. Measured on real data afterwards — still 200
  restarts inside the 15s budget, unchanged.

**What this does not do**, since the player asked about "hull, modules and
patch combinations": it composes hull and modules freely, but **patches are
not searched over**. With "Use my preferred patches" on they follow the
loadout deterministically, so they change as a consequence of which parts get
placed, never as a move in their own right. Choosing *which* patch to fit as
part of the optimisation is a genuinely different feature — it multiplies the
move space by the compatible-patch count per part — and is deliberately not
smuggled in here.

**Verified**: the previously-stalling fixture now returns 4 Generators with
hull grown past its starting 2 to buy the slots, satisfied and with no
validity issues. Live on real data: 200 loadouts in 15.0s, System Efficiency
100%, zero validity issues. Full suite 438 pass.

## Post-v2.0 refinements #36: an Unlimited search effort

A fifth effort preset with no deadline at all, for when the player has time
and wants the best build the search can find rather than the best it can find
in five minutes. Stopping keeps whatever is best at that moment.

**`Infinity` needed no special handling in the search itself.** Every bound
in `runAutoFillSearch` is a `Date.now() >= x` comparison, and none is ever
true against `startedAt + Infinity` — both the restart loop's exit and the
per-descent `descentDeadline`. That is a property worth naming rather than
relying on silently, so it is written on the preset.

Three things did need attention, and only the first is obvious:

- **The restart cap had to go too.** `maxRestarts` was hardcoded to 100,000
  with the comment "effectively unbounded — the time budget is the real
  limit", which was true while a budget always existed. Without one it
  becomes the *only* limit, and "unlimited" would quietly have meant "100,000
  loadouts". Now lifted to `Infinity` for this preset alone; finite presets
  keep the cap as the runaway guard it was.
- **The progress bar measured elapsed against budget**, and any fraction of
  `Infinity` is 0 — the bar would have sat dead at 0% for the whole run,
  reading as "stuck" rather than "working". An unlimited run gets an
  indeterminate sweeping bar instead.
- **Elapsed time was formatted as seconds to one decimal.** Readable at 15s,
  poor at 5 minutes, useless at an hour ("3612.4s"). Now switches to `m:ss`
  and `h:mm:ss` past a minute, which improves the Exhaustive preset too.

**Stop latency is one descent, not instant.** `shouldCancel` is checked at
the restart boundary, so pressing Stop ends the run once the descent in
flight converges. Measured on real data at ~75ms per descent (536 loadouts in
40.5s), so it is imperceptible — but it is bounded by `maxIterations`, not by
a clock, since in this mode there is no clock. Worth knowing if a future
change makes descents much longer.

**Verified** live: the modal lists all five presets; an unlimited run passed
40s and 536 loadouts (well beyond every finite preset it would otherwise have
stopped at) with the sweeping bar; Stop returned the best-so-far build with
the panel reading *"search cancelled — this is the best found before
stopping"*. Full suite 440 pass, 2 new — one pinning that an infinite budget
runs until cancelled rather than hitting a budget, one that stopping keeps a
real satisfied build rather than discarding the work.

## Post-v2.0 refinements #37: patch exclusivity is per patch, not per family

Reported bug: with Charted Skies III fitted, every other FTL patch showed
"replaces" and wiped it when selected; same on Mining Lasers between Last
Yield, Increased Output and Mining Power. A Hi-Pi Laser really can carry
Increased Output III *and* Mining Tier II.

**#34 conflated two different groupings.** `PatchDef.family` answers *which
parts accept this patch* — it is matched against `ShipPartDef.patchFamilies`
and is exactly right for that. Exclusivity is a different question, and the
answer is "the tiers of one named patch". Using `family` for both made every
patch a module accepts mutually exclusive.

**Why it survived testing.** 7 of the 11 families hold exactly one named
patch, so family and group coincide there — including System, the family the
original tests used. The bug is only visible in the 4 families that hold
several: FTLEngine (4), Laser (5), Weapon (3), Shield (3). The fixture used
for the stat-application tests even had two *different* Laser patches sharing
`family: 'Laser'`, so it encoded the conflation rather than catching it; it
now carries real distinct groups.

**The grouping is data-derived, not name-parsed.** Every one of the 62 CDB
patch items is `<base>_<tier>` (`Patch_Charted_3`), with no exceptions, so
stripping the suffix gives 22 groups against 11 families. That is baked into
`patches.json` as a new `group` field rather than being reconstructed from
display names at runtime.

`familyMateOf` and `dedupePatchFamilies` were renamed to
`conflictingPatchFor` and `dedupePatchGroups` — the old names now describe
the wrong concept, and leaving them would invite the same mistake again.

**A second bug fixed on the way.** `dropOnlyPatches()` had been made lazily
memoized in #34 to dodge an initialization-order problem with the ownership
store. The memo's own `let` then threw on its temporal dead zone once the
import order shifted. Module-level mutable state is simply the wrong tool
across an import cycle: the memo is gone, and filtering 62 items per call is
not worth protecting against.

**Verified** live: on an FTL Engine - Heavy, selecting Charted Skies III
leaves every Edge Explorer, Light Dodging and Mag-Plasma row unmarked, and
Edge Explorer II fits alongside it at 2/2 slots. On a Hi-Pi Laser, Increased
Output III marks only Increased Output I and II, and Mining Tier II fits
alongside. Full suite 445 pass, 5 new — one per reported case, plus one
pinning 22 groups against 11 families so the two can never be conflated
again silently.

## Post-v2.0 refinements #38: editing and removing Corp Requests

Manage Requests could only remove a request that the tool itself had
imported, and could not change one at all. A wrong quantity meant deleting
the entry and re-entering it from scratch — and for a request bundled in
`data.ts`, not even that.

**Bundled requests are source code, so removal and edit are recorded beside
the list rather than in it.** `removedRequests: string[]` holds tombstones and
`requestOverrides: Record<id, CorpRequestDef>` holds replacements; a new
`resolveRequests()` applies both and is the single path every consumer takes,
so the imperative `allRequests()` and the reactive `useAllRequests()` cannot
drift apart. An imported request needs neither mechanism — it is edited in
place and simply deleted, and `removeRequest` deliberately writes no tombstone
for one, since nothing hands it back on the next load.

An override is stored whole rather than as a field-level patch. A later
`data.ts` change would otherwise half-apply to an edited request, producing a
definition the user never saw; once they have edited it, the request is
entirely theirs.

**Item ids are the thing that must not move.** `delivered` is keyed by item
id, so the edit form carries each existing item's id through untouched and
mints one (`<reqId>-n1`) only for a row the user actually added — checked
against every item id in use, not just this request's, because the delivered
map is shared. Renaming a request or adjusting a quantity therefore leaves
logged progress intact; `clampDelivered` already handles a quota edited down
below what has been delivered.

`normalize()` now seeds active/location defaults from the *resolved* list. It
previously walked `REQUESTS` directly, which would have handed a removed
bundled request its defaults back on every single load.

**The form reuses the import review modal's field chrome.** It is the same set
of fields being edited from the same shapes; a second visual idiom for it
would only be a second thing to keep in sync. The one CSS difference is the
left inset, which exists in the import modal to align under a per-draft
checkbox this form has no equivalent of.

**A broken test file found on the way.** `patchAvailability.test.ts` had never
run — it failed at import with a temporal-dead-zone error, and 7 tests were
silently absent from every "all green" run since #34. `dropOnlyPatches()`
guarded with `itemExists()`, and `itemInfo` imports the ownership store, which
constructs itself by calling `dropOnlyPatches()`. Only this file's entry order
exposed it. The guard was redundant anyway: `patchSource(p) === 'drop'` is
only reachable when `ITEMS[p.itemName]` exists, which is precisely what
`itemExists` was excluding. Removing it drops the import edge entirely.

**Verified** live: every row in Manage Requests now carries Edit and Remove;
editing bundled "Magnetic Materials" to "Renamed Bundled" with the first
item's quota at 77 and a new "Brand New Widget" persisted as an override under
id `magnetic` with `m1`-`m4` intact and the new row as `magnetic-n1`, and the
row picked up an "Edited" badge. Removing it dropped the list from 22 to 21,
recorded `removed: ["magnetic"]`, and discarded the override with it. Full
suite 469 pass across 25 files — 12 new, and 7 of the increase is the
patchAvailability file running for the first time.

## Post-v2.0 refinements #39: one toolbar idiom across the three planners

The three registries — base layouts, ship builds, crafting plans — had drifted
into three different toolbars. Button order differed, the Ship Planner had no
stepper arrows, the Crafting Calculator had no Reorder/Export/Import at all,
and "Clear build"/"Clear plan"/"Clear" were three labels for one action.

All three now read: **New, Duplicate, Rename, Delete, Reorder**, then
**Clear, Export, Import**. The Base Planner already split those two runs across
its layout bar and grid toolbar; the Crafting Calculator now does the same with
a second right-aligned row, because nine controls on one wrapping row broke at
a different button at every window width. The Ship Planner keeps one row, which
fits.

**The reorder modal was duplicated, and that is how it broke.** #38's Ship
Planner reorder shipped with markup copied from the Base Planner but no styles:
the chrome lived in `basePlanner.css` under `.base-planner-view`, so an
identical DOM rendered as an unstyled stack of rows. The live check at the time
asserted row *text*, which passed either way. There is now one
`components/ReorderModal.tsx` with its CSS unscoped in `theme.css`, used by all
three — the only arrangement in which three call sites are actually identical
rather than merely written to look alike.

**Order handling is shared too.** `lib/registryOrder.ts` holds
`reconcileOrder`/`moveInOrder`/`insertAfter`. `reconcileOrder` is the load-
bearing one: it drops unknown ids, dedupes repeats, and appends anything the
saved order never mentioned — that last clause is what lets an order array be
added to an already-persisted store, since `undefined` reconciles to the
`Record`'s own key order, exactly what was rendered before. `PlansRegistry`
gained `planOrder` on those terms, and `reconcileBuildOrder` is now a one-line
delegate so ship builds and crafting plans cannot diverge.

**Per-plan Export/Import is new.** It writes `{ name, state }` and, on import,
spreads the file over a blank `PlanState` rather than trusting it wholesale —
an export from an older version can omit a field the UI reads unconditionally,
and a half-populated state crashes on render instead of degrading. Import
overwrites the active plan in place, keeping its id so its slot in the order
survives.

**Verified** live across all three views: Ship Planner reads New, Duplicate,
Rename, Delete, Reorder, Clear, Export, Import with working ▲/▼ stepping; its
reorder modal now computes `position: fixed`, the 75% scrim and a 360px
bordered panel. Crafting Calculator renders two stacked rows whose right edges
align to the same pixel (1172/1172), and a reorder there survives into the
picker and the persisted `planOrder`. Full suite 489 pass across 27 files, 20
new.

## Post-v2.0 refinements #40: the consistency pass

A sweep across all four views turned up eighteen divergences; the user picked
seven to act on now. The rest are recorded at the end of this section.

**Escape never worked, in any modal but one.** Reported as "I can't find any
popup where pressing ESC closes it" — and that was right. All thirteen modals
carried `onKeyDown={e => e.key === 'Escape' && onClose()}` on their overlay
`<div>`. React key events are DOM events: they only reach that handler if focus
is already inside it. A plain div isn't focusable, so unless the modal
autofocused something, focus stayed on the button that opened it — outside the
overlay — and the handler never ran. `PromptDialog` autofocuses its text input,
which is why it alone appeared to work and why the pattern survived being
copied twelve times.

`lib/useEscapeKey.ts` replaces it with a `document`-level listener, which
doesn't care where focus sits. The part that needed thought is nesting: modals
*do* stack here (Manage Requests opens Edit Request; anything can raise a
confirm), and Escape should peel one layer rather than collapse the stack.
Plain listeners fire in registration order — outermost first, exactly backwards
— so handlers register onto a stack and only the topmost acts. The hook holds
its callback in a ref, because callers pass inline arrows: depending on the
callback directly would re-register every render, and a parent re-rendering
while its child modal was open would put the parent back on top. The stack is
exported separately from the hook so it can be tested as pure logic; this repo
has no component-test harness by design.

**One button style, on the element.** `.btn` was defined five times — theme.css
plus three views, each a near-copy — and the Base Planner instead styled the
bare `button` element. They had drifted: Corp Requests ran `5px 9px` against
everyone else's `6px 10px`, and two of the four omitted `white-space: nowrap`.
The Base Planner's approach is the better one and is now app-wide, because it
means a plain `<button>` looks right *everywhere* rather than only in one view.
`.btn` stays as an alias so existing markup keeps working.

Two things needed fixing after that landed, both found by re-measuring rather
than by reading: the settings cog is a fixed 32x32 box and inheriting the
global padding pushed its glyph off-centre, and `.wrap h1` turned out not to
reach the Base Planner at all — it deliberately skips the `.wrap` max-width
container because its grid is full-bleed, which is *why* it had a 34px copy of
the title rule. `h1` is now unscoped, so all four titles are 42px. Subtitles
were dropped everywhere.

**Also:** credits in Corp Requests rewards read `14,758 CC` while sixteen other
places used `₵` — now `₵`, kept as a suffix to match the LP/RP/XP beside it.
The Crafting Calculator's panel header was a `space-between` run that stranded
two buttons mid-header; the label now sits top-left with the picker, and those
two moved to the action row, left-aligned against Clear/Export/Import on the
right. Stepper arrows use the app's mono face. Registries are named "Base
Layout N" / "Crafting Plan N" / "Ship Loadout N", numbered by
`nextRegistryName`, which fills the lowest free gap rather than using
`length + 1` — that collides the moment anything has been deleted.

**Verified** live: all four titles at 42px Barlow Condensed, Corp Requests
buttons at the standard 6px 10px, and Escape closing all nine reachable modals
plus peeling exactly one layer of the Manage → Edit nesting. Full suite 499
pass across 28 files, 10 new.

**Deferred, from the same sweep** (raised, not yet actioned): three collapsible
idioms (`<details>` vs a manual chevron vs a rotated marker); `.toggle-btn`
defined twice with different colours and paddings; Corp Requests' three main
actions using a bespoke 12px uppercase button style found nowhere else; Corp
Requests cards using Inter body text and heading-scale titles where every other
list is mono; `.reorder-modal` at z-50 against `.prompt-dialog-overlay`'s z-100;
`.plan-empty` (8px) vs `.empty-state` (10px) corner radius; the Base Planner's
zero-padding zoom buttons; Corp Requests using `toLocaleString()` where the
others use `fmt()` (no visible difference today — every value there is an
integer, and `fmt`'s integer branch is exactly `toLocaleString()`); and the tab
bar's alphabetical rather than workflow ordering.

## Post-v2.0 refinements #41: three follow-ups from the consistency pass

**Removing the subtitles took the spacing with them.** The gap between a page
title and its first content block came from `.subtitle`'s `margin-bottom: 22px`,
so dropping the subtitles in #40 left the three `.wrap` views with a 2px gap
against the Base Planner's 16px. Fixed with `.wrap > h1 { margin-bottom: 16px }`
— scoped to a direct child of `.wrap` on purpose, which selects exactly the
three views whose title stands alone. The Base Planner's h1 sits inside
`.bp-header`, a flex row it shares with the layout bar, and already takes its
spacing from that row's margin; the rule must not reach it or the header grows
instead of the gap.

**The Crafting Calculator's bar now mirrors the Ship Planner's exactly.** #40
had put Clear/Export/Import on the second row with the content buttons; they
belong with the other plan controls. Row one is the section label at the left
with every plan control right-aligned against it, row two is the two content
actions, also right-aligned. The label moved *inside* the bar's first row,
which is what lets it centre against those controls — as a sibling of a
two-row-tall bar there was nothing sensible to centre it on. The
Clear/Export/Import group is pushed right by its own `margin-left: auto` rather
than the row's `justify-content`, so the label keeps the left edge whether or
not it is present.

**Build cost's summary line was unstyled.** `₵46,800 value · 200 SU` sat in a
bare `<span>`, so it inherited the 16px Inter body default — proportional
digits, oversized, directly above a 12px table showing the same two numbers.
It now takes that table's mono face and size, with the words `value` and `SU`
muted so the figures read first.

**A latent test flake, surfaced not caused.** `shipOptimizer.test.ts`'s two
"Unlimited effort" tests cancel only after several complete
`TEST_MAX_ITERATIONS` descents — that is precisely what they assert, and it
genuinely takes seconds. Vitest's 5s default left them passing on an idle
machine and timing out under load; one failed once during this round and passed
3/3 in isolation immediately after. Both now carry an explicit 30s timeout. The
flake was in the harness, not the search.

**Verified** live: all four title-to-content gaps at 16px; the Crafting
Calculator's row one reading New/Duplicate/Rename/Delete/Reorder/Clear/Export/
Import with the label centred against it, row two right-aligned to the same
pixel (1289/1289); and the build-cost line computing JetBrains Mono 12px
against the table's 12px. Full suite 499 pass across 28 files.

## Post-v2.0 refinements #42: two more from the same family

**Show all plan cards / Sync from active bases now sit with "Items to craft".**
They act on the plan's *contents* — same relationship the Ship Planner's Patch
Loadout/Auto-Fill buttons already have with "Current Status" in
`ShipTotalsPanel`, one level below the build bar rather than in it. They had
been living in `PlanSelectorBar`'s own second row, which conflated two
different things the row could mean: which plan is active, versus what to do
with the one that is. `PlanSummaryPanel` now takes a `headerActions` prop and
renders it in a `.plan-panel-header` beside its own label — both in the
non-empty branch next to "Items to craft (N)" and in the empty branch next to
the "No items flagged yet" message, since Sync from active bases works
regardless of whether anything is flagged yet. `PlanSelectorBar` goes back to
a single row, `contentActions` and the now-pointless second-row CSS removed
with it.

`.crafting-calculator-view .plan-panel-header` gained the Ship Planner's own
flex/space-between shape and a `.plan-header-actions` group class, so a header
row here now looks and behaves exactly like the one in `ShipTotalsPanel` —
the whole point being that these are the same idiom, not two similar ones.

**The plan/build picker can grow further before a long name clips.** Both
selects were capped at 220px; now 330px, 50% more room, still capped so one
long name can't push the rest of the toolbar off the row.

**Verified** live: the empty-plan message and non-empty "Items to craft (1)"
label both sit on the same row as Show all plan cards / Sync from active
bases, vertically centred against them; the select's computed `max-width` is
330px in both the Crafting Calculator and the Ship Planner. Full suite 499
pass across 28 files (no test changes — this is a pure layout move).

## Post-v2.0 refinements #43: a stray 18px, from removing a wrapper

Reported as "the padding above Crafting Plan / the top menu looks slightly
more than above Ship Build" — right down to the exact amount. In #42, moving
Show all plan cards/Sync from active bases out of `PlanSelectorBar` meant the
top bar's outer `<div className="plan-panel-header">` in `CraftingCalculatorView`
became pointless (its only child was the bar itself) and got removed, so
`PlanSelectorBar` now sits directly in `.plan-panel`. That took the "Crafting
Plan" label out from under `.plan-panel-header .plan-section-label { margin: 0
}` along with it — the label fell back to `.plan-section-label`'s bare rule,
`margin: 18px 0 8px`, meant for a label sitting alone in the middle of a
panel's body, not one opening a header row. The Ship Planner's equivalent label
never left `.plan-panel-header`, so it was never affected.

Fixed by keeping the reset selector but widening what it targets:
`.plan-panel-header .plan-section-label, .plan-selector-row .plan-section-label
{ margin: 0 }`. Measured before/after rather than eyeballing it, since the
whole bug was a margin invisible in the outer div's own box: Crafting
Calculator's label sat 37px below the panel's top edge against the Ship
Planner's 28px; both are 28px now, `margin-top: 0px` computed on both.

## Post-v2.0 refinements #44: two icon buttons the global padding reached

`.bd-toggle-btn` (the ⚒ full-breakdown toggle) and `.plan-remove-btn` (✕,
remove from plan) in the Crafting Calculator's "Items to craft" table are
fixed 26x26 icon-only squares. #40's move to a global `button { padding: 6px
10px; ... }` rule reached them along with everything else, and unlike every
other fixed-size icon button in the app they had never set their own
`padding: 0` — there'd been nothing to reset it *from* before that change,
since only `.foo-view .btn`-classed buttons carried padding previously. With
box-sizing: border-box, `6px 10px` padding inside a 26px box leaves a 6x14px
content area for the glyph, off-centre rather than filling the square.

Audited every fixed-size (`width`+`height` in px) rule in the app that
targets a `<button>` for the same gap: these two were the only ones missing
`padding: 0`. Fixed with the same reset used elsewhere (`select-stepper`,
`reorder-btns`) — `padding: 0; display: flex; align-items: center;
justify-content: center;`.

**One more turned up, unrelated.** `.base-planner-view .stepper button` (the
Base Planner's overlay-counter +/− steppers, `Palette.tsx` → `OverlayCounters
.tsx`) computes an 8.6px width against its own explicit `width: 22px` — but it
already had `padding: 0`, so this one was never touched by the padding
regression. It's flex-shrink: the button sits in a `display: flex` `.stepper`
inside a 3-column grid `.counter-item`, landing in an implicitly-created 4th
column with no `flex-shrink: 0` anywhere to stop it collapsing toward its
glyph's min-content width when the sidebar is narrow. Pre-existing, not
reported, left alone — noted here for whenever it comes up.

**Verified** live: both Crafting Calculator icons now measure symmetric
offsets from every edge (10px/10px horizontal, 6px/6px vertical, on a 26x26
box) where they were 4px off one side before. Full suite 499 pass across 28
files (CSS-only change, no test updates needed).

## Post-v2.0 refinements #45: Base Planner recipe search, Combined Output cleanup, assigned-machines sync

Six follow-ups from one user pass, split across all three tools.

**Base Planner — recipe picker.** The building recipe-picker modal
(`RecipePickerModal.tsx`) now autofocuses its filter input on open (a `ref` +
mount-time `useEffect`), and the filter itself now matches output name only —
previously it also matched ingredient names, which made searching for e.g.
"Wire" as a target surface every recipe that merely *consumes* Wire too.
Placeholder text updated to `"Filter by output…"` to match.

**Base Planner — Combined Output & Base Links panel.** Four changes to
`CombinedOutputView.tsx`:
- Dropped the total power/footprint rows and the whole "Building counts"
  section from the top summary — none of it read as useful next to the
  output-rate list, and the rates are the thing the panel exists to show.
- `.sub` (the "X produces"/"Y consumes" mini-headings) had no matching CSS
  rule in scope anywhere — an undiscovered bug from before this round, not
  something #138 introduced — so it fell back to default body text. Added
  `.base-planner-view .layout-link-compare .sub`. Separately, `"feeds into"`
  between the two layout `<select>`s got its own `.layout-link-arrow` class
  and rule, matching the mono/muted look the rest of the panel uses instead
  of inheriting plain body text.
- **Smelter was silently missing from every output-rate computation.**
  `computeLayoutOutputRates` (and the input-rate function added alongside it,
  below) only recognized `BuildingDef.config.type === 'recipe'` — but Smelter
  uses `type: 'variant'` for its build-cost/icon tier, and stores its actual
  material choice in the ad-hoc `settings.material` field instead. Every
  other recipe-capable building (Assembler/Factory/Chemical
  Factory/Crystallizer/Bottling Plant) really does use `type: 'recipe'` —
  audited all 19+7 buildings in `buildings.json` to confirm Smelter was the
  only one affected. Fixed via a new shared resolver in `layoutLogic.ts`,
  `resolvedRecipeFor()`, that branches on `def.key === 'smelter'` and reads
  `settings.material` through a new `smelterRecipeForMaterial()` in
  `machineRecipes.ts` (scans `recipeOptionsForMachine('Smelter')`, matching
  either the recipe's single input name for Ore/Nuggets-tier materials, or
  the recipe's own output name for Alloys-tier multi-input recipes — exactly
  the two label forms `buildings.json`'s own `config.options[tier].materials`
  keys already use). Both `computeLayoutOutputRates` and the new
  `computeLayoutInputRates` route through the same resolver, so supply and
  demand can never disagree about which recipe an instance is actually
  running.
- The "feeds into" input side used to show `computeMaterialsTotals()` — the
  one-time material cost to *build* the receiving layout. That answers a
  different question than "what does this base actually need to keep
  running." Replaced with the new `computeLayoutInputRates()` (mirrors
  `computeLayoutOutputRates`, summing `inputRatesPerHour()` per placed
  instance instead), rendered as `/hr` rates with an explicit empty state,
  same shape as the existing output side.

**Crafting Calculator — icon button centering.** Re-investigated the
`.bd-toggle-btn`/`.plan-remove-btn` report ("still slightly off in some
cases, bottom two look ~1px low and right") from #44. Automated
`getBoundingClientRect()` measurement against the real running app —
including the genuine `.active` (teal, breakdown-enabled) state, which
required flagging an item with a real recipe rather than a raw/gathered
material (flagging a gathered item like Wire or Concrete can never turn the
toggle active — `planSummary.ts`'s `allowRecursion` forces it false when
`hasUsableRecipe()` is false, a real, previously-undiscovered quirk of that
code path, unrelated to CSS) — found centering essentially pixel-perfect
(sub-0.02px horizontal deviation) in every row and every state on this
platform. Added `line-height: 1; font-size: 12px` to the shared button rule
as a defensive hardening (previously unset, inheriting ambiguous values), but
concluded the residual report is most likely a rendering difference on the
user's own platform/browser rather than a fixable CSS bug here.

**Crafting Calculator — "assigned machines only" sync toggle.** "Sync from
active bases" previously always summed *every* placed instance of a matching
building type across active layouts, regardless of what recipe (if any) each
instance was set to run. New `summedAssignedBuildingCountsAcrossActiveLayouts()`
in `layoutLogic.ts` restricts that count to instances whose resolved recipe
(via the same `resolvedRecipeFor`) produces an item the active Crafting Plan
actually needs — its flagged targets plus every intermediate ingredient
(`planSummary.ts`'s existing `planRelevantNames` set, which already tracked
this for other purposes). Bulk `overlayCounts` entries have no per-instance
settings to resolve a recipe from, so they never count in this mode.
`syncMachineCountsFromActiveBases()` takes a new `{ assignedMachinesOnly }`
option; the Crafting Calculator toolbar gained a persistent-look pill toggle
(`.assigned-machines-toggle`, same on/off convention as Base Planner's
"Active base" toggle) next to the existing "Sync from active bases" button —
one button still does the sync, the toggle just changes what it counts.

**Ship Planner — button placement.** "📦 Crafting Plan" moved out of the
Build Cost section (`.hull-cost-row`) and into the top `plan-header-actions`
group, immediately left of "🧩 Patch Loadout" (which sits left of "🎯
Auto-Fill") — all three of a build's cross-cutting actions now live in one
place at the top of the panel instead of one being buried below the
collapsible tables.

**Verified**: `npm run typecheck` clean; full suite 520/520 (one unrelated
flaky OCR image-processing test timeout reproduced as a pass in isolation —
CPU contention under the full parallel run, not a real failure). Live
`xvfb-run` + transient Playwright Electron check across all three views:
recipe-picker filter autofocused with the new placeholder confirmed visually;
Combined Output panel confirmed free of power/footprint/counts with correct
"feeds into" styling; assigned-machines-only toggle confirmed to flip its
`.active` class on click; Crafting Plan button confirmed sitting immediately
left of Patch Loadout in the running app.

## Post-v2.0 refinements #46: centering the Added Parts action buttons

Ship Planner's Added Parts table (`AddedPartsList.tsx`) has five per-row
action cells — Combat mode, Active, Lock, Patches, Remove — each a fixed-width
grid column (`.added-parts-table .plan-row`'s `grid-template-columns`). None
of those five cells had ever set their own horizontal alignment, so each
`<button>` (or empty cell, for the two conditionally-rendered toggles) sat at
its column's left edge by default — exactly the "left-aligned in their
columns" the user suspected. Since "Combat mode"/"Patches"/"Hide patches" are
much wider labels than "Lock"/"Active"/"Remove", left-alignment read as
uneven spacing between adjacent buttons even though each column's own width
was consistent.

Added `display: flex; justify-content: center` to `.plan-cell.mode/.active/
.lock/.patches/.action`, scoped to `.added-parts-table`. Verified live:
measured each button's left/right gap within its own cell via
`getBoundingClientRect()` — all five columns now show identical left/right
gaps (13/13, 9/9, 11/11, 16/16, 14/14 px respectively), confirming true
centering rather than an accidental match. CSS-only change; typecheck clean,
520/520 tests unaffected.

## Post-v2.0 refinements #47: a heat-sim fix landed, then reverted — wrong root cause, real bug still open

The user reported an impossible reading on a real exported build (`The
Floater`, environment Very Hot): `temperatureChangePerSecond: -4.14`
(genuinely cooling) alongside `timeToOverheatSeconds: 0` — and separately,
that adding more radiators kept lowering the displayed rate but never moved
Time to Overheat off `0.0s`.

**First hypothesis (wrong, shipped and reverted).** `SHIP_ENVIRONMENTS`'
`internalMidpoint`/`internalRange` looked like they'd been assigned directly
from the CDB's own planet-type Celsius bands (`PlanetHot2` "Very Hot"
55-75°C) with no `internalTemperature()` conversion — plausible, since the
Overheat threshold *does* go through that exact conversion, and an old
roadmap passage described the planet bands with a literal "°C" suffix. Ran
with it, converted the bands, rewrote 5 tests to match, verified clean
end-to-end (typecheck, 520/520 tests, live Playwright check against the
user's real build showing "Never" instead of "0.0s"), shipped it.

**The user then corrected this with direct evidence**: they've personally
observed in-game Very Hot temperatures over 224°C, some over 300°C —
which is *exactly* what the old, unconverted code already predicted
(`displayTemperature(65)` ≈ 300.2°C, `displayTemperature(55)` ≈ 224.1°C).
The environment bands were never display-Celsius needing conversion; they
were already the correct internal values all along, and the "224 to 388°C"
label the fix "corrected" away was the accurate one. Reverted the whole
change (`git revert 933c03e`) rather than patching around it — back to
520/520 passing on the pre-fix code. Lesson for next time: the numerical
coincidence that seemed to confirm the fix (Temperate's converted
equilibrium landing suspiciously close to the Cold threshold) was true but
not evidence of a units bug — it was a red herring chased instead of
locating a real player-observable ground truth (an actual in-game
temperature reading) before shipping.

**Where this leaves the real bug.** With the environment table confirmed
correct, Very Hot's real internal equilibrium (65) genuinely does sit above
the Overheat threshold (~49.9 internal, ~190°C display) — a ship idling
there for long enough really would settle around 300°C, past Overheat, matching
what the user has seen in-game. That part of the model looks right. The
open question is *why the simulation reports this instantly* rather than as
a real climb: `simulateShipHeat()` starts its forward simulation with
`currentHeat` set to the environment's raw equilibrium heat
(`env.internalMidpoint * heatCapacity`) — i.e. it evaluates whether the
ship is *already* over the threshold at that exact starting value, before
`heatStep()`'s control term (radiators, engine dissipation) ever runs once.
That would explain both symptoms: the instant "0.0s" reading, and radiators
having no effect on it (they only apply *inside* the loop that never
starts). Whether the right fix is to instead start the simulation from a
different baseline (e.g. a "just arrived" neutral state, letting the
natural/byproduct/control terms play out together from t=0) is a real
hypothesis, not yet implemented or verified — flagged back to the user
before touching it again, given this round's mistake.

## Post-v2.0 refinements #48: the real fix — simulation starts neutral, not at the environment's own equilibrium

Follow-up to #47's flagged hypothesis. The user confirmed directly: yes, a
real ship's temperature starts low on arrival and climbs gradually toward a
hot environment's resting point, rather than starting there already — which
is what the hypothesis needed before touching `simulateShipHeat()` again.

**The fix.** `currentHeat` no longer starts at
`env.internalMidpoint * heatCapacity` (the environment's own resting
equilibrium) — it starts at `0` (the same neutral baseline
`displayTemperature`/`internalTemperature` are already built around, ~17.3°C
display), for every environment including Space (which already always
started here, since it has no equilibrium of its own). `heatStep()`'s
`equilibriumHeat` target is untouched — it's still what the natural term
pulls toward — only the *starting point fed into the loop* changed. This is
a one-line change in `simulateShipHeat()`, `env` is no longer read there at
all (only inside `heatStep()`, unchanged).

**Why this was the actual bug, not the environment table (#47's wrong
guess).** With the environment table confirmed correct (Very Hot's real
resting point is ~300°C display, well past the ~190°C Overheat line — a
ship idling there long enough genuinely does overheat, matching what the
user has directly observed in-game), the old code evaluated whether the
ship was *already* over the threshold at that raw resting value, before
`heatStep()`'s control term (radiators, engine dissipation) ever ran once —
so the instant "0.0s" reading and radiators having zero effect on it were
both structural consequences of never entering the loop, not of the
threshold or environment data being wrong.

**Tests**: `shipFormulas.test.ts`'s `simulateShipHeat` block needed a real
rewrite, not just re-passing — 4 of its cases had encoded the old, instant-
at-equilibrium behavior as their expectation, plus 2 in
`shipOptimizer.test.ts`. Bumped the shared test fixture's `heatInterface`
from a token `10` to `1000` (real ships run in the thousands — see the
user's own ship's `59404.846`) so the natural-pull convergence is fast
enough to actually cross a threshold within the simulated 150s/600-iteration
horizon, now that there's real distance to climb instead of starting there.
Each rewritten case re-derives its new expected numbers by running the
corrected code directly (not hand-computed) — see each test's own comment
for what it now demonstrates: Very Hot's bare-hull climb to Overheat is now
a real ~34.8s (test fixture units) instead of an instant `0`; Frozen's climb
to Cold is a real ~11.6s and — a genuinely interesting confirmed finding —
completely unaffected by however strong a radiator is installed, since the
control term's warming branch is capped by `heatGeneration`, not
`heatDissipation`: a radiator has nothing to fight a pure cold pull with no
heat source generating anything to dissipate.

**Verified**: `npm run typecheck` and `npm run test` pass (520/520).
Live-verified under `xvfb-run` + a fresh-profile Playwright Electron driver
against the user's real exported build (`The Floater`, Very Hot): with its
4 installed Medium Radiators, Time to Overheat now reads **Never**
(Temperature Change/sec **+0.83°C** — still climbing from the neutral start,
just not fast enough to cross within the simulated window) instead of the
old **0.0s**. With the same build's radiators removed, Time to Overheat now
reads a real **46.2s** instead of either the old **0.0s** or a
never-changing constant — confirming radiators now genuinely determine the
outcome, which was the user's second original complaint.

## Post-v2.0 refinements #49: System Efficiency was scaling the wrong heat term

Follow-up to #48. Two new reports on the same real build (`The Floater`,
Very Hot, 4 Medium Radiators): reducing to 3 radiators gave a Time to
Overheat around 90s that felt roughly right against the user's own in-game
experience (not precisely timed); going back up to 4 made it jump straight
to **Never**, which didn't. Separately, the user had a second local session
dig further into the game's extracted data specifically for System
Efficiency's mechanics, since it's "intrinsically linked" to heat — landing
on `game-data-extracted/thermal_system/system_efficiency_formula.md`, a
reverse-engineering of `st.ShipSystems.updateHeat` directly from the game's
compiled bytecode (`hlboot.dat`), not just descriptive CDB text.

**The 3→90s/4→Never jump investigated first, independently.** Reproduced
with a live sweep of 0-8 radiators against the real build: confirmed this
wasn't a simulation-horizon artifact (temporarily widened
`HEAT.simMaxIterations` 33x and traced the full heat trajectory by hand —
the 4-radiator case was a genuine converging fixed point around 3.6% under
the Overheat threshold, not a cutoff). A real, if counterintuitive,
property of this style of negative-feedback model: near the exact point
where cooling capacity first exceeds heat generation's long-run pull, time-
to-threshold can climb steeply over a small parameter change, since the
system is approaching a genuine stability boundary. Left as a working
hypothesis pending the formula fix below, since changing which term
efficiency scales was likely to change this outcome anyway (it did — see
Verified).

**The bytecode trace's actual finding**: `stats.heatGeneration`/
`stats.heatDissipation` (heaters, radiators, active tools like mining
lasers) are used **as-is** in `updateHeat` — never re-scaled by System
Efficiency. This planner's heat sim, ported from an external reference tool
back in #18, had applied the efficiency divide/multiply (plus the CDB's
`ByproductHeatDiffHotPlanetScale`/`ByproductHeatProdColdPlanetScale`
constants) directly to `heatGeneration` — a natural misreading, since those
constants are literally named "Byproduct," reading as "byproduct heat from
active generation." Fixed: `heatGeneration`'s contribution
(`heatStep()`'s `byproduct` term) is now flat `heatGeneration * dt`,
identical in every environment bucket, with no efficiency or scale-constant
involvement at all.

**What this round deliberately did NOT touch.** The trace also states
efficiency's real heat effect is on the *environmental* exchange (driven by
`tempDiff`, the ship<->environment differential) — conceptually the same
quantity this file already models as `natural` (using
`NaturalHeatPlanetAdjustScale`/`NaturalHeatSpaceAdjustScale`, independently
verified against the reference tool's own worked examples back in #18).
Moving the `ByproductHeat*Scale` constants and the efficiency divide/
multiply onto `natural` was tried and reverted mid-round: it broke a
`shipFormulas.test.ts` case in a way that only made sense under a specific
reading of the cold-planet branch (`ByproductHeatProdColdPlanetScale *
tempDiff * efficiency` — multiplied, not divided), and the trace doc's own
prose separately describes that branch as "heat generated as a *beneficial
byproduct*" rather than a plain sign-flip of the hot-bucket formula —
suggesting it may not be the same mechanic as `natural` at all, just
sharing a name. Rather than risk a **third** wrong guess in this same file
(after #47's reverted units fix and #48's starting-point fix, both
correct, but this file has cost enough trust already this round), `natural`
was left exactly as it was — unscaled by efficiency, same as before. System
Efficiency currently has **no effect on heat simulation at all**, correctly
so for `heatGeneration` (confirmed) but by omission, not confirmation, for
the environmental-exchange side (still open) — flagged back to the user:
either the literal bytecode pseudocode for `tempDiff`'s exact formula, or a
live-gameplay comparison, is needed before touching `natural` again.

**Verified**: `npm run typecheck` and `npm run test` pass (519/519 — one
test count down from 520, two now-invalid efficiency-direction tests merged
into one "no effect" regression test per the confirmed fix, not a coverage
loss). Live-verified under `xvfb-run` + a fresh-profile Playwright Electron
driver: swept the real build's Medium Radiator count 0 through 5, live
against the running app --

| Radiators | Time to Overheat |
|---|---|
| 0 | 40.8s |
| 1 | 47.3s |
| 2 | 56.8s |
| 3 | 73.1s |
| 4 | 119.8s |
| 5 | Never |

-- smooth and monotonic all the way up, no premature jump; confirmed the
5-radiator "Never" is itself genuine convergence (re-verified against a
33x-widened simulation horizon, unchanged), not a repeat of the earlier
cutoff question. 3 radiators now reads 73.1s, in the same ballpark as the
~90s the user's own (admittedly untimed) in-game sense suggested, though
not an exact match this round intentionally chased — the environmental-
exchange side of System Efficiency remaining unimplemented is a plausible
source of whatever gap remains, is one candidate for closing when that part
is unblocked.

## Post-v2.0 refinements #50: the full, bytecode-verified heat model — Term B implemented

Closes out #49's flagged-open environmental-exchange question, and with it
the whole heat-model investigation arc (#47-#50). The user's second local
session delivered `system_efficiency_formula_envHeatEffect.md` — a complete,
opcode-by-opcode disassembly of `st.ShipSystems.updateHeat` (hlboot.dat,
findex 10670), with every previously-open question resolved via exhaustive
whole-program scans (all 42,195 functions) rather than spot checks.

**Headline correction from the trace, resolving #49's hesitation exactly as
hoped**: the earlier summary's `tempDiff` variable *does not exist*. What it
mislabeled as a temperature differential is the sum of
`heatContributorGroups[].curValue` — per-tick *currently-active tool heat*.
The real per-tick model is:

- **Term A** (passive environmental exchange — our `natural` term): the
  exponential approach to equilibrium, confirmed to **never** touch System
  Efficiency. Our existing implementation was already right, including
  `dt × 60` (`wantedFPS` = 60.0, exactly one write in the whole program) and
  omitting `HeatToTemperatureRatio` (structurally present, currently 1.0).
  Not touching it in #49 was the correct call.
- **Term B** (new in this round): `Σ(active modules' ActiveHeatGeneration) +
  EngineHeatGeneration × |thrust| + (boosting ? BoosterHeatGeneration : 0)`,
  scaled `× ByproductHeatProdColdPlanetScale × efficiency` on cold planets,
  `× ByproductHeatDiffHotPlanetScale ÷ efficiency` on other planets, and
  `÷ efficiency` with **no** scale constant in space/asteroid fields. This
  is the *only* place System Efficiency touches heat.
- **`stats.heatGeneration` is the `HeatGeneration` attribute ALONE** (the
  auto-heater stat, temperature-gated, never efficiency-scaled) — confirmed
  from `calcStats`. Our planner had been summing all heat-generation
  attributes into one number, conflating two mechanisms with different
  gating and scaling.

**Implemented**: `ShipHeatParams` gains `activeToolHeat` (fed from
`raw.activeHeatGeneration`, which the per-part Active toggle already gates —
matching the game's own skill-running gate); `heatGeneration` narrowed to
the auto-heater attribute alone, now feeding only the control term's warming
branch. `heatStep()` computes Term B with the confirmed per-bucket
constants/efficiency treatment. Engine/booster contributor components:
no part in the current export models `EngineHeatGeneration`, and not-boosting
is this planner's standing steady-state assumption, so both are structurally
absent rather than wrong. Knowingly unmodeled edge cases, both from the same
trace: the `NoNaturalHeatDissipationOnNotColdEnvironement` item flag, and
`toolEfficiency` (power-starvation × extreme-cold penalty on dissipation — a
fully separate mechanic from System Efficiency, also confirmed;
`PowerRatioToEfficiencyCurve` likewise confirmed base-building-only, its
single reader being `SpaceBaseNetworks.updateNetwork`).

**Validation against the user's real build** (`The Floater`, Very Hot,
live-swept 0-5 Medium Radiators against the running app):

| Radiators | Time to Overheat |
|---|---|
| 0 | 46.2s |
| 1 | 54.7s |
| 2 | 68.3s |
| 3 | **98.2s** |
| 4 | Never |
| 5 | Never |

The user's own in-game experience at 3 radiators was "approx. 90 seconds"
(untimed) — the corrected model's 98.2s is the closest any round has come,
where #49's partial model gave 73.1s. The 4-radiator "Never" was re-verified
as genuine convergence (unchanged at a 33x-widened simulation horizon), not
a cutoff: with 4 radiators this build's cooling genuinely outruns its
efficiency-amplified laser heat, and the sharp 3→4 transition is that real
stability boundary — now grounded in the game's own disassembled formula
rather than a ported guess.

**Also banked from the trace for future rounds** (not yet applied): the full
star-proximity temperature formula (`StarTemperature = 300`,
`StarHeatMin/MaxDistance` blend), `FreezeTemperature = -50` (the previously
"no confirmed threshold" Freeze state — a Time to Freeze stat is now
possible), and the refined 4-condition space-branch gate (asteroid fields
count as space; a warm star keeps deep space on the planet-style formula).

**Verified**: `npm run typecheck` clean; 522/522 tests (up from 519 — the
efficiency-direction tests return, now asserting the *confirmed* per-bucket
behavior on `activeToolHeat`, plus a new "efficiency never affects
auto-heater/radiator terms" regression and a new "an auto-heater can never
drive overheating" regression; `shipOptimizer.test.ts`'s heater fixture
corrected to `activeHeatGeneration`, the accurate stat for a running tool).
Live radiator sweep above run against the real built app under `xvfb-run` +
a fresh-profile Playwright Electron driver.

## Post-v2.0 refinements #51: the heat model, validated against real gameplay — and an exact temperature input

The user ran timed in-game measurements to settle the remaining overheating
discrepancy, and the data **validates the heat model** rather than faulting
it. Five readings across two Very Hot planets (4 Medium Radiators, ship
stationary, no mining lasers running):

| Planet | Alt | External °C | Ship °C |
|---|---|---|---|
| Mimion 1 | 7500 | 212 | 102 |
| Mimion 1 | 2500 | 306 | 167 |
| Mimion 1 | 100 | 328 | 183 |
| Sysex 3 | 7500 | 250 | 127 |
| Sysex 3 | 2500 | 351 | 200 |

**Three independent confirmations**, all from this one dataset:

1. **Steady-state offset.** A stationary ship settles a *constant* offset
   below external temperature, independent of how hot the planet is — the
   signature of this model's exponential-approach term balanced against
   radiator dissipation. Converting each pair into internal units, the
   observed offsets are 19.43/19.49/19.48/19.57/19.47 — a spread of 0.14
   across a 139°C range of planet temperatures. The model predicts 19.82,
   i.e. **1.7% high**. Encoded as a regression test.
2. **Transient.** From a 17°C start at Mimion 1 @7500 the model reaches
   99.9% of its settling point at 3m56s; the user timed "approx 4m05s".
3. **Starting temperature.** The user noted entering atmosphere at 17°C.
   `displayTemperature(0)` = 17.3°C — confirming refinements #48's
   neutral-baseline start was exactly right.

**What was actually wrong: the environment input, not the physics.** The
planner pinned each band to a single midpoint (Very Hot = 300°C). Real
planets differ substantially *within* a band — Mimion 1 and Sysex 3 read
212°C vs 250°C at the *same* altitude — and altitude moves the figure
further (212 -> 328 on Mimion 1). Altitude itself turns out not to be a
modellable variable: per the user, it only selects a temperature, and the
mapping is per-planet. The temperature is the thing worth modelling.

**Implemented (the user's own preferred option of three).** The environment
`<select>` is replaced by preset buttons plus an exact temperature field, laid
out as the user specified — presets immediately left of the number input:

- `ShipBuild.environmentTempC` (display °C), optional. Absent falls back to
  the band midpoint, so **saved builds do not shift**; a regression test pins
  that the fallback reads `internalMidpoint` directly rather than
  round-tripping a rounded display value.
- Preset buttons set the bucket *and* jump the temperature to that band's
  **worst case** (Very Hot -> 388°C, Frozen -> its coldest edge), since the
  midpoint demonstrably flatters a build. Space has no external temperature,
  so its input is disabled rather than hidden.
- `environment` still selects the *bucket* — which decides how System
  Efficiency scales active-tool heat, and whether the Space
  equilibrium-toward-zero formula applies. Only the temperature is new.
- Threaded through `computeShipTotals` and the whole Auto-Fill search, so a
  heat-goal search optimises against the same scenario the panel displays.
  `ShipTotals.heatEnvironmentTempC` exposes the resolved figure.

**One real model bug found, deliberately not fixed this round.**
`HEAT.assumedThrust = 1` hardcodes "engines at full thrust", so the planner
always credits `engineHeatDissipation` (300 MW here). The user observed that
engine dissipation only applies while actually moving, and the data proves
it: the implied dissipation across all five readings is ~2360 MW, matching
the radiators alone (2400), not radiators + engines (2700). Sysex 3 @2500 is
a clean counter-example — the user *was* overheating there (ship 200°C, above
the 190°C threshold), and:

- crediting engine dissipation (current behaviour) settles at 181.8°C -> "Never" (**wrong**)
- radiators only (engines off, as measured) settles at 197.7°C -> overheats at ~129s (**matches**)

Left alone because the fix needs a product decision — whether to model
stationary vs in-motion as a user toggle, or simply stop assuming full
thrust — and this file has already cost two wrong guesses this week (#47's
reverted units change, #49's partially-wrong efficiency move). Flagged to the
user with the evidence rather than guessed at.

**Verified**: `npm run typecheck` clean; 527/527 tests (up from 522 — 5 new,
covering preset worst-case selection, override resolution, hotter-override
ordering, Space ignoring the override, the exact-midpoint fallback
invariant, and the five real readings as a golden dataset). Live-verified
under `xvfb-run` + a fresh-profile Playwright Electron driver: preset buttons
set 388/132/-64°C and disable the input for Space; typing each measured
planet temperature reproduces the right qualitative outcome, and with the
mining lasers toggled off (matching the measurement conditions) all five
readings correctly report no overheat within the simulated window.

## Backlog (queued, not yet started)

Nothing queued.

## Task Breakdown & Sequencing

Two decisions confirmed since the initial roadmap, both affecting task order:
- **2a/4 interaction**: Base Planner's machine recipe picker does **not** gate by
  ownership. It shows all recipes, visually flags unowned ones, and offers a
  hide/show-unowned toggle — the same display convention Item 4 uses in Crafting
  Calculator's `ItemCard`. This should be built as one shared UI/logic piece
  reused by both, not two separate implementations.
- **Ordering**: foundational architecture (shared data boundary + name mapping)
  is built before the `items.json` fixes, because building that mapping is what
  surfaces exactly which data needs fixing — the fixes fall out of that work
  rather than preceding it.

### Foundational tasks (do first — each one unblocks 2+ items below)

1. **Branch/CI scaffolding** ✅ *Done* — created the `v2.0-dev` integration branch (off `main`) and `.github/workflows/ci.yml`, running `npm run typecheck && npm run test` on pushes/PRs into `main` and `v2.0-dev`. Both commands verified passing locally before landing. Zero code risk, pure process; existed before any other work lands so item branches have somewhere to merge into. *Note: `v2.0-dev` was branched before this docs PR merged to `main`, so it doesn't yet have the CI workflow or this roadmap doc on it — merge `main` into `v2.0-dev` once this PR lands, before opening the first feature branch against it.*

2. **Shared cross-feature data-access module** ✅ *Done* — `src/renderer/src/data/machineRecipes.ts` is a new, deliberately thin layer re-exporting read-only accessors over `craftingCalculator`'s `ITEMS` (via its public `data/index.ts` and the pure, store-free `dataAccess.ts`, never `store.ts`/`craftLogic.ts`). Exports `recipesForMachine()` and `bestOutputPerHour()` (ranked by profit/hour via the existing `recipeGain()` — the same metric Crafting Calculator's own `bestRecipeIndex()` uses, not a new one-off heuristic), reusing `craftingCalculator/format.ts`'s existing `parseDuration()` rather than re-parsing `machineTime` strings. Establishes the convention: one-directional imports, `basePlanner`/`shipPlanner` → `src/renderer/src/data/` → `craftingCalculator/data`|`dataAccess`. *Unblocked: Item 1 (ship part costs), Item 2a (machine recipes), Item 3 (building/machine name resolution).*

3. **Building ↔ Machine name mapping** ✅ *Done* — `BUILDING_TO_MACHINE` (in the same module) is the explicit alias table between `basePlanner/data/buildings.json` building names and `craftingCalculator/data/items.json`'s `Recipe.machine` values, now full 1:1 coverage across all 7 crafting machines. Building it surfaced (and fixed) the `"Factory Factory"` typo in `items.json` (9 occurrences → `"Factory"`). **Correction from the original draft**: `"Seed Extractor"` is *not* a missing building — it's a manual sub-process housed inside every placed `Xenic Farm` (which already exists in `buildings.json`). A Seed Extractor must be manually operated by the player, unlike the other machines, even though its recipes carry a `machineTime` in the data (that field describes craft speed, not automation). The table maps `Xenic Farm → Seed Extractor`; a separate `MANUAL_OPERATION_MACHINES` set flags it so downstream consumers don't mistake it for automated throughput — Item 3's active-base sync must exclude it from `machineCounts` (which represents parallel automated capacity), and Item 2a's output/hr UI must label it as manual rather than a guaranteed passive rate. *Unblocked: Item 2a, Item 3 — same table, built once.*

4. **Recipe stable-key scheme** ✅ *Done* — `recipeKey(itemName, recipeIndex)` and `recipeFromKey(key)` added to `craftingCalculator/dataAccess.ts` (alongside the existing `recipeGain`/`bestRecipeIndex`, since this is a Crafting Calculator–domain concept, not cross-feature shared data). Key format is `` `${itemName}#${recipeIndex}` `` (e.g. `"Steel Ingot#0"`); `recipeFromKey` resolves back to `{ itemName, recipe }` or `null` for a malformed/stale key, using `lastIndexOf('#')` so an item name that happens to contain `#` doesn't break parsing. Documented caveat: recipe order within an item's `recipes` array in `items.json` must stay stable, or existing persisted keys silently point at a different recipe. *Unblocked: Item 4's ownership store, Item 2a's unowned-recipe flagging.*

5. **Blueprint ownership data layer (store only, not full UI yet)** ✅ *Done* — `craftingCalculator/blueprintStore.ts` (`useBlueprintOwnershipStore`), persisted via `STORE_FILES.blueprintOwnership` (`blueprint-ownership.json`), using the `recipeKey` scheme from #4. State is `ownedRecipeKeys: Set<string>` (serialized as an array via `partialize`/`merge`, matching the JSON-storage adapter every other store uses). Default-all-owned migration lives in `merge`: no persisted file yet → every current recipe (`allRecipeKeys()`, exported and tested) starts owned, so upgrading users don't suddenly lose visibility into recipes they already rely on; a persisted-but-empty array (user explicitly ran `markAllUnowned`) is respected as-is, not treated as "missing". Actions: `isOwned`, `setOwned`, `toggleOwned`, `markAllOwned`, `markAllUnowned` — no UI wired up yet. *Unblocked: Item 4 (builds on top of this) and Item 2a (reads from it).*

6. **Shared "recipe ownership" display primitive** ✅ *Done* — three new pieces under `src/renderer/src/components/` (the app's existing cross-feature UI location, alongside `DialogHost.tsx`/`PromptDialog.tsx`): `useOwnedRecipes()` (hook reading `blueprintStore` from #5, returns `{ isOwned, isVisible, hideUnowned, toggleHideUnowned }`), `OwnershipBadge.tsx` (presentational — takes `owned: boolean`, renders nothing if owned, an "Unowned" flag otherwise), and `HideUnownedToggle.tsx` (self-contained checkbox reading/writing the shared toggle). The hide-unowned preference is a small non-persisted, session-only Zustand store (`useHideUnownedStore`, same pattern as `store/appShell.ts`) shared across both tools deliberately, so toggling it in one stays consistent in the other. The core `owned || !hideUnowned` visibility rule is a pure, tested `isRecipeVisible()` function the hook wraps. Not wired into any UI yet — that's Item 4 (`ItemCard`/`RecipeBlock`) and Item 2a (Base Planner's recipe picker), both of which import this instead of rolling their own flagging UI, directly answering the "flag, don't gate" requirement in a way that stays consistent across both tools.

### Per-item tasks (after the foundational layer above)

**Item 1 — Ship Planner**
- Obtain/export the original SpaceCraft Google Sheet data (blocking on user; needed before part stats can be entered) — cross-reference part names against `craftingCalculator` item names while doing this, since costs will reference them via #2.
- Scaffold `features/shipPlanner/` (types, store, data loader, components) per the standard feature-module convention.
- Implement `shipLogic.ts` (unfilled-slot detection + auto-generation to reach "operable").
- Register the tab (`App.tsx`, `appShell.ts` `TabId`, `STORE_FILES.shipPlanner`).

**Item 2a — Machine recipe designation + output/hr (generalized)**
- *Depends on foundational #2, #3, #4, #5, #6.*
- Add `RecipeConfig` to `BuildingDef.config`; mark it on every building with matching recipes (Assembler, Factory, Chemical Factory, Crystallizer, Bottling Plant, etc.) in `buildings.json`.
- Build the recipe-picker UI (extends the existing Smelter variant-picker panel) using the shared ownership badge/toggle from #6.
- Compute and display output/hr via the shared module's `bestOutputPerHour()`.

**Item 2b — Combined output view + "feeds into" links**
- Can start in parallel with 2a's build (data model is independent), but the view is most useful once 2a's real output numbers exist — sequence its UI polish after 2a lands.
- `LayoutLink` type + CRUD in `basePlanner/store.ts`.
- `computeCombinedSummary()` in `layoutLogic.ts`.
- `CombinedOutputView` component.

**Item 3 — Active-base tagging + Crafting Calculator machine sync**
- *Depends on foundational #2, #3.*
- Add `active?: boolean` to `Layout` + toggle UI.
- `summedBuildingCountsAcrossActiveLayouts()` using the alias table from #3.
- "Sync from active bases" action + button in Crafting Calculator.

**Item 4 — Blueprint ownership (full gating + management UI)**
- *Depends on foundational #4, #5, #6 (store already exists — this item finishes the feature.)*
- Ownership-aware `bestRecipeIndex()`/`buildCraftsRequired()` (auto-selection/auto-plans skip unowned, with a visually-flagged fallback if nothing owned).
- `BlueprintManager.tsx` management panel + bulk "mark all owned."
- Wire the shared badge/toggle from #6 into `ItemCard`/`RecipeBlock`.

**Item 5 — Corp Requests OCR improvements**
- Fully independent of the above — can run in parallel with any phase.
- Confidence scores: extend `recognizeText()` return shape, thread through IPC/preload, surface in `ImportRequestsModal.tsx`.
- Region-based cropping (higher risk/effort — calibrate against real screenshots, fallback to whole-image OCR on implausible crops).
- Bounded worker pool for batch imports.

**Item 6 — Overlay tool (stretch goal)**
- *Depends on Item 5's worker-pool work being stable — sequence after it.*
- Second `BrowserWindow` (transparent/click-through) + `desktopCapturer` capture.
- `features/overlay/` module (types, store, `inventoryParsing.ts`).
- Capture-on-demand first; continuous polling as an explicit opt-in toggle.

### Summary ordering

**Do first (unlocks everything else):** 1 → 2 → 3 → 4 → 5 → 6 (foundational tasks, roughly in listed order — 3 and 4 can overlap since they touch different files).
**Then, in parallel:** Item 1 (Ship Planner) and Item 5 (OCR improvements) — no dependency on the foundational layer's cross-tool pieces beyond what already exists.
**Then, in parallel:** Item 2a and Item 3 (both consume the foundational alias table/shared module directly).
**Then:** Item 2b (benefits from 2a) and Item 4's remaining gating/UI work (benefits from 2a's UI conventions being settled).
**Last:** Item 6, once Item 5 is stable.

## Git branching strategy

No CI/CD exists yet, so this is a clean slate. Recommended: one long-lived `v2.0-dev` integration branch, with short-lived feature branches per roadmap item (`v2.0/ship-planner`, `v2.0/blueprint-ownership`, `v2.0/machine-recipes`, `v2.0/base-tagging`, `v2.0/combined-output`, `v2.0/corp-ocr`, `v2.0/overlay`) merged into `v2.0-dev` once each passes `npm run typecheck && npm run test`, with `v2.0-dev` merged to `main` once the in-scope set is done and manually smoke-tested. This keeps v2.0 work isolated from any v1.0 hotfixes. Worth also standing up a minimal `.github/workflows/ci.yml` (typecheck + test on PRs into `v2.0-dev`) alongside this effort, given how much shared surface (`items.json`, `dataAccess.ts`, `craftLogic.ts`) this roadmap touches — recommended, not required.

## Verification approach (per item, once implemented)

- Run `npm run typecheck` and `npm run test` (Vitest) after each item — existing suite already covers `craftLogic`, `layoutLogic`, `importParsing`; extend with new `__tests__/` files as listed per item above.
- `npm run dev` to manually exercise each new/changed tool in the running Electron app: place an Assembler and confirm real output/hr (2a); tag two bases active and sync machines into Crafting Calculator, checking the resolved alias table (3); toggle blueprint ownership and confirm auto-plans skip unowned recipes (4); import a batch of Corp Requests screenshots and confirm confidence highlighting + faster batch time (5); create a ship build, leave slots unfilled, confirm auto-generation fills them to "operable" (1).
- For the overlay (6), manually verify the window is click-through, doesn't block the main app, and capture-on-demand produces a correct parsed snapshot before considering continuous polling.

## Post-v2.0 refinements #52: the stationary/in-motion toggle — closing the one bug #51 left open

Refinements #51 identified but deliberately didn't fix a real model bug:
`HEAT.assumedThrust = 1` hardcoded "engines at full thrust," so the planner
always credited `engineHeatDissipation` toward cooling even for a ship
parked in orbit. The evidence was already conclusive (implied dissipation
across the five real readings ≈2360 MW, matching the radiators alone at
2400, not radiators + engines at 2700); what was missing was the product
decision. The user made it: **add the toggle.**

**The mechanic is a pure benefit, so the toggle is honest.** Checked before
implementing: no item in the game's data carries `EngineHeatGeneration` at
all, and exactly one — `ThrusterMK1` ("Grasshopper" Thruster) — carries
`EngineHeatDissipation` (50). There is no counterbalancing thrust heat to
model, so "in motion" simply adds the engines' dissipation and nothing else.

**Stationary is the default**, for three reasons that agree: it's the worst
case, it's the condition mining actually happens in, and it's the condition
the user's own measurements were taken under. `ShipBuild.inMotion` follows
the same absent-means-default convention as every other override — the store
only writes the flag when it's `true`.

- `ShipHeatParams.inMotion` gates the engine term:
  `p.inMotion ? p.engineHeatDissipation * |assumedThrust| * dt : 0`.
  Nothing else in the model changes.
- Threaded through `computeShipTotals` (`ShipTotals.heatInMotion`) and the
  whole Auto-Fill search, same as `environmentTempC` before it, so a
  heat-goal search optimises against the scenario the panel displays.
- UI: a pill button at the end of the environment row reading
  "Stationary"/"In motion", styled to match the preset buttons (teal when
  active) — the row now reads presets → exact temperature → what the ship is
  doing in it.
- Build export/import now carries `environmentTempC` and `inMotion`; the
  export was silently dropping the temperature override added in #51.

**The regression test is the counter-example that proved the bug.** Sysex 3
@2500 with the user's real ship (external 351°C, 2400 MW radiators, 300 MW
engines, lasers off): stationary overheats in 121s, in motion never
overheats. The old always-thrusting behaviour reported "Never" for a
scenario the user was demonstrably overheating in.

**Verified**: `npm run typecheck` clean; 532/532 tests (up from 527 — 5 new,
covering the engine term's exact contribution, absent-flag-means-stationary,
the Sysex 3 counter-example both ways, the environment-preset worst-case
jump, and `setInMotion`/import round-tripping). Live-verified under
`xvfb-run` + a fresh-profile Playwright Electron driver: the toggle flips
label, `aria-pressed` and `.active` styling; at 351°C Very Hot it moves Time
to Overheat 73.8s → 88.9s and back (lower than the test's 121s because the
loaded build has its mining lasers switched on); and the flag survives both a
tab switch and a full app restart.

## Post-v2.0 refinements #53: settled temperature, a reworked Power section, and the card grid unified

A second timed dataset (same ship, 5 Medium Radiators instead of 4) arrived
with a batch of display requests. The data first: it **validates the heat
model out of sample**, since the model was already written when these
readings were taken.

| Radiators | External °C | Measured | Model |
|---|---|---|---|
| 4 | 212 / 306 / 328 / 250 / 351 | 102 / 167 / 183 / 127 / 200 | 101.2 / 166.3 / 182.3 / 126.8 / 199.1 |
| 5 | 212 / 306 / 328 / 250 / 351 / 375 | 82 / 139 / 154 / 104 / 169 / 185 | 80.7 / 138.5 / 152.9 / 103.2 / 168.3 / 184.6 |

Eleven readings, every one within 1.3°C, every error the same small
undershoot — consistent with the ~1.7% steady-state bias refinements #51
already pinned. Encoded as a golden test that asserts the *sign* as well as
the size, so the model drifting the other way would fail.

**Ship Temperature (new card).** `settleHeat()` solves for the heat pool
where a timestep produces no net change, by bisection rather than by
simulating forward until the rate decays. `heatStep`'s net change is
monotonically non-increasing in current heat (Term A's pull weakens as heat
rises, Term B doesn't depend on heat, the control term only gets more
negative), so a sign change brackets exactly one root and ~200 halvings
resolve it exactly — where forward simulation would run for minutes of game
time and still only approach asymptotically. The card carries the same
warning/critical colouring as the Time to ... cards it sits beside.

**Power section, rebuilt.**
- Cards renamed to bare labels ("Generators", not "Production (Generators)");
  Engine and Boost combined into one "Engine / Boosted" card.
- **Engine and Boost draw no longer count toward Total Usage while
  stationary** — same `inMotion` switch the heat sim uses. A ship parked to
  mine isn't spending 510 MA on engines it isn't running. The card still
  shows the figures, with a "not counted while stationary" note.
- **Two totals, deliberately.** `powerUsageAllSystems` (engines always
  included) is what the game's storage-covers-usage *build rule* is checked
  against; `powerUsage` is the scenario total the panel shows. A planner-side
  scenario switch must never turn an invalid ship valid — caught by an
  existing Auto-Fill test whose premise the first, single-total version broke.
- **A "Running:" toggle row** above the cards: Stationary/In motion (moved
  here from the Heat header — what the ship is *doing* belongs with the power
  budget) plus one button per system group present in the build (mining
  lasers, shields, generators, solar panels, lights). Lasers and shields bulk-
  edit the per-part Active toggles that already existed; generators, solar and
  lights have no active skill in the game data at all, so those are planner
  *scenario* switches ("what does my budget look like at night") working
  through the same `activeOverrides` path — which already keeps an inactive
  part's weight, frame and System Requirements counted while dropping its
  output. That is exactly right for a module that's installed but idle.
- **Shield / Regen** splits the shield's baseline draw out of Other Modules
  and reports it next to its regen draw.
- **Other Modules is now clickable**, opening a per-item breakdown — it is a
  residual figure, and on a real build it lumps radiators, lights, radars and
  the cockpit together with no way to see which costs anything.
- **Runtime**, **Max Charge Speed**, **Theoretical Efficiency**,
  **Self-Discharge** added, matching the game's own `Power` stat category
  (CDB `statCategory` sheet: PowerProduction, PowerStorage, BatteryChargeSpeed,
  BatteryEfficiency, BatteryWastage).

**Battery characteristics are capacity-weighted, not summed.** Efficiency and
Self-Discharge are per-cell properties; summing them gives nonsense (The
Floater's six cells sum to 480% efficient). Each cell contributes in
proportion to the charge it actually holds — *after* patches, so a Battery
Patch: Overload III doubling a BESS Module's capacity doubles how much that
cell's characteristics count. That reproduces the player's in-game readings
exactly: **70%** and **0.01%/s**. Max Charge Speed is left as a plain sum
(1500/5000 MA), the CDB default for an attribute with no aggregate flag —
see the open question below.

**Display fixes.**
- Heat Interface display floored to a whole number, matching the game (58,505,
  not 58,505.075). Display only — every calculation uses the full value.
- Weight card removed; Engine Force became **"Weight / Force"** (2,939.2 /
  5,000), matching the game's own format.
- "Current Status" → **"Hull Status"**.
- **Solid Storage / Fluid Storage** cards added (5,000 su / 0 L on The
  Floater). Fluid Storage is the game's `FluidStorage`, which the item tooltip
  calls "Reservoir Size".
- **Card grid unified.** Two things made the sections read as different
  tables: a 90px minimum let the dense rows pack cards half the Engine row's
  width, and `auto-fit` collapsed unused tracks so a short row (Mining's five)
  stretched ~20% oversized. `auto-fill` at a 150px floor puts every row on the
  same column grid — all five grids now measure 171px per card.

### Two open questions, both flagged rather than guessed

**Agility — not derivable from the export.** The attribute exists
(`CurrentAgility_Display`, "Display only") and the game's own `statCategory`
sheet confirms it belongs in the Engine panel, exactly where it was asked
for. Four governing constants exist — `GainAgilityFromSpeed` 100,
`LoseAgilityFromWeight` 0.008, `GainAgilityFromSlippery` 40,
`MaxWeightPercentIgnoredForAgility` 0.4 — plus a per-item
`AgilityIgnoreWeightThroughEngineForce`. What the export does **not** contain
is how they combine. Given that this file has already cost two wrong guesses
(#47's reverted units change, #49's partially-wrong efficiency move), the
card is deliberately not shipped on an invented formula. It needs either a
bytecode disassembly (as the heat model got) or one in-game Agility reading
to validate a candidate against.

**Max Charge Speed reads 5,000, the player's ship reads 4,500.54.** Our
figure is the plain sum (4× BESS at 1000 + 2× Flywheel at 500), which is the
CDB's default aggregation — the attribute carries no `AggregateByMax`,
`AggregateByAverage` or `AggregateByPriority` flag. The observed value is
0.900108 of that, and no combination of the loadout's own numbers reproduces
it: not capacity weighting (~998), not System Efficiency (0.666), not
integrity (0.255), not the 0.8^i multi-engine attenuation (3,320.64). The
same capacity-weighted rule that nails Efficiency and Self-Discharge does not
apply here. The most likely reading is that the in-game figure is a *live*
value — the attribute's own description ("no matter how much current you send
them, batteries can never charge faster than their Max Charge Speed") is a
per-cell cap, and a partly-charged cell accepts less, which would make 5,000
the true maximum and 4,500.54 a snapshot. Worth re-reading in-game with the
batteries fully discharged before changing anything.

**Verified**: `npm run typecheck` clean; 542/542 tests (up from 532 — 10 new,
covering the eleven-reading settle dataset, radiator monotonicity, the
no-dissipation equalisation case, active-tool heat raising the settling
point, the stationary-vs-in-motion usage split, battery runtime, the three
capacity-weighted battery aggregations, the Other Modules itemisation, and a
scenario-toggled generator keeping its System Requirements). Live-verified
under `xvfb-run` + a fresh-profile Playwright Electron driver against the
player's real build: every new card renders with the expected value (Weight /
Force 2,939.2 / 5,000; Theoretical Efficiency 70%; Self-Discharge 0.01%/s;
Solid 5,000 su / Fluid 0 L; Heat Interface 58,505), the Weight card is gone,
Total Usage moves 2,964.16 → 4,374.16 MA on the motion toggle, each group
button zeroes its own figure and restores it, the breakdown panel itemises
both real contributors (4× Medium Radiator 64 MA, 2× Headlight 0.16 MA) and
totals correctly, and all five card grids measure 171px.

## Post-v2.0 refinements #54: independent Engines/Boosters switches, and build rules that ignore scenario toggles

Card-level follow-ups to #53, plus one real modelling gain.

- **"Runtime" → "Time until Empty"**, and its no-drain case reads **"Never"**,
  matching the Time to Overheat / Cold cards rather than inventing a second
  phrasing for the same idea.
- **"Stationary / In motion" → "Engines"**, a plain on/off pill like every
  other switch in the row. The "not counted while stationary" note under
  Engine / Boosted is gone with it — the toggle state already says that, and
  the `Stat` component's `note` support was removed rather than left unused.
- **New "Boosters" switch**, immediately right of Engines. The two gate
  independently: engines run perfectly well without boosters, so each drops
  its own draw out of the scenario total on its own switch. The dependency is
  one-directional and enforced in the store, not the UI — switching Boosters
  on switches Engines on, switching Engines off switches Boosters off, so no
  code path can ever observe `boosting` set with `inMotion` clear.
- **Booster heat is now modeled, not merely reported.** The bytecode trace
  gives Term B as `Σ(active modules' ActiveHeatGeneration) +
  EngineHeatGeneration × |thrust| + (boosting ? BoosterHeatGeneration : 0)`.
  The middle term is always zero (no item in the export carries
  `EngineHeatGeneration`), and the boost term was always zero too — not
  because it doesn't apply, but because nothing in the planner said whether
  the ship was boosting. Now something does, so `boostHeatGeneration` joins
  the Term B sum when the Boosters switch is on.
- **Switching production off no longer reports the ship as unbuildable.**
  `checkPowerProduction` now takes a new `powerGenerationInstalled` — every
  fitted panel and generator, switched on or not. Same principle as
  `powerUsageAllSystems` in #53: the game's build rules are about what is
  *fitted*, and a planner-side scenario switch ("what does my budget look
  like at night") must never change whether a ship reports as saveable. A
  ship with genuinely no generator or panel still fails the rule.
- **Other Modules breakdown drops the category column** — "Medium Radiator",
  not "Medium Radiator Heat Tools".

**Verified**: `npm run typecheck` clean; 543/543 tests (the engine/booster
independence and all-systems invariance replacing the older single-switch
test, plus the installed-production build rule and the store's one-directional
dependency). Live-verified under `xvfb-run` + a fresh-profile Playwright
Electron driver on the player's real build: Total Usage steps 2,964.16 →
3,474.16 (engines, +510) → 4,374.16 (boosters, +900); switching Engines off
clears Boosters; switching Boosters on sets Engines; switching Solar panels
off zeroes Solar with the validity list still empty; the breakdown lists
"Medium Radiator" and "Headlight" with no category text; and no `.hull-stat-note`
element renders anywhere.

### Max Charge Speed: the player's own hypothesis, checked

The suggestion was an *unweighted* mean efficiency across the pack, applied to
the summed charge speed. On this loadout (4× BESS at 70%, 2× Flywheel at 100%)
that mean is (4×0.7 + 2×1.0)/6 = **0.8**, giving 4,000 — not 4,500.54. To land
on 0.900108 by an unweighted mean the pack would need roughly twice as many
100% cells as 70% ones (y/x ≈ 2.003), which this build is not; and even the
nearest whole-number split (2 and 4) gives exactly 0.9 → 4,500.00, still
missing the .54. So the shape of the idea is plausible but the arithmetic
doesn't close, and the residual .54 is exactly what a clean formula shouldn't
leave behind.

Re-checked the export directly: `BatteryChargeSpeed` appears in exactly three
places — its `attribute` definition, the `Power` entry of `statCategory`, and
per-item stat values. No constant, curve, skill or item modifier references
it anywhere. It is not derivable from the data we have.

### Agility: one real reading, still not enough

The Floater reads **-13** in game. That is a genuinely useful anchor — a
negative value confirms the stat is a difference (a weight penalty exceeding
a speed/steering bonus), not a clamped-positive score. But one reading cannot
separate three unknowns: which speed-like quantity feeds
`GainAgilityFromSpeed` (100), what `MaxWeightPercentIgnoredForAgility` (0.4)
and `AgilityIgnoreWeightThroughEngineForce` are subtracted *from*, and whether
`LoseAgilityFromWeight` (0.008) applies to raw or reduced weight. Two quick
candidate fits against the build's real figures (weight 2,939.2, force 5,000,
speed 9.65, maneuverability 0.3795) land at -14.0 and +14.4 — bracketing -13
without either being right, which is exactly the situation that produced
refinements #47's reverted guess. Also confirmed: **no item in the export
carries `AgilityIgnoreWeightThroughEngineForce`**, so even the term's own
inputs are missing.

Both are queued for a bytecode session; prompts written.

## Post-v2.0 refinements #55: battery aggregation solved from the bytecode — three different rules, none a sum

The disassembly session answered both open questions from #53/#54. The
battery half is now implemented and reproduces the game's own display exactly;
the Agility half turned out to need one more function, documented below.

**`aggregateBatteries()` — three cell-level rules, confirmed from `calcStats`.**

1. **Max Charge Speed** is a sum with a per-cell attenuation exponent:

   ```
   Σ speed_c × (speed_c / maxSpeed)^(1 − storage_c / totalStorage)
   ```

   A cell slower than the pack's fastest is penalised, and the penalty
   shrinks the more of the pack's *total charge that individual cell holds*.
   A lone cell has exponent 0 and no attenuation at all — there is nothing
   faster to measure it against. On the reference ship (4× BESS at 1000 MA /
   80,000 MAs, 2× Flywheel at 500 MA / 500 MAs) the two tiny flywheels are
   almost fully attenuated: **4500.5401 against the game's own 4500.54**,
   where the plain sum this planner used gave 5000.

   This closes the 0.900108 ratio from #53 — which was never a coefficient at
   all, just `4500.54 / 5000`, an artefact of comparing against the naive sum.
   The player's own hypothesis (unweighted mean efficiency × summed speed) was
   the right instinct — a per-cell property discounting the total — but the
   wrong quantity and the wrong combining rule.

2. **Theoretical Efficiency** weights by `chargeSpeed × storage`, **not
   storage alone** — correcting #53's implementation. The difference on this
   ship is 70.047% vs 70.093%, both displaying as 70%, so the single real
   observation that motivated #53 could not have distinguished them; it
   diverges on packs mixing cells with varied speed-to-storage ratios.

3. **Self-Discharge** weights by storage alone — as implemented in #53,
   confirmed.

Guarded rather than assumed: the Paradoxical Battery genuinely has a Max
Charge Speed of 0, so a pack of nothing but those has no fastest cell to form
a ratio against; that case returns 0 speed and falls back to capacity-weighted
efficiency instead of dividing by zero.

Also confirmed from the same scan: **these are not runtime values.** Every
battery field is written only in `calcStats`, so a fully-discharged pack still
reads 4500.54 — #53's "live snapshot" hypothesis was wrong, and
`PowerRatioToEfficiencyCurve` is not involved (its only reader program-wide is
in base building).

### Agility: formula confirmed, one input still missing

The disassembly gives `ent.Unit.getAgility` (findex 8898) as the sole reader
of all four constants:

```
Agility = 100 × (maxCombatSpeed − combatMinSpeed) + slipperyBonus − 0.008 × (weight − ignoredWeight)
```

with `combatMinSpeed = 0.5 / 1.3` (a pure constant, `ShipStatDefaultCombatSpeed
/ ThrustPower`). Two findings that settle most of the ambiguity from #54:

- **`AgilityIgnoreWeightThroughEngineForce` is confirmed absent** — one
  occurrence across all 218 sheets, its own definition row. It resolves to 0,
  which means `ignoredWeight` is 0 and the `MaxWeightPercentIgnoredForAgility`
  (0.4) cap is currently dead code. So `LoseAgilityFromWeight` effectively
  multiplies raw weight.
- **The stats panel passes the stance flag explicitly false**, while the HUD
  and combat pass `null` (defaulting true). So `GainAgilityFromSlippery` (+40)
  never appears in the panel figure — the same ship reads **-13** in the panel
  and **+27.22** in combat under that stance. A planner matching the panel
  wants the flag false, which is a genuine trap worth having documented.

**What blocks it: `maxCombatSpeed` itself.** Back-solving from the confirmed
formula and the player's real reading (Agility -13, precisely -12.782831;
weight 2939.2, so the weight term is 23.5136) gives:

```
maxCombatSpeed = (−12.782831 + 23.5136) / 100 + 0.5/1.3 = 0.4919231
```

That figure is not reachable from any of the CDB's combat-speed constants in
the shape this planner's `maxSpeed()` uses. Searched systematically:

| candidate | result |
|---|---|
| space-speed shape with the space factor (equivalently, `maxSpeed × 0.5/10`) | 0.4824030 — 2% low, would render Agility as **-14** |
| same shape ÷ `ThrustPower` | 0.371079 |
| no `/2` term | negative (impossible) |
| factor the "space" shape *would* need | k = 0.16038 — not any constant in the data |
| factor the ÷1.3 shape would need | k = 0.35471 — likewise |

So the remaining unknown is a single function. Not guessed at — that is
exactly what produced #47's reverted change. A follow-up prompt asks for
`getCombatMaxSpeed` (or whatever `maxCombatSpeed` resolves to inside
`getAgility`), with 0.4919231 handed over as the verification target.

**Verified**: `npm run typecheck` clean; 546/546 tests (up from 543 — the
attenuated-sum formula, the lone-cell no-attenuation case, each-cell's-own-
share behaviour, the two distinct weightings being genuinely distinguishable,
the zero-charge-speed pack, and a golden test on the real pack asserting
4500.54 / 70.047% / 0.0125%/s). Live-verified under `xvfb-run` + a
fresh-profile Playwright Electron driver: the card reads **4,500.54 MA**
against the game's 4500.54, with Storage 321,000 MAs, Theoretical Efficiency
70% and Self-Discharge 0.01%/s unchanged.

## Post-v2.0 refinements #56: Agility lands, and the speed formula turns out to have been half-written all along

The follow-up disassembly supplied the one missing piece — `maxCombatSpeed`,
a stored ship stat (`logic.ShipStats` field #19, written once in `calcStats`,
no runtime combat state) — and it resolves both the Agility card and a
long-standing bit of cargo-culting in this planner's own speed formula.

**The medium formula, generalised.** Every travel medium derives its top
speed from one shared `speedFactor` (a single `i = 50×thrust + 3×(force −
weight)` and a single `speedFactor *= efficiency`, both computed once before
any speed is taken) via:

```
speed = defaultSpeed × (1 + factorConst × speedFactor^power) / (1 + factorConst)
```

The medium's own factor constant appears **twice** — scaling the powered term
*and* setting the denominator. `maxSpeed()` has carried that denominator as a
hardcoded `/2` since it was first written, because Space's factor is 1 and
`(1 + 1×X)/(1+1)` is indistinguishable from `(1 + X)/2` with only one medium
to look at. Combat's factor of 0.3 gives `/1.3`, and having a second case
made the shape visible. Both are now expressed through one `mediumTopSpeed()`
helper; the Space arithmetic is bit-identical and its golden tests are
untouched.

This is also exactly why refinements #55's candidate search failed. Assuming
the two media differed only by their default speeds gives `maxSpeed × 0.5/10`
= 0.4824030 against a true 0.4919231 — 2% low, and enough to render Agility
as **-14** instead of -13. That near-miss is pinned as a regression test, so
anyone tempted by the simpler-looking relation gets a failure instead of an
off-by-one.

**Agility**, from `ent.Unit.getAgility` (findex 8898):

```
Agility = 100 × (maxCombatSpeed − combatMinSpeed) − 0.008 × weight
```

reproducing **-12.7873** for the reference ship against the disassembly's own
-12.787309, displaying as **-13** exactly as the game does. It is a
*difference*, not a score, so a heavy ship is routinely negative — the card
shows negatives plainly rather than clamping.

Three findings are encoded as behaviour rather than left as trivia:

- `combatMinSpeed` divides by `(1 + ShipStatCombatSpeedFactor)`, **not**
  `ThrustPower`. Both are 1.3 today so the arithmetic is identical, but they
  are different constants and would diverge under retuning — so the code
  reads the one the game reads. It also falls straight out of the medium
  formula at `speedFactor` 0, which a test pins.
- `AgilityIgnoreWeightThroughEngineForce` is confirmed absent from the
  shipped data (one occurrence across all 218 sheets, its own definition
  row), so `ignoredWeight` is 0 and the `MaxWeightPercentIgnoredForAgility`
  (0.4) cap is dead code. The weight penalty applies to raw weight.
- The ship editor's stats panel passes the stance flag **explicitly false**,
  while the HUD and combat leave it defaulted true — so
  `GainAgilityFromSlippery` (+40) never appears in the panel figure. The same
  ship reads -13 in the editor and +27.22 in combat under that stance. This
  planner matches the panel, and says so in the formula's doc comment, since
  a +40 discrepancy against a HUD reading would otherwise look like a bug.

Displayed as a rounded integer, which is data-confirmed rather than assumed:
`CurrentAgility_Display` carries CDB flag bit 1 (`DisplayInt`). Also added to
`GOAL_STATS`, so Auto-Fill can optimise for it.

### Still open: Acceleration Time

The same session recovered the structure —
`AccelerationTime = 1 / (∫ShipAccelCurve × 0.7 × accelFactor)` with
`accelFactor = 3 × (thrust/weight)^0.5` (1.102893 for the reference ship,
which independently confirms our attenuated-thrust figure of 397.24) — but
stopped short of decoding the spline's control-point encoding, and left the
integral uncalibrated rather than inventing a value. Since the curve is
constant, `AccelerationTime × accelFactor` is a fixed constant, so **one
observed Acceleration Time from any ship calibrates it**. Not implemented
until there is one. The CDB's `statCategory` sheet lists it in the Engine
panel beside Maneuvrability, so there is a natural home waiting.

**Verified**: `npm run typecheck` clean; 550/550 tests (up from 546 — the real
-13 reading with its rounding margin, the sign behaviour across light and
heavy ships, the naive-multiple near-miss rendering -14, and the zero-thrust
case collapsing to a pure weight penalty). Live-verified under `xvfb-run` +
a fresh-profile Playwright Electron driver: the Engine section reads Weight /
Force 2,939.2 / 5,000, Speed 9.65, Boost Speed 14.50, Maneuverability 37.95
and **Agility -13**, and Agility appears in the Auto-Fill objective list.

## Post-v2.0 refinements #57: Acceleration Time — and the reading settled the curve too

Built pending one number, then calibrated and shipped in the same round. The
card reads **2.95 s** for the reference ship, matching the game.

**What's confirmed and implemented.**
`accelFactor = ShipStatAccelFactorMult × (thrust / weight)^ShipStatAccelFactorPower`
= `3 × (thrust/weight)^0.5`. This is worth more than the card it feeds: the
disassembly independently reports 1.102893 for the reference ship, and our
own attenuated-thrust total (397.24, derived from the multi-engine 0.8^i rule)
reproduces it to six decimals. Two unrelated routes to the same number, which
corroborates the attenuated-thrust figure as much as the acceleration formula.

`accelerationTime = 1 / (∫ShipAccelCurve × 0.7 × accelFactor)`. Since the
curve is constant the whole integral term collapses to a single constant, so
the stat is just `k / accelFactor`.

**What's missing, and why it isn't being guessed.** `ShipAccelCurve` *is* in
the CDB export — four control points from (0.0084, 0.2937) to (1.0016,
0.4708) — but its encoding is six floats per key with a -1e10 sentinel and an
unidentified mode field, and the disassembly session that recovered
everything else deliberately stopped short of decoding it. Integrating those
four points under three plausible interpolation schemes:

| scheme | integral | Acceleration Time |
|---|---|---|
| linear | 0.438489 | 2.9540 s |
| Catmull-Rom | 0.441211 | 2.9358 s |
| flat-tangent | 0.438489 | 2.9540 s |

They agree to 0.6% — close enough to be tempting, and not close enough to
ship on. Two formulas this same round were wrong by ~2% in ways that changed
a displayed integer (the reverted heat-units change in #47, and the naive
combat-speed relation in #56 that would have rendered Agility as -14). That
spread also assumed the curve clamps outside its control range and that the
integral is taken over [0, 1] — neither verified.

**The player's reading resolved both the constant and the ambiguity.** The
reference ship reads **2.95 s** in game. Linear (and flat-tangent —
mathematically identical here, since a smoothstep integrates to the same area
as the chord) predicted 2.9540, which displays as 2.95; Catmull-Rom predicted
2.9358, which would display as 2.94. So the observation doesn't merely supply
a scale factor, it *discriminates between the interpolations* and confirms
the assumed clamping and domain along with them.

`accelCurveCalibration` is set from the measurement — `2.95 × 1.1028927` —
rather than from the integral, since the measurement is the directly observed
quantity and the integral is now its corroboration rather than its source.
Either route agrees to 0.14%.

Had the reading come back at, say, 5 s, that would have meant the formula's
shape or domain was wrong rather than just its constant — which is why the
prediction was stated up front as a falsifiable check rather than kept quiet.

Not added to `GOAL_STATS`. A "minimize Acceleration Time" objective would
need a thrustless ship to score as the *worst* possible rather than best, and
the natural encodings for that (0, or Infinity) are respectively wrong and a
NaN hazard inside a hill-climber that does arithmetic on scores. Not worth
the footgun for an objective nobody asked for.

**Verified**: `npm run typecheck` clean; 554/554 tests (up from 550 — the
accelFactor cross-check against the disassembly's 1.102893, the 2.95 s
reading itself, the inverse-sqrt scaling with weight, and null only for a
ship that cannot accelerate at all). Live-verified under `xvfb-run` + a
fresh-profile Playwright Electron driver: the Engine section reads Weight /
Force 2,939.2 / 5,000, Speed 9.65, Boost Speed 14.50, Maneuverability 37.95,
Agility -13 and **Acceleration Time 2.95s**.

## Post-v2.0 refinements #58: corporation bases, and two more merged Engine cards

**Ship Planner.** Two more card merges, same pattern as #53's Weight / Force:
- **Thrust / Boost (raw)** — `397.24 / 553.392 (720 / 900)`. Attenuated pair
  first, raw sum in brackets: the attenuated figures are what the ship
  delivers, the raw ones are only there to show what the multi-engine 0.8^i
  rule is costing.
- **Speed / Boosted** — `9.65 / 14.50`.

**Base Planner: corporation bases.** A new `Layout.corp` flag, toggled by a
"Corp base" pill beside "Active base", off by default. It is deliberately a
*second, independent* flag rather than a third state of the existing one:
"active" means "actually built, feed my machine counts to the Crafting
Calculator", and a corp base may or may not be built yet.

**Corporation Command Center**, confirmed against the CDB rather than taken
from the request:

| | |
|---|---|
| CDB id | `B_ControlBase_Corpo1`, `type: BaseBuilding_Command` (→ the Command section) |
| Footprint | `MaxBuildPoints: 100` → `footprint: -100` (negative is this file's "grants capacity" convention) |
| Recipe (`BaseHQ_Corpo`) | 2000 Plate1, 2000 Plate2, 4000 Beam1, 6000 Coil, 10000 Concrete |
| Resolved names | Stainless Plate, Inert Plate, Structural Beam, Magnetic Coil, Concrete |

All five match what was asked for. **No icon shipped**: the CDB gives its
sprite-sheet coordinates (`sprite_sheet_icon_64.png` at 15,8) but the sheet
itself isn't in the extracted data set, and the bundled icons are decoded
from a legacy tool's own base64 map, which has no corp entry. Rather than
fetch a third-party image, the entry carries the correct icon key
`B_ControlBase_Corpo1`, so `IconImg`'s initials fallback renders "CCC" today
and the real art appears the moment an asset with that name is added — no
code change.

New `BuildingDef.corpOnly` gates it. Enforced **twice, on purpose**: the
palette shows the tile dimmed and unarmable off a corp base (visible, so a
player can see what marking one would unlock), and `placeBuilding` refuses
independently — the palette is UI, but the restriction is the game's, and an
imported layout or a stale armed key would otherwise route around it.

**Production Rates panel.** A fourth collapsible side panel showing what this
one base consumes and produces per hour, per material, with the net. Reuses
`computeLayoutOutputRates`/`computeLayoutInputRates` — the same pair the
Combined Output view builds its totals from — so the two can never disagree
about a single base. Net is shown per material rather than just the two
sides because that's the number a player acts on: positive is exportable
surplus, negative is a shortfall to import. Deliberately per-layout, unlike
Combined Output: the question here is whether *this* base is self-consistent.

**Corp Licenses.** A new section in the Permit Manager, currently one entry:
**Industrial Centers**, 2,000 LP, "Footprint Capacity +50". Held in the same
ownership store as permits and blueprints so it rides along with
backup/restore for free, but kept out of three places on purpose:

- out of `derive()` — a licence grants a numeric effect, not recipes, so it
  never touches `ownedRecipeKeys`;
- out of the permit search box and the "Mark all owned"/"Mark all unowned"
  buttons, which act on recipe permits — bundling them would make "Mark all
  owned" quietly hand out base capacity;
- out of the "default to all owned" rule the other ownership kinds use.
  Permits and blueprints default owned so a fresh install shows the full
  catalog; a corp licence changes a base's footprint *budget*, and silently
  granting capacity nobody bought would make invalid layouts look valid.

`computeSummary` gained an optional `bonusFootprint`, added to the available
side only — it is capacity, not a building, so nothing else in the summary
moves. `corpFootprintBonus()` returns 0 for a personal base however many
licences are held: the licences belong to the corporation, and only its own
sites benefit.

**Verified**: `npm run typecheck` clean; 561/561 tests (up from 554 — the
bonus-footprint summary invariants, and a corpLicenses suite covering the
corp-only gating, an unknown persisted licence id, multi-licence stacking,
and the Industrial Centers figures). Live-verified under `xvfb-run` + a
fresh-profile Playwright Electron driver, end to end: the two merged Engine
cards read as specified and the four old ones are gone; the Corp base pill
toggles; the Command Center is dimmed off a corp base and armable on one;
footprint runs 60 → 110 with the licence on a corp base, stays 60 on a
personal base with the same licence held, and reaches 210 once the Command
Center is placed; and the Production Rates panel renders and expands.

## Post-v2.0 refinements #59: the Auto-Fill freeze, and "No engine stacking"

### The freeze was structural, not slowness

Reported with two ratio constraints and a Boost Speed objective: the app locks
up, the progress bar eventually appears frozen and uninteractable, Stop does
nothing, then the job completes normally — which reads as a crash, especially
on a long or unlimited run.

The cause is in the shape of the generator, not in how fast the search is.
`runAutoFillSearchSteps` yielded only **between descents**, and its first
descent was deadline-bounded by the **entire** time budget:

```ts
let best = runAutoFill(build, ..., descentDeadline())  // <- before the first yield
```

So on any build the search finds hard — two ratio constraints being exactly
that, since each iteration then drags a full repair-to-convergence chain — the
whole budget is spent inside descent #1 with the renderer blocked start to
finish. Nothing paints, and the `shouldCancel` poll (checked only in the
restart loop) is never reached, so Stop is genuinely dead rather than merely
sluggish.

**Fix**: `runAutoFillSteps`, a generator form of the single descent, yielding
on a **~16ms time slice** inside its iteration loop. `runAutoFill` becomes a
synchronous drain of it, so every existing caller and test is unaffected. The
search delegates with `yield*`, mapping each inner yield to a progress tick,
and passes `shouldCancel` down as `DescentOptions.shouldStop` so a Stop lands
mid-descent.

Time-sliced rather than every-N-iterations on purpose: iteration cost varies
by orders of magnitude with the constraint set, so a fixed count is either too
coarse to stay responsive or so fine that the driver's own `await` dominates
the search. A slice keeps one frame's work between yields whatever an
iteration costs.

A progress tick is also emitted *before* any work, so the modal paints its bar
immediately instead of after the first descent.

**Measured** on the reported scenario (empty build, maximise Boost Speed, two
ratio constraints, 6s budget): **237 yields, longest gap 45ms**, where
previously the entire ~6s was one uninterrupted block. Live-verified in the
running app: the renderer answered **25 of 25** DOM polls during a search with
none blocked, and Stop returned the best-so-far result mid-run.

Two existing tests changed, both because the fix works rather than in spite of
it: progress now emits 7 ticks for 6 restarts (the opening one), and the
unbounded-cancel test's `restarts` is now 1 because cancellation lands inside
descent #1 instead of waiting for it to end.

### No engine stacking

Maximising Boost Speed with no constraints returns builds of 4,000+ thrusters.
Legitimate, and useless as a plan. New Auto-Fill option, **on by default**,
allowing at most one engine per hull piece.

Modelled as a **separate budget** from module slots, exactly as asked:
`ShipTotals.engineSlotsUsed` / `engineSlotCapacity`, the latter mirroring the
"1 per hull piece with System Support" rule. Engines do not consume module
slots — they must not compete with Batteries and FTL drives for the slots the
game really does ration. It is also **never a validity issue**: validity is
the game's rules, and the game imposes no such limit. It blocks `satisfied`
inside the search only.

The scoring weight (`ENGINE_SLOT_WEIGHT = 200`) sits deliberately **below**
`FORCE_FLOOR` (300), and this is load-bearing in the same way the existing
bands are. An engine is what fixes an Engine Force deficit; price the slot it
now costs above that fix and the search can neither add the engine nor add
hull first (hull adds weight, deepening the deficit) — the identical standoff
the power and module-slot comments in `evaluate()` describe. A from-scratch
test pins that it still produces a valid, engine-carrying build.

**Measured** on the real catalog, empty build, maximise Boost Speed with two
ratio constraints:

| | engines | engine capacity | Boost Speed | satisfied |
|---|---|---|---|---|
| off | 186 | 1 | 69.27 | yes |
| on | 4 | 7 | 54.83 | yes |

**One gap worth knowing**: this covers the Engine category only, as specified.
The single Booster item (LR "Speedster", boostThrust 200) is still stackable.
It is a much weaker lever than the engines — "Long Haul Booster" is an *Engine*
carrying boostThrust 600 — so the reported blow-up is addressed, but a
determined Boost Speed run could still pile on Speedsters. Extending the rule
to Boosters is a one-line change if that shows up in practice.

**Verified**: `npm run typecheck` clean; 565/565 tests (up from 561 — engines
held to capacity where an unconstrained search overshoots, the from-scratch
no-deadlock case, the option being inert unless asked for, and the descent
yielding more than twice for a single restart). Live-verified under `xvfb-run`
+ a fresh-profile Playwright Electron driver as described above.

## Post-v2.0 refinements #60: a missing validity rule, and boosters join the engine budget

### Minimum Integrity was never a validity check

Reported: an Auto-Fill result met every constraint set, and still couldn't be
saved in game — Integrity below 20%, fixed by removing a single Levinium
4x3x2 and still within the stated constraints.

It is a genuine gap, not a search failure. The game's own ship-editor
validation catalog (CDB `skill` sheet, `StationEditShip`) lists
**`LowIntegrity`** — *"Your ship's structural integrity is insufficient.
Increase Frame or decrease Weight."* — in the **blocking** group, alongside
`LowForce`, `LowPowerProduction` and `LowPowerStorage`, all three of which
`shipValidity.ts` already enforces. Integrity was simply never added.
`isIntegrityCritical()` has computed the same 20% floor since the first Ship
Planner round, but only to *colour the stat red*: it never entered
`validityIssues`, so the panel never called the build unbuildable and the
repair phase could not see it at all.

Exactly the same class of bug, and the same fix, as `checkEngineForce` — which
this file's own comment already records as having been found the same way.

`checkMinIntegrity` now runs alongside the others, reading the threshold
through `isIntegrityCritical` so the rule and the stat's colouring can never
drift apart. Skipped when Frame is 0: that reads as 0% integrity, but "this
ship has no hull" is described far better by the slot and power rules.

**Grading it cost three attempts, each one a real failure worth recording:**

1. **Saturating tail** (`min(1, deficit/20)`). Flat once integrity passes
   zero, so on a badly overweight build *every* hull removal scored
   identically — no gradient at all. Now `d / (d + 20)`: asymptotic, so every
   removal is strictly better than the last, all the way down, while still
   never reaching the 1000 a binary issue costs.
2. **Skipping the term with no Frame.** Necessary (the -1e6 unclamped
   sentinel otherwise saturates the term and makes the *first* module on an
   empty build net-negative, stalling every from-scratch search) but it opened
   the opposite hole: stripping all hull switches the rule off, and the search
   duly returned a frameless ship. Fixed with a flat `FRAMELESS_PENALTY` of
   250 — below the module-slot band so bootstrapping still works, high enough
   that zero Frame is never an escape.
3. **Counting the frameless charge as a graded issue.** It has no
   `min-integrity` issue behind it, so subtracting one from `hardIssueCount`
   deflated every score by 1000 and broke bootstrapping again.

Each was caught by the existing fixtures rather than by inspection, which is
what those fixtures are for.

**Verified** on the reported scenario (locked Wanderback Cockpit / Reactive
Shield / Simple Resource Detector / Mag-Plasma Tank, maximise Boost Speed,
System Efficiency ≥ 80%, both ratio constraints, 8s): **satisfied, Integrity
22.0%, no validity issues**. Live-verified that a deliberately overloaded
build now lists *"Integrity 0.0% is below the game's 20% floor — the ship
can't be saved. Add Frame or cut Weight."* in the panel.

**Note for existing builds**: this rule is new to the *display* as well as the
search, so a saved build already under 20% will now show as unbuildable. That
is accurate — the game would refuse it — but it will look like a regression to
anyone who had one.

### Boosters count as engines

"No engine stacking" now covers **Boosters as well as Engines**
(`ENGINE_SLOT_CATEGORIES`), per the player's own framing: *"by engines I did
mean all thrusters, engines, boosters really… I will attach all engines
directly to the hull."* This also closes the loophole flagged when the option
shipped — with Engines capped, an unconstrained Boost Speed search would
otherwise simply stack LR "Speedster" boosters instead.

**Verified**: `npm run typecheck` clean; 570/570 tests (up from 565 — Boosters
counting toward the budget, engine capacity mirroring module-slot supply
without consuming it, the 20% floor flagged and the frameless case exempt, and
a search handed an already-overloaded build repairing it back above the floor
rather than stripping to no Frame).

---

## Post-v2.0 refinements #61: base building icons come from the game's own extract

The extracted-game-files folder on Drive gained an `icons/` tree, and inside it
`base_building_icons_gold` — 45 PNGs cut straight from the game's sprite sheet,
one per `B_*` icon key. That folder holds the one icon the app had never had a
picture for (`B_ControlBase_Corpo1`, the Corporation Command Center, which had
been falling back to a "CCC" initials tile since it shipped last round), so the
whole set went in at once for consistency.

**All 28 building icons in `buildings.json` now resolve to the extract**, bar
one (below). The extract's filenames *are* the icon keys, so nothing had to be
mapped by hand — `iconManifest.json` just moved from `B_X.webp` to `B_X.png`.

Worth recording, because it was not the expected outcome: the icons already in
the app were **the same artwork, but worse**. They were 128×128 WebPs upscaled
from the same 64px source, so every edge carried the blocky doubling artefacts
of a nearest-neighbour 2× — and `B_Farm.webp` was outright corrupt, rendering
as colour noise where the Xenic Farm dome should be (visible in the Base
Planner palette for as long as the icon has existed). Swapping to the native
64px originals is a straight upgrade in both cases, not the lateral move
"replace them for consistency" implied.

**`B_SolarPanel` is the one exception** and keeps its existing `.webp`. Its
bytes would not survive the transfer out of Drive intact — the PNG arrived with
an IDAT stream that fails CRC every time, across five independent downloads, in
a way none of the other 44 files did. Every other file verifies byte-exact
against the source (chunk CRCs checked, not just "PIL opened it"). The Solar
Plant's existing icon is the correct artwork and reads cleanly at the sizes the
planner uses, so it is not urgent; dropping
`base_building_icons_gold/B_SolarPanel.png` into
`features/basePlanner/assets/icons/` and pointing the manifest entry at it is
all that is needed to finish the set from a local copy.

### Asset inlining turned off for the renderer

The new PNGs are 0.9–2.9 kB each, which put all 27 of them *under* Vite's
default 4 kB `assetsInlineLimit` — they were being swallowed back into the JS
bundle as base64 data URIs, which is the exact thing `icons.ts`'s header
comment says the icon files exist to avoid. `electron.vite.config.ts` now sets
`build.assetsInlineLimit: 0` for the renderer. Nothing else in the app is under
4 kB, so this affects only the icons: bundle 1,334.75 kB → 1,281.71 kB, with 27
emitted image assets instead of 27 inlined strings.

**Verified**: `npm run typecheck` clean; 570/570 tests; `npm run build` clean.
Live under `xvfb-run` — Base Planner palette renders 30 images, **zero broken,
zero initials fallbacks**, the Corporation Command Center showing real art for
the first time and the Xenic Farm no longer garbled. (`B_Factory1` and
`B_Factory2` are byte-identical in the extract — the same sprite cell — so Vite
emits one file for both; both keys still resolve.)

---

## Post-v2.0 refinements #62: side-panel tables filter to the multi-selection

Base Planner's Materials Required / Power Breakdown / Building Counts /
Production Rates panels always summed the whole layout, even though
shift/ctrl-click multi-select already existed (`multiSelectIds`, wired to
`BulkToolbar`'s bulk rotate/delete) — the two features had just never been
connected. Requested: select a subset of placed buildings and have those four
tables update to describe just that subset.

**`computeSummary`** (and `computeLayoutOutputRates`/`computeLayoutInputRates`)
gained an optional `onlyIds: Set<number> | null` parameter. When set, every
tally is restricted to placed instances whose id is in the set; bulk
`overlayCounts` support-item counters are excluded entirely rather than always
folded in — they have no instance id to select, and mixing untouched
bulk-counter totals into a "these are your selected buildings" view would
misrepresent what's actually selected. `bonusFootprint` (corp licence
capacity) is skipped the same way — a base-wide grant, not something any one
selected building contributes.

The four panels take a new `selectedIds` prop; `BasePlannerView` passes
`multiSelectIds` straight through (already lifted state, no new plumbing).
Each panel computes `hasSelection = selectedIds.size > 0` and only switches to
filtered totals then — an empty selection (nothing multi-selected, or it was
just cleared) falls back to the whole-layout totals exactly as before.

The Summary bar at the top (power/footprint capacity `used/avail`) is
deliberately **not** filtered — "avail" is a base-wide capacity concept that
doesn't have a sensible per-selection reading — so the panel picture is "the
base's real limits, next to what your current selection is asking of it."

Each filtered panel header grows a small "`N selected`" line, styled exactly
like `SummaryPanel`'s existing `.panel-toggle-stats` row (a muted line under
the title, not squeezed into the same flex row as the label — that was tried
first and wrapped "Materials Required" onto two lines fighting the badge for
width; moving it to its own row underneath fixed it, matching the layout
`SummaryPanel` already used for its stat lines).

**Verified**: `npm run typecheck` clean; 575/575 tests (5 new — `onlyIds`
restricting `computeSummary`'s counts/materials/power, ignoring
`bonusFootprint` under a selection, an empty-but-non-null selection set
yielding all-zero totals rather than silently falling back to the whole
layout, and the same restriction on both rate functions). Live-verified under
`xvfb-run`: ctrl-clicking one Solar Plant filters Materials to just its own
9 Stainless Plate / 1 Structural Beam / 36 Solar Cell (not the Base HUB's
build cost), Power Breakdown to its own `+10` (not the HUB's `+50`), each with
a "1 selected" badge; shift-clicking a second building extends the badge to
"2 selected" and the sums extend to cover both; clicking empty grid space
clears the selection and every panel reverts to full base-wide totals with no
badge.

---

## Post-v2.0 refinements #63: Crafting Plan respects the multi-selection, and the side panels stop needing a scrollbar

Two follow-ups from the last round.

### Crafting Plan hand-off filters to the selection

`useSendToCraftingPlan` (and `computeMaterialsTotals` underneath it) gained
the same `onlyIds` parameter the side panels picked up last round —
`GridControls`'s "📦 Crafting Plan" button now sends materials for just the
multi-selected buildings when a selection is active, falling back to the
whole layout otherwise, exactly the same rule the four side panels already
follow. The button label grows a "(N selected)" suffix and the handed-off
plan's name does too, so what lands in the Crafting Calculator is
traceable back to what was actually selected. Bulk `overlayCounts` counters
are excluded when filtering, same reasoning as before — no instance id to
select.

### Palette and side panel width

The palette's `.item` rows are plain CSS: `nowrap` names with
`text-overflow: ellipsis`, but a grid item's default `min-width` is `auto` —
its content's own min-content size — and `white-space: nowrap` text
contributes its *full* unwrapped width to that, not a soft-wrap-shortened
one. "Corporation Command Center" was wide enough to push the row past the
palette's 260px column, and because a `.palette` with only `overflow-y: auto`
set gets `overflow-x` forced to `auto` too (per the CSS overflow spec: one
axis non-`visible` forces the other off `visible` as well), the excess wasn't
clipped — it triggered a horizontal scrollbar.

Separately, the power/footprint column (`.stats`) was sized `auto` in each
`.item`'s own `36px 1fr auto` grid — and since every `.item` is its *own*
independent grid container (there's no single shared grid across rows), that
column's width was decided per-row from that row's own content, not shared
down the list. Visually the numbers didn't line up.

Fixed both: `.item`/`.counter-item`'s third column is now a fixed `40px`
(fits the data's worst case, footprint `-100` → `"▦-100"`) instead of `auto`,
so every row allocates identical space and the numbers land in the same
place top to bottom. `.bp-body`'s grid template moved from `260px 1fr 260px`
to `320px 1fr 320px` — wide enough for the palette's longest name to render
in full at its natural width (measured live: 172px text + 36px icon + two
8px gaps + the new 40px stats column + padding/border/scrollbar allowance),
with the right side panel widened to match so the layout reads as a matched
pair, as asked. `.meta` also picked up `min-width: 0` as a fallback, not the
primary fix — it lets `.nm`'s existing ellipsis rule actually engage if a
future name or a narrower window ever runs the column short again, rather
than forcing the scrollbar back.

**Verified**: `npm run typecheck` clean; 576/576 tests (1 new — `onlyIds`
excluding both the unselected Base HUB and the bulk pylon counter from
`computeMaterialsTotals`). Live-verified under `xvfb-run`: palette and
`bp-side` both measure exactly 320px with zero horizontal scroll overflow on
either (`scrollWidth - clientWidth === 0`) and zero page-level horizontal
scroll; every row's `.stats` box shares one common right edge (a single
unique x-value across all of them); "Corporation Command Center" renders on
one line with its `▦+100` in the same column as every other building.
Ctrl-clicking one Solar Plant and clicking Crafting Plan sends exactly its
own 3 materials (Solar Cell 36, Structural Beam 1, Stainless Plate 9) under
the plan name `Base Layout 1 (1 selected) — materials`, confirmed by
inspecting the resulting Crafting Calculator plan.

---

## Post-v2.0 refinements #64: the flagged-item-as-ingredient edge case, and the breakdown tree cleanup

Real bug report: flag "Pump" (qty 20, needs Motor + 2× Watertight Pipe + Strong
Metal Sheet each) AND flag "Watertight Pipe" directly (qty 100), then set
Watertight Pipe's stock to 100. Its own "Items to Craft" row reads "0 to
craft" — target fully met. But Pump also needs 40 more of it (2 × 20), so the
plan's real combined demand is 140, not 100. Unchecking Watertight Pipe's
"break down" toggle in the illustrative tree did nothing — silently — because
`buildCraftsRequired` decides a *flagged* name's recursion from
`breakdownEnabled`, never `craftOverride`, and that toggle wrote to
`craftOverride`. The checkbox always showed "checked" regardless, while the
authoritative Materials table happily cascaded on down through Copper
Ingot to Copper Ore — the exact opposite of what the user thought they'd
just turned off.

### Root cause and the fix

Two structurally separate settings had always governed the same-looking
control depending on whether the node was flagged: `craftOverride` (any
node, written by the tree's checkbox) vs `breakdownEnabled` (flagged nodes
only, written by the per-item ⚒ button in "Items to Craft"). `BreakdownTree.tsx`
now checks whether a node's name is flagged and routes to `toggleBreakdown`
instead of `setCraftOverride` in that case — the checkbox (now a button, see
below) finally does what it visually claims to do, for every flagged name, not
just the one the user's bug report happened to hit.

That alone isn't sufficient, though: turning a flagged item's breakdown off
when its own target is covered but the plan's combined demand isn't would
report the shortfall as "acquire N more of this already-crafted item" —
self-referential and wrong for something with its own recipe. So
`computePlanSummary` now runs `buildCraftsRequired` once to find every
flagged name where `own toCraft === 0` (item's own row already reads
"0 to craft") but the *combined* row still has `toCraft > 0` — exactly the
"have covers what I wanted, not what the plan needs from me" case — and
forces those to keep recursing regardless of the stored setting, via a second
pass with a `breakdownEnabled` union (skipped entirely when nothing needs
forcing). The illustrative tree gets the same treatment through a synthesized
`craftOverride` view for flagged names only — non-flagged nodes (plain
ingredients like Motor, Strong Metal Sheet) are completely untouched and keep
behaving exactly as before. Both the tree's per-node button and the "Items to
Craft" row's own ⚒ button render disabled + checked/active with an
explanatory tooltip whenever a name is in this forced set — a live
demonstration that the "always seems checked" bug from before is now backed
by a real, load-bearing state rather than a checkbox nobody was actually
reading.

### Items & Materials Needed (renamed from "Materials needed")

A flagged, fully-crafted item like Watertight Pipe never appears in the flat
acquire list — it's crafted, not acquired, so the 100 units the plan is
quietly relying on as stock were invisible anywhere in that table. The table
(renamed to reflect the broader scope) now also lists any plan-relevant name
with recorded stock that isn't already there, at its stock quantity — "here's
everything to have on hand," not just "here's what to go acquire." Its
value/weight are shown per-row for reference but excluded from the acquisition
totals and from "Overall gain/loss," since stock you already own isn't a new
cost.

### Two smaller cleanups

- The breakdown tree's per-node "need N×" label is gone — it was almost
  always identical to the adjacent "acquire N×" tag and, for the
  "craft"-status rows that had no acquire tag at all, added a number without
  much context; the status pill plus its children now carry that information.
- The "break down" control was a bare `<input type=checkbox>` + `<label>`,
  the only clickable thing in the entire app that wasn't a styled `<button>`.
  It's a real button now, sized down (2px 8px padding, 10px mono) to fit the
  already-dense breakdown row rather than the app's default 6px/10px-at-11px,
  and reuses the teal-active convention the neighboring `.bd-toggle-btn`
  (Items to Craft's ⚒) already established.

**Verified**: `npm run typecheck` clean; 579/579 tests (3 new, reusing the
existing Core/Chamber "flagged item that is also a prerequisite" fixture
family with a Pipe/Pump pair tuned to trigger the forced condition —
confirms forcing kicks in exactly when expected, cascades correctly to a raw
material three levels down instead of stopping or self-referencing, and
stays off when the combined demand is either fully covered or not yet
touching the item's own target; one existing test updated for the new
have-only materials row). Live-verified under `xvfb-run` with the real game
items (Pump/Watertight Pipe, not a test fixture): flagging both, targeting 20
and 100, and setting Watertight Pipe's stock to 100 reproduces the exact
reported scenario — "Crafts Required" shows Watertight Pipe needed 140/have
100/toCraft 40, "Items & Materials Needed" cascades correctly to Copper Ore
(100×) and every other raw material rather than stalling or showing
"acquire 40× Watertight Pipe," and lists "Watertight Pipe 100×" as its own
have-only row. The forced button (both in the tree and the per-item ⚒)
verified genuinely disabled — clicking it does nothing — with the explanatory
tooltip, while Motor's ordinary (non-flagged) toggle in the same tree still
freely flips between "craft" and "acquire 20×" on click.

## Post-v2.0 refinements #65: uppercase the breakdown button, a per-building power toggle, and two Corp Requests OCR bugs

Four small, unrelated fixes requested in one round.

### Uppercase "break down"

The breakdown tree's `.bd-craft-toggle` button read lowercase "break down"
next to uppercase `CRAFT`/`ACQUIRE`/`COVERED BY STOCK` badges styled via
`text-transform: uppercase` in CSS rather than literal casing in the JSX.
Added the same `text-transform: uppercase; letter-spacing: 0.5px;` to
`.bd-craft-toggle` instead of hardcoding a new string, matching that
convention.

### Base Planner: per-building "Turn on" / "Turn off"

New requirement: a placed building can be switched off without deleting it,
so it stops contributing its power draw/generation and item production/
consumption rates to the base's totals, while remaining built (footprint,
one-time construction materials, and building counts are all unaffected —
switching a machine off doesn't un-build it). `PlacedBuilding` gained an
optional `poweredOn` field (`undefined` reads as on, so every existing
persisted layout needs no migration and *"all buildings on by default"*
falls out for free). `computeSummary`'s per-building `tally()` now takes an
`includePower` flag gated on `p.poweredOn !== false`, applied to the power
side only — footprint and materials tally unconditionally in the same loop.
`computeLayoutOutputRates`/`computeLayoutInputRates` skip a powered-off
building's recipe contribution entirely.

A "Turn on"/"Turn off" button (new `.power-toggle-btn`, the same
teal-when-active pill convention as `.layout-active-toggle`) appears in
`FloatToolbar` next to Rotate/Delete for any building that can actually
affect power or items (`def.power !== 0 || !!def.config`) — a pure
decoration/storage building with neither gets no toggle, since there's
nothing on it to switch off. `BulkToolbar` gets the same button scoped to
the multi-selected buildings that qualify, reading "Turn on/off N" and
acting on all of them at once (tri-state resolved as "all on" -> turn off,
anything else -> turn on, matching a standard select-all checkbox). A
powered-off building also renders at 45% opacity on the grid and its
tooltip shows `[OFF]` instead of a power figure, so the state is visible
without opening the toolbar.

**Verified**: `npm run typecheck` clean; 583/583 tests (4 new —
`poweredOn: false` excluded from power totals but not footprint/materials/
counts, `poweredOn` undefined behaves as on, and one exclusion test each
for output/input rates). Live-verified under `xvfb-run`: toggling a single
selected Solar Plant off via `FloatToolbar` removes it from the Power
Breakdown panel and drops available power by exactly its own contribution,
toggling back on restores it, and Materials Required/Building Counts never
move; a 2-building multi-select bulk toggle via `BulkToolbar` does the same
for both at once, with a third, unselected building's own contribution
staying untouched throughout.

### Crafting Calculator: "Add to crafting plan" as a real button

`ItemCard`'s flag control was a bare `<input type=checkbox>` + `<label>` —
the app's established convention (`.assigned-machines-toggle`,
`.layout-active-toggle`) is a real `<button>` pill, teal-bordered when
active. Replaced with a `.flag-toggle` button reading "Add to crafting
plan" / "✓ Added to crafting plan". Live-verified: clicking flags the item
(`card` gains its `flagged` class, the Crafting Plan panel picks it up)
exactly as the old checkbox did.

### Corp Requests import: two OCR bugs

**Bug 1 — preview showed the whole uploaded image, not the crop OCR
actually read.** `cropForRegion` only crops pixels when the uploaded
image's exact resolution matches a calibrated entry (today: one, at
5120x1440) and, even then, the cropped bytes were discarded the moment OCR
finished — the renderer's thumbnail was always built from the raw
`File` object via `URL.createObjectURL`, structurally unable to reflect
what got cropped. Fixed in two parts: `cropForRegion` now always re-encodes
through Jimp and returns real PNG bytes whether or not a rect actually
matched (previously it returned the *original* bytes verbatim when
uncalibrated), and `OcrResult` gained an optional `croppedImage` field — a
`data:image/png;base64,...` string — populated whenever a `region` was
passed to `recognizeText`/`recognizeBatch`. `ImportRequestsModal` prefers
`entry.croppedImage` over the raw uploaded blob URL for each draft's
preview, falling back to the blob URL only if a build somehow doesn't
return one.

**Bug 2 — only one entry imported per multi-card screenshot.**
`splitIntoCardBlocks` delimited cards on the "Accept Request" button's OCR
text — present only on a *ready-to-accept* card. A screenshot with even one
in-progress or already-claimed card among several stacked ones has fewer
button-markers than cards, so that card's title/rewards/items silently
merged into whichever neighbor's block still had a marker: `parseCardText`
takes only line 0 as the title and starts scanning for item rows *after
the last* "Rewards" line it finds, so an earlier card's own items were
dropped and its rewards overwritten by the following card's. Every card's
title line is reliably followed by its own "Level N" line regardless of
the card's state, so `splitIntoCardBlocks` now anchors each block on that
pattern instead — resolution/state-independent, unlike the button text.

**Verified**: `npm run typecheck` clean; 584/584 tests (one new
`ocrRegions.test.ts` description tightened for the always-re-encode
behavior, one new `importParsing.test.ts` regression reproducing the exact
bug — a two-card block where only the second has "Accept Request" — now
splitting and parsing both cards' fields correctly). Live end-to-end
verification (not just the unit fixture) via a synthetic two-card PNG run
through the real Tesseract pipeline in the built app: "2 cards found — OCR
confidence 93%", both drafts' titles/levels/rewards/items extracted
correctly, and both thumbnails confirmed rendering from a
`data:image/png;base64,...` source rather than a `blob:` URL.

## Post-v2.0 refinements #66: the Overlay tool cut to a v3 branch

The screen-capture Overlay/OCR tool (roadmap Item 6, plus two later polish
passes) needs a significant amount more work before it's genuinely useful —
proper inventory-management tooling, not just a raw OCR dump — and that's a
whole separate effort ("V3 — Overlay & Farming"), not a v2.0 refinement. To
finish v2.0 cleanly rather than carry a half-finished stretch goal, the
feature was preserved on a new `v3-overlay-farming` branch (cut from
`v2.0-dev` at the last checkpoint, with Overlay fully intact) and removed
entirely from `v2.0-dev`.

### What came out

- `src/renderer/src/features/overlay/` (the whole directory: types, store,
  capture.ts, inventoryParsing.ts + its 13 tests, overlay.css,
  `OverlayWindow.tsx`) and `src/main/overlay.ts` (the second `BrowserWindow`,
  `desktopCapturer`/`globalShortcut` IPC handlers, click-through toggle) —
  deleted outright.
- `App.tsx`'s Overlay toggle button and its `isVisible`/`setVisible` wiring;
  `main.tsx`'s `?overlay=1` routing branch that chose between `<App>` and
  `<OverlayWindow>`; `src/main/index.ts`'s overlay IPC registration,
  `restoreOverlayIfEnabled()` call, and the `globalShortcut` import/cleanup
  that existed solely for the click-through hotkey.
- `overlay`/`overlayWindow` removed from `STORE_FILES` (src/main/store.ts)
  and `BACKED_UP_STORES` (backup.ts) — the latter's doc comment simplified
  since `windowState` is now the only excluded store, not two.
  `overlayInventoryPanel` removed from `OcrRegion`'s union and its
  resolution-independent right-quarter crop branch in `ocrRegions.ts`
  (`corpRequestsPanel`'s calibrated crop is untouched — a different,
  unrelated OCR consumer). `OverlayApi`/`CaptureSource` removed from the
  preload surface (`window.overlay` no longer exists).
- `allKnownItemNames()` (`data/itemInfo.ts`) deleted — it turned out to have
  no caller left anywhere in the tree once Overlay's `inventoryParsing.ts`
  (its only consumer) was gone.
- Cosmetic: a handful of doc comments that used Overlay as an example
  consumer (`ocr.ts`, `App.css`) reworded; `README.md`'s roadmap blurb
  trimmed.

Not touched, confirmed unrelated despite the name: Base Planner's
`overlayCounts`/`OverlayCounters.tsx` (small non-grid-snapped support-item
counters — a completely different, older concept sharing only a word), and
the generic `.prompt-dialog-overlay`/`.dialog-host-overlay` modal-backdrop
CSS convention used across `DialogHost`, `SettingsDialog`, `BlueprintManager`,
`PermitManager`, etc.

**Verified**: `npm run typecheck` clean; 570/570 tests (down from 584 —
exactly the 14 removed: 13 `inventoryParsing.test.ts` cases plus one
`overlayInventoryPanel` crop test; two remaining tests in `backup.test.ts`
adjusted to stop referencing the now-nonexistent `overlay`/`overlayWindow`
store names while preserving what they actually check). `npm run build`
succeeds with a smaller bundle. Live-verified under `xvfb-run`: the nav bar
shows no Overlay button (Permits/Blueprints/Settings sit flush together
where it used to be), zero console/page errors clicking through all four
tabs, confirming nothing was left importing a deleted module.

## Post-v2.0 refinements #67: Ship Planner's Crafting Plan button sends parts, not flattened materials

Bug report: the Ship Planner's "Crafting Plan" button sent `materialsNeeded`
— the build's raw-input materials, flattened one level down from every
equipped part and patch — to the Crafting Calculator. That's the wrong
altitude: the parts and patches themselves are the actual craft targets:
you build "3× Cart Pusher Thruster", not "15× Support Hardware" directly.
Sending the flattened materials threw away that information and produced a
plan that couldn't tell the difference between "needs 3 thrusters" and
"needs whatever raw stuff 3 thrusters happen to cost."

### The fix

`computeShipTotals` (shipLogic.ts) gained a new `craftItemsNeeded: Record<string,
number>` alongside the existing `materialsNeeded` — itemName -> qty, one
entry per equipped part (keyed by `resolved.itemName`, summed across every
allocation regardless of patch loadout, since patches don't change which
base part you craft) and one entry per applied patch (keyed by
`patch.itemName`, scaled by that allocation's effective qty — a patch is
its own craftable consumable item, not a variant of the part it's
installed on). Built in the same loop that already walks every part/patch
for `materialsNeeded`, so the two can never disagree about which parts and
patches were actually in the build.

`handoff.ts`'s `useSendToCraftingPlan` now sends `craftItemsNeeded` instead
of `materialsNeeded`, and the generated plan's name suffix changed from
"— materials" to "— parts" to match. No changes needed on the receiving
side — `importPlanFromMaterials` (craftingCalculator/store.ts) already
flags any name it recognizes in `ITEMS` and enables its breakdown, which
ship parts and patches both are (the same crafting database backs both
tools), so the Crafting Calculator's own breakdown tree now does the
flattening — revealing exactly which raw materials are needed, the same
way it already does for any other flagged item.

**Verified**: `npm run typecheck` clean; 570/570 tests (3 new —
`craftItemsNeeded` asserted alongside the existing `materialsNeeded`
checks for the "aggregates across every part" and "empty build" cases, plus
a patch-specific case confirming a patch appears as its own craft item
scaled by allocation qty while the base part's qty is unaffected by the
patch). Live-verified under `xvfb-run` with real catalog data: added 3×
"Cart Pusher" Thruster + 1× Small Fuel Generator, clicked Crafting Plan, and
the Crafting Calculator opened a plan named "Ship Loadout 1 — parts" with
"Items to Craft (2)" listing exactly those two parts at their real target
quantities (3 and 1) — not a materials list — with the breakdown tree
underneath correctly cascading down to raw materials (Iron Ore, Aluminum
Ore, a-Carbon, ...) on its own.

## Post-v2.0 refinements #68: an alphabetization pass across every planner table, and a Corp Requests manage-list redesign

Ten tables/menus across all four tools were sorted by something other than
name (quantity, value, category, or nothing at all), making a specific
item's row hard to find at a glance. All ten now sort alphabetically
(`localeCompare` with `sensitivity: 'base'` — case- and diacritic-insensitive,
so "a-Carbon"/"c-Crystal Matrix"/"h-Crystal Matrix" interleave correctly with
uppercase-starting names instead of a plain `.sort()`'s UTF-16 code-unit
order shoving every lowercase-starting name to the bottom):

- **Ship Planner**: Build Cost materials table (was insertion order);
  Patch Loadout menu's per-part patch list (was family-then-tier grouped,
  with no visible family headers to justify the grouping — now one flat
  alphabetical list, family-then-tier kept only as the tiebreak for same-name
  tiers like "Overload I/II/III").
- **Crafting Calculator**: Items to Craft (was `ITEMS` object insertion
  order — arbitrary, unrelated to anything the player set), Crafts Required
  and Items & Materials Needed (both were grouped by category then name —
  `byCategoryThenName`, now dead code, removed from dataAccess.ts along with
  its only other caller, `categoryOf`). The breakdown tree's top-level roots
  (`combinedTrees`) were the one real **bug**, not just a preference: a bare
  `Object.keys(combinedDemand).sort()` with no comparator sorts by UTF-16
  code unit, so any real item name starting with a lowercase letter (the
  user's own examples: "c-Crystal Matrix", "h-Crystal Matrix") sorted after
  every uppercase-starting name instead of near where it alphabetically
  belongs — fixed with the same `localeCompare` comparator as everywhere
  else in this round.
- **Base Planner**: Combined Output across active bases (was made/hr
  descending); Materials Required (was qty descending); Production Rates
  keeps its existing positive/neutral/negative grouping (a genuinely useful
  signal — surplus vs. shortfall) but now sorts alphabetically *within* each
  group instead of by net magnitude.
- **Corp Requests**: Manage Requests keeps its existing Weekly/Repeatable
  grouping, alphabetical by title within each.

### Corp Requests: Manage Requests row redesign

Separately reported: request titles were frequently illegible because the
row's title and its Active/Inactive/Imported/Edited status tags shared one
horizontal line with the action buttons, squeezing whatever width was left
for the title. Fixed by removing the three status tags entirely (the
Activate/Deactivate button's own label already conveys active state; a
removed request obviously can't be un-removed, and "Edited" wasn't worth a
dedicated tag once the others were gone) and moving Edit/Remove/Activate to
their own row below the title — `modal-row-top`/`modal-row-info` collapsed
into a single `modal-row-title-row` (dot + title, full width, no
`justify-content: space-between` competing with the actions anymore) and the
now-dead `.modal-row-status*` CSS removed.

**Verified**: `npm run typecheck` clean; 572/572 tests (2 new — `itemRows`
sorted alphabetically instead of by `ITEMS` insertion order, and
`combinedTrees` sorted case-insensitively via a fixture item whose recipe
needs both `a-Alloy` and `Zeta`, proving `a-Alloy` sorts first rather than
after every uppercase name; one existing test's expected `materialRows`
order updated for the category→pure-alphabetical change, `Copper Ore` now
before `Pipe`). Live-verified under `xvfb-run` across all four tools: Ship
Planner's Build Cost table alphabetical (Hall Alternator → Wire) and its
Patch Loadout menu correctly interleaving two families by name (Battery
Patch: Overload I/II/III before Module Patch: System I/II/III since B < M);
Crafting Calculator's Items to Craft, Crafts Required, and Items & Materials
Needed all alphabetical, the last one's `a-Carbon` row confirmed sorting
before `Aluminum Ore`; Base Planner's Materials Required alphabetical and
Production Rates showing the positive-net row ("Anvil" Cockpit) before the
alphabetically-sorted negative-net rows (Concrete, Stainless Plate,
Structural Beam, Support Hardware, Titanium Part Casing); Corp Requests'
Manage Requests modal screenshot confirming legible full-width titles, zero
status tags, and both Weekly/Repeatable sections alphabetical.

## Post-v2.0 refinements #69: Base Planner's bulk toolbar dead zone, and recipe bulk-edit for every recipe-capable building

Two reports against the multi-select workflow. First: shift/ctrl-clicking a
*single* building landed nowhere — `FloatToolbar` only renders for a
plain-click `selectedId`, and `onToggleMultiSelect` explicitly clears that
state when adding to `multiSelectIds`, while `BulkToolbar.tsx` had its own
hardcoded `if (items.length < 2) return null`. A one-building multi-selection
satisfied neither toolbar's render condition — a genuine dead end, not a
styling gap. Fixed by dropping the guard to `< 1`.

Second: bulk recipe editing only ever worked for Smelters in practice,
because the toolbar's recipe control was written against the `variant`
config shape specifically. Added a second branch alongside it, gated on
`uniformDef?.config?.type === 'recipe'` — `uniformDef` was already computed
as `keys.size === 1 ? BMAP[items[0].key] : null` for the Smelter case, so
reusing it for the recipe case comes with the "uniform type" restriction for
free: a mixed selection, or a selection of a type with no recipe (e.g.
Warehouse), gets no recipe control at all, exactly as asked, rather than one
that would silently no-op or write to the wrong buildings. The control
itself opens the same `RecipePickerModal` `FloatToolbar` already uses for a
single selection, wired to `bulkUpdateSettings(Array.from(multiSelectIds), {
[field]: key })` so every selected building gets the same recipe key in one
write.

**Verified**: `npm run typecheck` clean; 572/572 tests unaffected (no test
coverage gap — this is UI wiring over already-tested `bulkUpdateSettings`/
`recipeOptionsForMachine`). Live-verified under `xvfb-run`: shift-clicking
one Assembler now shows the bulk toolbar immediately; adding a second
Assembler shows a "choose a recipe" button; picking a recipe from the modal
resolves the same non-"mixed" recipe name for both; adding a Warehouse
(different type, no recipe) to the selection removes the recipe button
entirely.

## Post-v2.0 refinements #70: Power Generator/Cockpit heat is operational, not a gated auto-heater — generators finally overheat a ship

The user's exported build (`Speed Daemon - Prototype`, 8× Small Fuel
Generator, Temperate, 0 heat dissipation) reported Heat Generated correctly
rising to 9,600MW, but Heat Change/sec, Temperature Change/sec, and Time to
Overheat all sat inert at 0/0/Never — contradicting their direct in-game
testing, which they confirmed overheats "even at rest," not just in hot
environments.

**Root cause.** `refinements #47-50` (several rounds ago) drew a real,
bytecode-trace-confirmed conclusion: the CDB `HeatGeneration` attribute only
feeds `heatStep()`'s control term's *warming* branch — it can prevent a ship
drifting below ambient, but can never push heat up, by design, since it
models auto-activating cold-weather heaters. That conclusion is still
correct for the `Heat Module` category (`Boiler Heater`/`Electric Heater` —
literally named heaters). The bug is that `Power Generator` and `Cockpit`
also carry the same `HeatGeneration` attribute in the CDB (confirmed in
`shipParts.json` — e.g. Small Fuel Generator's `heatGeneration: 1200`), and
this planner routed all three categories through the identical gated
pathway. In Temperate specifically, the sim's neutral starting point (0
internal) exactly equals Temperate's own equilibrium, so the control term
never engages at all regardless of how much `heatGeneration` is fitted —
generators were mathematically inert in that one environment, matching the
exact symptom reported.

**Fix, scoped by category rather than reworking the confirmed trace.** Added
`OPERATIONAL_HEAT_CATEGORIES` (`Power Generator`, `Cockpit`) in
`shipLogic.ts`: `accumulateStatsGroup` now also mirrors those two
categories' `heatGeneration` into a new `raw.operationalHeatGeneration`
subtotal, alongside the unchanged full sum in `raw.heatGeneration` (the
display total is untouched). `computeShipTotals` subtracts that subtotal
back out before feeding the sim, so only the genuine `Heat Module` slice
still goes through the gated `heatGeneration` param — the Power
Generator/Cockpit slice goes through a new `operationalHeat` param instead.
`shipFormulas.ts`'s `heatStep()` gained a new Term C: `operationalHeat * dt`,
added unconditionally into the per-tick pool every step, with no gating and
(matching the confirmed "never efficiency-scaled" rule for this same CDB
attribute) no System Efficiency scaling either — the safest reading given
there's no bytecode evidence either way for this specific case.

**Verified**: `npm run typecheck` clean; 579/579 tests (7 new — 4 in
`shipFormulas.test.ts` covering `operationalHeat` unconditionally warming at
Temperate's own equilibrium where the old `heatGeneration` path stayed
inert, no System Efficiency scaling, additive stacking with active-tool
heat, and radiators still cooling normally against it; 3 in
`shipLogic.test.ts` covering the category split itself, a Power-Generator-
only build actually overheating at Temperate, and a Heat-Module-only build
under the same conditions staying inert exactly as before). Live-verified
under `xvfb-run` by importing the user's real exported build: Ship
Temperature **23.3°C → 1029.1°C**, Heat Change/sec **0 → 9,350**,
Temperature Change/sec **0 → +14.63°C/s**, Time to Overheat **Never → 5.2s**,
Time to Critical Heat **Never → 16.2s** — matching their report that the
ship overheats extremely quickly with the generators running.

## Post-v2.0 refinements #71: Xenic Farm's bulk toolbar, and the real root cause behind #70's heat fix

Two new reports. First: Xenic Farm's Lighting/Temperature settings (its
`options`-type config, a set of additive power deltas) had no bulk-edit
control — `BulkToolbar.tsx` only ever branched on `variant`/`recipe` config
types. Added an `optionsSelect` block mirroring `FloatToolbar.tsx`'s existing
per-field `<select>` rendering, gated by the same `uniformDef` (all-selected-
buildings-share-one-key) rule the other two blocks already use, with a
"— mixed —" placeholder when the selection's current values differ.

Second: "I don't see the 'Heat Absorber' patches as being available for any
module... at least the fuel generators and mining lasers." Investigating
this turned up the real root cause behind **#70's** fix, which had shipped
one round earlier with the right qualitative outcome but the wrong
mechanism. A copy of the game's actual `data.cdb.json` (left over from an
earlier session's investigation, found under scratchpad) made it possible to
check directly rather than infer:

- **Heat Absorber's real compatibility rule**, read straight from the
  patch's own `mustHaveAnyOf`: any item carrying `BoosterHeatGeneration`, or
  `ActiveHeatGeneration` under any skill. Cross-checked against every item in
  the export, 18 qualify; this catalog only had the family tagged on one of
  them (LR "Speedster" Booster). Added `HeatAbsorber` to `patchFamilies` for
  the 10 remaining ones that also have real `PatchSlots` — 3 Power
  Generators (Small/Large Fuel Generator, LR Nitrogenerator) and 7 Mining
  Lasers. (6 more items — Anvil Cockpit and 5 Engines — qualify by the same
  rule but carry 0 `PatchSlots` in the CDB, so correctly stay untagged:
  there's nowhere to fit the patch regardless of family.)
- **The generators' heat itself was mistagged.** Checking why generators
  don't carry `HeatAbsorber` led to checking *how* their heat is modeled at
  all — and the CDB shows Small/Large Fuel Generator and LR Nitrogenerator's
  heat output sitting inside a named skill (`FuelGenerator`/`Nitrogenerator`)
  as `ActiveHeatGeneration`, the exact mechanism Mining Lasers already use —
  not the flat, gated `HeatGeneration` attribute `shipParts.json` had them
  tagged with. "Anvil" Cockpit turned out mistagged the same way
  (`ActiveHeatGeneration` under `OnBoardSmelter`). **#70's `operationalHeat`
  Term C was therefore the wrong fix** — a plausible-looking new sim term
  invented to route around a data error, when the honest fix was correcting
  the data to use the sim's existing, already-bytecode-verified Term B.
  Reverted Term C entirely (`ShipHeatParams.operationalHeat`, `shipLogic.ts`'s
  `OPERATIONAL_HEAT_CATEGORIES`) and retagged the 4 items'
  `heatGeneration` stat to `activeHeatGeneration` in `shipParts.json`
  instead. Cocoon Cockpit and both Heat Module heaters were checked the same
  way and confirmed genuinely flat `HeatGeneration` in the CDB (matching
  their real names — "Boiler Heater"/"Electric Heater" — and Cocoon's own
  `Radiator`/`Heater` tags) — their gated auto-heater behavior is unchanged
  and correct.

**Verified**: `npm run typecheck` clean; 577/577 tests (the operational-heat
tests from #70 replaced with tests against the corrected data path — a
Power-Generator-only build still overheats at Temperate via the existing
Term B, a Heat-Module-only build still doesn't; `patchLogic.test.ts` gained
direct checks that every retagged Power Generator and every Mining Laser now
returns a `HeatAbsorber` patch from `compatiblePatchesForKey`). Live-verified
under `xvfb-run`: two Xenic Farms multi-selected show both Lighting and
Temperature bulk selects, bulk-setting Lighting to UV lands on both tiles
independently (confirmed by re-selecting one alone afterward); Small Fuel
Generator's and Simple Mining Laser's patch panels both now offer a Heat
Absorber group. Re-imported the user's real build from #70 to confirm the
data-level fix still reproduces rapid overheating — Ship Temperature
**893.6°C**, Time to Overheat **5.7s**, Time to Critical Heat **19.8s**,
different exact numbers than #70's Term C (now correctly efficiency-scaled
through Term B) but the same dramatic result.

## Post-v2.0 refinements #72: Heat Absorber had no effect at all, and a full patch-family/effect audit against the CDB

Two reports. First, a request to double-check the other 9 non-Weapon patch
families for the same kind of gap #71 found in HeatAbsorber. Second, a
concrete symptom: Heat Absorber's own panel correctly showed "-15/-30/-60%",
but nothing in the sim moved — a Small Fuel Generator with Heat Absorber III
should drop from 1200 to 480 MW and didn't.

**The effect bug.** Checked `data.cdb.json` directly again: each Heat
Absorber tier has three real effects — a display-only
`FakeAllActiveHeatGeneration` mirror, `BoosterHeatGeneration`, and
`ActiveHeatGeneration` under `AnySkill`. `patches.json` only ever mapped the
first two — the display mirror to `statKey: null` (correctly inert, that's
its role) and `BoosterHeatGeneration` to `boostHeatGeneration` (correct) —
but the third, the one that actually reduces a generator or mining laser's
own heat output, was never added at all. Fixed by replacing the null entry
with `activeHeatGeneration` at the same percentage on all three tiers
(`heatabsorber__module-patch-heat-absorber-{i,ii,iii}`) — the display mirror
was genuinely redundant once the real effect exists, so nothing was lost
dropping it.

**The family audit.** Built a script cross-referencing every patch family's
real `mustHaveAnyOf` compatibility rule (read from each family's own patch
entry in the CDB — 10 rules total, Weapon excluded since those patches are
already filtered out everywhere as unimplemented) against every ship part's
actual attributes/skills, restricted to parts with real `PatchSlots` (a
0-slot part can't carry any patch regardless of family, so isn't a gap).
Found exactly one more: **Simple Hose Pump** (`SystemRequirement` present,
`PowerUsage` under its `FluidGather` skill, 2 real patch slots) had no
`patchFamilies` at all — added `System`/`PowerEfficiency`. Every other item
across all 114 catalog entries already matches the CDB exactly; zero
over-tagged items either. A second pass diffed every remaining family's real
CDB effects against `patches.json`'s (System, PowerEfficiency, FuelEfficiency,
Battery, Laser, Generator, Radar, Shield) — all correct, no other
Heat-Absorber-style gaps. The FTL family's own null-statKey effects
(`ExplorationLevelReduction`, `FTOilConsumptionFactor`,
`FTLDamageAbsorption`) were re-checked too and confirmed genuinely
unmodeled mechanics (exploration/fuel/combat), matching `patchEffects.ts`'s
existing doc comment — not a second instance of the same bug.

**Verified**: `npm run typecheck` clean; 579/579 tests (2 new in
`patchLogic.test.ts`, run against the real catalog end to end rather than a
synthetic fixture since the whole point is confirming the shipped data:
Heat Absorber III cuts a Small Fuel Generator's `activeHeatGeneration` from
1200 to 480, and all three tiers apply their correct percentage to a Simple
Mining Laser). Live-verified under `xvfb-run`: Small Fuel Generator's Heat
Generated card reads **1,200 MW → 480 MW** after equipping Heat Absorber III
in the running app.

## Post-v2.0 refinements #73: confirming Auto-Fill actually uses Heat Absorber, and a docs cleanup

Two small items. First, a request to specifically check whether Auto-Fill
uses Heat Absorber given #72's fix — `shipOptimizer.ts` has exactly one
`computeShipTotals()` call site (`evaluate()`), used by every search path, so
there was no separate heat logic to have missed; Auto-Fill's only lever over
patches is `usePreferredPatches` (the "Use my preferred patches" checkbox,
on by default), which fits a part's `PatchLoadoutManager`-configured default
loadout to anything the search places that isn't hand-patched or locked.
Since `PatchLoadoutManager` reads the same `compatiblePatchesForKey` #71
fixed, Heat Absorber becoming selectable there for generators/lasers was
already the whole fix — nothing in `shipOptimizer.ts` itself needed to
change. Added a regression test in `shipOptimizer.test.ts` mirroring the
existing generator-patch test but for `activeHeatGeneration` specifically
(the exact stat #72's bug was in), which caught a real, useful fact about
`preferredPatches()`'s existing design while writing it: **locked parts are
excluded from preferred-patch fitting**, since a lock represents "the player
already decided this, patches included" — so the test sizes the heater
count via a constraint instead of locking it, the same way the original
generator-patch test does.

Second, removed the README's "Notes for contributors" section — sole
developer, no contributors to document.

**Verified**: `npm run typecheck` clean; 580/580 tests (1 new —
`activeHeatGeneration`-based heat sizes correctly under
`usePreferredPatches`, needing double the heaters once patched to hit the
same heat floor). Live-verified under `xvfb-run` end to end: set Small Fuel
Generator's preferred loadout to Heat Absorber III (now offered, and its row
correctly describes "Heat Generation: -60% · Boost Heat Generation: -60%"),
ran a real Auto-Fill search with a Power Generation (Generators) ≥ 300
constraint, confirmed it placed 2 Small Fuel Generators, applied the result,
and confirmed the placed generators carry Heat Absorber III automatically.

## Post-v2.0 refinements #74: README screenshots for Ship Planner, Permits, and Blueprints

Base Planner, Crafting Calculator, and Corp Requests each open their README
section with a screenshot before the description; Ship Planner and the
Permits/Blueprints section didn't. Captured all three live via a transient
Playwright Electron driver: Ship Planner with a real imported build ("Speed
Daemon - Prototype") for representative content, and the Permits and
Blueprint managers side by side in a `<table>` (matching the request to
place them together, since they're one combined README section covering two
menus). Saved to `docs/screenshots/` and embedded in `README.md`.

## Post-v2.0 refinements #75: Base Planner's Combined Output view gains an inputs table and collapsible sections

Three related asks: rename "Combined Output & Links" to "Combined
Production Rates & Links" (the view already showed both a per-link input
comparison inside "Feeds into" — the old name undersold what's there), add
a top-level combined-inputs table alongside the existing combined-outputs
one, and make both collapsible.

`layoutLogic.ts`'s `computeLayoutInputRates()` already existed (used only
inside each "Feeds into" link's own per-layout comparison) but
`computeCombinedSummary()` — the cross-layout aggregator behind the
top-level table — only ever summed `outputRates`. Added a matching
`inputRates: Record<string, number>` field, accumulated the same way
(`computeLayoutInputRates(layout.data)` summed across every active layout).
`CombinedOutputView.tsx` gained a second top-level section reading it, sorted
alphabetically via the same `localeCompare`/`sensitivity: 'base'` convention
the output table already used. Both the output and new input sections moved
from a plain `<div>` to `<details defaultOpen>`/`<summary>`, matching the
existing collapsible convention from Ship Planner's Added Parts/Build Cost
tables (`.plan-collapsible` / `summary.plan-section-label`) — reused the
existing `.combined-output-heading` class as the `<summary>` itself rather
than introducing a parallel style, adding only the `cursor: pointer`/
`list-style: revert` an interactive `<summary>` needs that a static heading
`<div>` didn't.

**Verified**: `npm run typecheck` clean; 580/580 tests (extended the
existing `computeCombinedSummary` tests to also assert `inputRates`, both
the populated case and the all-zero empty-layout-list case). Live-verified
under `xvfb-run`: placed an Assembler, gave it a recipe, marked the layout
active, opened "Combined Production Rates & Links" and confirmed the title
change, both tables rendering with correct alphabetically-sorted content,
and each `<details>` collapsing/expanding independently of the other.

## v2.1.0: three reported v2 issues, and reviving the dev-branch pattern

Per CLAUDE.md's own note that a future major/minor bump might warrant
reviving the `v2.0-dev`-style staging branch, started `v2.1.0` off `main`
and bumped `package.json`/`package-lock.json` to `2.1.0` so the version
visible in the app matches the branch before the next installer build.

Three fixes:

1. **Overclocked Hi-Pi Laser's patch slots.** Reported as showing 3 in the
   Ship Planner; `shipParts.json` already stored `patchSlots.value: 4`
   (`cdbVerified: true`, untouched since the part was first added) and
   nothing in `patchLogic.ts`/`AddedPartsList.tsx` caps it further — live
   verification under `xvfb-run` confirmed the Preferred Patch Loadout modal
   and the Ship Build patch panel both already read "0/4 slots" on this
   build. No code change; the report predates this session's data, or was
   checked against a stale installer.

2. **Cooling Laser wrongly offered Heat Absorber patches.** Every other
   Mining Laser generates heat and can take Heat Absorber to reduce it
   (#72's fix); the Cooling Laser already *reduces* heat
   (`activeHeatGeneration: -2500`) and, per direct in-game confirmation,
   the game itself rejects Heat Absorber there — an exception the CDB's
   general "carries ActiveHeatGeneration" rule (documented in
   `patchLogic.test.ts`) doesn't capture. Removed `"HeatAbsorber"` from its
   `patchFamilies` in `shipParts.json`, updated the `compatiblePatchesForKey`
   test to exclude Cooling Laser from the "every Mining Laser gets Heat
   Absorber" case and added a dedicated test asserting it's excluded.
   Live-verified: the Cooling Laser's row in Preferred Patch Loadout now
   lists only Laser/System/PowerEfficiency patches, while the Overclocked
   Mining Laser's row still lists Module Patch: Heat Absorber I.

3. **"Assigned machines only" only applied at the moment of syncing.**
   `syncMachineCountsFromActiveBases({ assignedMachinesOnly })` was only
   ever invoked from the "Sync from active bases" click handler, so flipping
   the toggle afterward did nothing until the player clicked Sync again.
   Requested behavior: sync once, then have the toggle itself switch the
   already-synced counts between "every machine of that type" and "only
   ones assigned a relevant recipe." Added a `hasSyncedFromBases` flag
   (`CraftingCalculatorView.tsx`) set the first time Sync is clicked, plus a
   `useEffect` keyed on `[assignedMachinesOnly, hasSyncedFromBases]` that
   silently re-runs the sync (no alert -- that stays exclusive to the
   explicit Sync click) whenever the toggle changes after that first sync.
   Before the first sync it's a no-op, matching the existing "nothing
   written into the plan yet" state.

   Live-verified under `xvfb-run` with two placed, active-base Assemblers,
   one assigned a recipe the flagged plan needs and one assigned an
   unrelated recipe: Sync with the toggle off read 2; turning the toggle on
   (without re-clicking Sync) switched the same row to 1; turning it back
   off switched it back to 2 -- all live, matching the requested behavior.

**Verified**: `npm run typecheck` clean; 581/581 tests (2 new in
`patchLogic.test.ts` for the Cooling Laser exception). Build succeeds; all
three behaviors live-verified end to end under `xvfb-run` as described
above.

## Post-v2.1.0 refinements #1: Preferred Patch Loadout menu sorted alphabetically

The Preferred Patch Loadout modal (`PatchLoadoutManager.tsx`) listed its
40 patch-slotted parts grouped by category first, then name within each
category -- requested as a flat alphabetical list instead, matching how
each part's own patch-options list already sorts (`PartRow`'s `options`
memo). Changed the `parts` memo's sort to `itemName.localeCompare` alone,
dropping the `category.localeCompare` tiebreak-turned-primary-key.

**Verified**: `npm run typecheck` clean; 581/581 tests. Live-verified under
`xvfb-run`: the modal now reads Advanced FTL Engine - Solo, Advanced FTL
Engine - Support, Barrier Shield, Battery Module, BESS Module, Boiler
Heater, Cargo Hold... -- crossing categories freely in alphabetical order
rather than grouping Battery/FTL Module/Shield/etc. separately.

## Post-v2.1.0 refinements #2: fixed a Windows-only ENOENT crash in the main-process JSON store

User report from a real Windows run of `npm run dev`: PowerShell kept
printing an unhandled `store:write` rejection --
`ENOENT: no such file or directory, rename '...crafting-plans.json.<pid>.tmp'
-> '...crafting-plans.json'`.

`writeStore()` (`src/main/store.ts`) writes atomically -- write to a temp
file, then `rename()` it over the target -- but the temp filename was built
from `process.pid` alone. Two `writeStore` calls for the *same* store within
the same run (zustand's `persist` middleware fires `store:write` on every
state change, and the renderer doesn't wait for one write to finish before
the next state change can trigger another) therefore raced on one shared
`.tmp` path: the first call's `rename()` consumed it, so the second call's
`rename()` failed with ENOENT trying to move a file that had already been
moved out from under it. Not data-corrupting (renames are atomic, so disk
always held one fully-written JSON) but a real crash-y unhandled rejection
on every collision, which quantity-field editing in the Crafting Calculator
makes easy to trigger.

Fixed by suffixing the temp filename with `randomUUID()` in addition to the
pid, so concurrent writes to the same store never share a temp path.

Added `src/main/__tests__/store.test.ts` (the first test file to mock
`electron` itself, via `vi.mock('electron', () => ({ app: { getPath: ...
} }))` pointed at a real `mkdtemp` directory) -- confirmed it reproduces the
exact ENOENT against the pre-fix code (`git stash` the fix, rerun, watch it
fail with the identical error message from the bug report) before
confirming it passes clean with the fix restored.

**Verified**: `npm run typecheck` clean; 583/583 tests (2 new, including a
concurrent-write race regression test that reproduced the reported crash
against the pre-fix code). Build succeeds.

## Post-v2.1.0 refinements #3: Agility's -13 was a mis-record — the real bug was the rounding rule, not a missing formula term

A second real-ship reading disagreed with the planner: same ship structure
and engines as the original Agility calibration ship, only System Efficiency
differing (30.6% vs 66.6%), and the planner's -17 didn't match the real
-16. Every other Engine-section stat on that build matched exactly (Max
Speed, Maneuverability, Acceleration Time, power draws), ruling out a wired-
wrong input — and a grid search over `combatSpeedFactor`/`combatSpeedPower`
against the original calibration ship's precise disassembly target
(-12.787309) found no viable alternative to the shipped (0.3, 0.6): every
other pair in a 0.1-1.0 sweep missed by orders of magnitude more. The
formula and constants were provably correct. Handed the discrepancy to a
fresh datamining session with the exact numbers for both ships.

**The answer: the game doesn't round Agility to nearest.** It uses
`ui.comp.$Attribute.smartRound` — ceiling below 1, floor at/above 1, not
`Math.round` — confirmed from bytecode disassembly of a live build
(2026-07-29). Agility is routinely negative, always under 1, so its display
rule collapses to a plain ceiling: -12.787309 shows as **-12**, not the -13
`Math.round` gives and not the -13 the *original* investigation recorded as
the "real" in-game reading. That original -13 was itself a mis-record —
the sole evidence for a missing formula term, and what drove the entire
`ignoredWeight`/`AgilityIgnoreWeightThroughEngineForce` investigation two
rounds ago. Re-verified on the new build: that attribute is still carried by
zero items in the CDB (one occurrence total — its own definition row), so
`ignoredWeight = 0` stands; nothing was ever missing from the formula, only
the final display step was wrong. Three independent real readings now
confirm `smartRound` (all correctly ceiling'd, none matching `Math.round`):
the original ship (-12.787309 → -12), "The Floater" (-16.782606 → -16), and
a third ship at 65.9% efficiency (-12.861437 → -12).

Added `smartRound()` to `shipFormulas.ts`, applied it in place of
`Math.round()` for Agility's display in `ShipTotalsPanel.tsx`. Fixed every
doc comment and test that baked in the old -13 reading (`shipFormulas.ts`'s
`mediumTopSpeed()`/`agility()` comments, `shipFormulas.test.ts`'s golden
tests) rather than leaving the corrected code sitting next to stale
commentary that would mislead the next person to touch this file.

**Scope decision — the datamining session's CSV-driven suggestion.** The
handover recommends reading `ui_display/attribute_display.csv`'s
`format_branch` column to decide which of the game's 236 attributes need
`smartRound` (68 of them do, including System Efficiency and Temperature),
rather than hardcoding a list, so a future game patch changing an
attribute's flags can't silently desync the planner. Not adopted: this repo
has no copy of that CSV (game data lives on the datamining machine, not
here), and this planner surfaces only a double-digit handful of the game's
236 attributes in the first place — standing up a new data-ingestion pipeline
to drive formatting for ~230 attributes nothing here displays is exactly the
kind of premature generalization this codebase avoids elsewhere. `smartRound`
is applied only where a real discrepancy was confirmed (Agility). **Left
open, not fixed here**: the same handover gives a verified data point showing
System Efficiency also needs this treatment (65.8527% displays "65%" in
game, floored — this planner currently shows `65.9%` at 1 decimal place, a
different but related display convention gap) — a real, separate finding,
just not the one reported, and not touched without it being asked for.

**Verified**: `npm run typecheck` clean; 587/587 tests (4 new: two updated
Agility goldens reflecting the corrected -12 reading, a dedicated
`smartRound` suite covering all three real ship readings plus the ceiling/
floor boundary and float-noise-at-exact-integers cases). Live-verified under
`xvfb-run`: imported the exact reported "The Floater" build via the Ship
Planner's Import button and confirmed the Engine section now reads
**Agility -16** (previously -17), with every other stat unchanged.

## Post-v2.1.0 refinements #4: System Efficiency floored like Agility; Maneuverability's display rule still genuinely unresolved

**System Efficiency**, fixed: same `smartRound` gap as Agility, and this one
came with the datamining handover's own worked example rather than needing
independent verification — 65.8527% displays "65%" in game (floored, no
decimal), while this planner showed "65.9%". `ShipTotalsPanel.tsx` now
reads `smartRound(t.systemEfficiency * 100)` instead of `.toFixed(1)`.
Live-verified against "The Floater": 30.64% now shows **"30%"**, matching.

**Maneuverability, investigated and deliberately left untouched.** The user
noticed the same build shows Maneuverability as a bare **"38"** in game,
against this planner's "37.95". That doesn't fit either rounding rule
already confirmed: `smartRound(37.9549)` is **37** (the floor branch, since
37.95 >= 1) — one different from the observed 38 — and only a plain
`Math.round` produces 38. That's a real contradiction worth naming
precisely, not smoothing over: the existing golden test
(`shipFormulas.test.ts`, steeringStrength 184/weight 2908.8) is built on a
*different* real reading — a player manually reporting "32.8 in-game",
genuinely non-integer — for a different ship. Two live readings that
disagree on whether this stat even displays a decimal at all means at least
one of "32.8" or "38" is imprecise, exactly the same failure mode that
produced Agility's original mis-recorded "-13". Guessing which one is
right and coding to it would risk repeating that mistake instead of
learning from it. Not changed pending a real check of Maneuverability's own
`attribute_display.csv` `format_branch` row.

**Broader question raised**: are there other display-convention gaps
between this planner and the game beyond the three found so far (Agility,
System Efficiency, Maneuverability)? All three were found ad hoc — one from
a user-noticed discrepancy, one from the datamining handover's own aside,
one from a second user-noticed discrepancy raised in the same conversation
as this entry. Three-for-three real hits out of a handful of stats actually
spot-checked is a meaningfully high rate, and the systematic answer already
exists in the datamined files (`ui_display/attribute_display.csv`'s
`format_branch`/`displayScale`/etc. columns, per the original handover's own
"Data files the app should consume" table) — this repo just doesn't have a
copy of it. Rather than keep finding these one ad hoc report at a time, or
standing up a full CSV-ingestion pipeline for a file with 236 rows when this
planner surfaces a few dozen, the pragmatic middle ground is a targeted
follow-up: hand the datamining session the full list of stats this planner
actually displays (extracted directly from `ShipTotalsPanel.tsx`'s `<Stat>`
labels) and ask for each one's `format_branch`/`displayScale`/rounding rule
as literal data, once, rather than importing the file. Not yet sent —
offered to the user as the next step.

**Verified**: `npm run typecheck` clean; 587/587 tests (no test changes this
round — System Efficiency's fix reuses the already-tested `smartRound()`;
Maneuverability's display was investigated, not changed, so nothing to
pin). Build succeeds. Live-verified under `xvfb-run` against the same
imported "The Floater" build used in the previous entry.

## Post-v2.1.0 refinements #5: the full display-format audit lands — a second real display rule (`Const.fmt`/`roundFloat`), Maneuverability resolved, ~15 stats corrected

Sent the previous entry's proposed follow-up: handed the datamining session
every stat this planner displays and asked for each one's real
`attribute_display.csv` `format_branch`, rather than continuing to find
these one report at a time.

**Maneuverability resolved — both prior readings were right, there was
never a contradiction.** Its `format_branch` is `Const.fmt(precision 3)`,
not `smartRound`. That branch was previously flagged "not decompiled" in
this codebase's own history; the datamining session decompiled it this
round (`$Const.roundFloat`, findex 513): it picks a decimal count from the
*value's own magnitude* (2dp under 1 or at/above 100, 1dp roughly in the
10-99.9 range) rather than a fixed count. The two live readings that looked
contradictory — "32.8" for one ship, "38" for another — are both exactly
what this one rule predicts at each ship's own magnitude (32.84 -> 1dp ->
32.8; 37.9549 -> 2dp -> 38.0, which reads as a bare "38" only if the
game drops the trailing zero some other display step wasn't decompiled far
enough to see). `smartRound(37.9549)` is 37 — genuinely the wrong rule for
this stat, not just imprecise.

Added `roundFloat()`/`constFmt()` to `shipFormulas.ts`, decompiled verbatim.
Verified against **ten** independently-computed real values spanning 0.0125
to 321,000 before touching any display code — all ten matched exactly (see
`shipFormulas.test.ts`).

**Applied `constFmt` to every stat with an unambiguous attribute match and
either a concrete predicted-vs-shown example or an unambiguous name match**:
Integrity, Solid/Fluid Storage, Heat Dissipated, Boost Heat/sec, Engine
Dissipation, Engine/Boosted power draw, Regen (not Shield, see below), Max
Charge Speed, Theoretical Efficiency, Self-Discharge, Weight, Force,
Thrust/Boost (raw, all four figures), Speed/Boosted, Maneuverability,
Acceleration Time. Applied `smartRound` (the same rule already confirmed for
Agility/System Efficiency) to Ship Temperature, whose CSV row match was
unambiguous and unflagged.

**Deliberately left unchanged — genuinely uncertain, not just unaudited**:
- Ship Points, Module Slots: the audit's own attribute matches for these
  (`SystemMalusForShipPoints`, `PatchSlots`) are conceptually wrong on their
  face — one is a single input to a composite score, not the score; the
  other is a ship-part patch-slot stat with nothing to do with module slot
  capacity. Both already display as plain integers via their own formula
  (`Math.floor` baked into `shipPoints()`; effectiveHull-style whole sums),
  so there's nothing to fix even if a real mapping existed.
- Heat Generated: two real, distinct attributes (`HeatGeneration`,
  `ActiveHeatGeneration`) plausibly match, with different activation
  semantics — the audit flagged this ambiguity explicitly rather than
  picking one.
- Generators, Solar, Mining Lasers, Other Modules, Shield (its own half of
  "Shield / Regen"), Total Usage, Time until Empty, Net Heat, Heat
  Change/sec, Temperature Change/sec, all four Time-to-* stats: either
  confirmed planner-only breakdowns with no distinct game attribute at all
  (Solar is an arbitrary split of one total; Mining Lasers/Other Modules
  both resolve to the same generic `PowerUsage` the audit says the game
  likely doesn't display split out this way either), or flagged outright
  "⚠️ uncertain match" (Shield -> `ShieldMaxCharge`).
- The audit's own worked example for Acceleration Time (1.102893 -> "1.1")
  uses `accelFactor`'s value, not `accelerationTime`'s — a mismatch this
  entry didn't inherit; `constFmt` was still applied (the underlying rule,
  not that specific number, is what's confirmed), using this planner's own
  `accelerationTime` value instead.
- The trailing ".0" `constFmt` appends to a whole-number result (matching
  Force's own confirmed "5000 -> 5,000.0" example) is applied uniformly, but
  the audit is explicit that whether the game's own text rendering actually
  keeps that trailing zero for Maneuverability's "38" case specifically is
  unconfirmed — flagged in that `<Stat>`'s own doc comment as the one loose
  end left, worth a glance next time a screenshot is in hand.
- This app's existing thousands-separator convention (comma, via the
  shared `fmt()` helper `constFmt()` also uses) doesn't match the game's own
  (space-separated, visible in every screenshot this investigation used) —
  a real, separate cosmetic difference, out of scope for a display-precision
  audit and affecting far more of the app than the Ship Planner.
- The audit's own `higher_is_better` CSV column was flagged unreliable by
  the datamining session itself (nonsensical results on `ShipWeight`/
  `SystemRequirement`) — never was a candidate for use here regardless.

**Verified**: `npm run typecheck` clean; 591/591 tests (4 new: a `constFmt`
suite reproducing all ten audited real values plus the whole-number-suffix
and healthy-ship-Integrity-needs-2dp cases, and a two-reading Maneuverability
suite proving both "32.8" and "38.0" fall out of the one confirmed rule
while `smartRound` gets the second one wrong). Live-verified under
`xvfb-run` against the same imported "The Floater" build: Ship Temperature
now reads **165°C** (was 165.7°C), Maneuverability **38.0** (was 37.95),
Weight/Force **2,939.2 / 5,000.0** (was 2,939 / 5,000), Theoretical
Efficiency **70.0%** (was 70%), and every other touched stat gained its
correct trailing precision with no other figures changed.

## Post-v2.1.0 refinements #6: Raw/In-Game toggle for every stat with a confirmed game display transform

Requested directly from the previous two rounds' own experience: reading
Maneuverability as 37.9549 against a real "38" screenshot is exactly the
kind of comparison this planner should make easy, not something to
reconstruct by hand each time a reading needs checking. Added a header
button (`🎮 In-Game` / `🔍 Raw`, next to Crafting Plan/Patch Loadout/
Auto-Fill) that flips every stat with a confirmed game rounding rule
between the game's own rounded text and the unrounded computed value.

Persisted via `useSettingsStore` (`showRawStats`), following the same
pattern as `showUnobtainable`/`hideUnownedRecipes` — off by default, since
"what the game shows" is what a player wants day to day.

Scoped deliberately to exactly the stats this and the previous round
confirmed have a real game display rule distinct from the raw value:
Agility, System Efficiency, Ship Temperature (`smartRound`); Integrity,
Solid/Fluid Storage, Heat Dissipated, Engine Dissipation, Boost Heat/sec,
Engine/Boosted power draw, Regen, Max Charge Speed, Theoretical Efficiency,
Self-Discharge, Weight, Force, Thrust/Boost (raw), Speed/Boosted,
Maneuverability, Acceleration Time (`constFmt`); Heat Interface (the
existing confirmed `Math.floor`, folded into the same toggle rather than
left as a fixed floor with no raw view). Every stat this planner already
knows it *can't* confidently map to a real game attribute (Ship Points,
Module Slots, Shield's own half of "Shield / Regen", Heat Generated,
Generators, Solar, Mining Lasers, Other Modules, Total Usage, and the
planner-only Time/Net Heat figures) is untouched by the toggle — there's no
confirmed "in-game" alternative to show for those, so toggling would either
do nothing or show a fabricated distinction.

`ShipTotalsPanel.tsx` gained two small local helpers rather than touching
`shipFormulas.ts`: `rawFmt()` (comma-grouped, up to 4 decimals -- enough to
show the precision a real reading was checked against without an
unreadable float tail) and `dv(raw, showRaw, kind)`, which every touched
`<Stat>` now routes through instead of calling `smartRound()`/`constFmt()`
directly.

**Verified**: `npm run typecheck` clean; 591/591 tests (no new tests --
`dv()`/`rawFmt()` are presentation-only glue around the already-tested
`smartRound()`/`constFmt()`, consistent with this codebase's "no
component-test harness" convention; verified live instead). Live-verified
under `xvfb-run` against the imported "The Floater" build: toggling to Raw
shows Maneuverability **37.9549** (System Efficiency 30.6415%, Ship
Temperature 165.6795°C, Agility -16.7826, Heat Interface 58,505.0745, ...),
toggling back returns exactly to the prior rounded figures, and every
untouched stat (Heat Generated, Generators, Ship Points, etc.) stays
identical in both modes as expected.

## Post-v2.1.0 refinements #7: Crafting Calculator — spurious 0-qty rows in Items & Materials Needed

Reported with a real exported plan ("OMS - Metallverk (19 selected) —
materials") reproducing it: a flagged item whose own target is already
fully covered by stock (`toCraft`/`batches` both `0`) but has breakdown
disabled could still leave phantom zero-quantity entries behind for its
own recipe's ingredients, machine, and byproducts, if those names weren't
already present from elsewhere in the plan. In the reported plan this was
Stainless Plate (target 40, stock 140) and Magnetic Coil (target 4, stock
4) — both flagged, both excluded from `breakdownEnabled`.

Root cause was in `buildCraftsRequired()` in `craftLogic.ts`: once a node
is determined to be crafted (`meta.isCrafted`), the loop unconditionally
walked its recipe's machine time, byproducts, and inputs and accumulated
them via the `(x[key] || 0) + amt * batches` pattern — regardless of
whether `batches` was actually `> 0`. With `batches = 0` this still
executes `x[key] = (x[key] || 0) + 0`, which *creates* a new zero-value key
in `materials`/`byproducts`/`machineSeconds` for any name not already
present, exactly matching the reported symptom. (The user's own suggested
fix was to hide qty-0 rows at the UI layer; fixed the computation itself
instead, since a UI filter would leave the same phantom keys sitting in
`byproducts`/`machineSeconds` for the Byproducts and Crafting Machines
tables too — same root cause, same blast radius, not just Materials.)

Fix: wrapped the batch-scaled side-effect block (machine/hand/hybrid time,
byproducts, and the materials/rawDemand ingredient cascade) in
`if (batches > 0) { ... }`, leaving the `craftsRequired.push(...)` row
itself (which correctly and usefully reports `toCraft: 0, batches: 0` for
the flagged item's own line) unconditional.

**Verified**: `npm run typecheck` clean; 592/592 tests (1 new — a flagged,
breakdown-off item whose stock already covers its target produces no
spurious zero-qty entries in `materials`/`byproducts`/`machineSeconds`).
Live-verified under `xvfb-run` by importing the user's exact plan export:
"Items & Materials Needed" now lists only genuinely-needed rows (Aluminum
Ingot, Graphite Crystal, Magnetic Coil, Motor, Silicate, Silicon Ingot,
Stainless Plate, Structural Beam, Sulphuric Acid, Vanadium Ingot — all
nonzero), and the Crafting Machines table shows only Assembler/Chemical
Factory/Smelter with real non-zero times, no phantom zero-time rows.

## Post-v2.1.0 refinements #8: Crafting Calculator — "have" overstated for a fully-stocked flagged item

Follow-up bug report, same area as #7, different mechanism, from a second
export of the same base plan: this time Concrete (target 230, stock raised
to 500) and Stainless Plate (target 40, stock 100) — both fully covered,
excess stock left in the "have" field on purpose. "Items & Materials
Needed" reported Concrete as 500 and Stainless Plate as 100 — the entire
stock figure — rather than the 230 / 40 actually spoken for by the plan.

Root cause was the "have-only backstop" in `computePlanSummary()`
(`planSummary.ts`) — added earlier (refinement history predates this doc's
per-round entries) specifically so a flagged item whose target is fully
covered by stock still shows up in this table at all (it's crafted, so it's
never in the flat `materials` map otherwise). That backstop wrote the raw
`have` figure verbatim: `materials[name] = have`. Correct when stock is
tight (`have` at or just above what's needed), but for any excess beyond
the actual demand, the extra was reported as if the plan relied on it too.

Fix: look up the same name's row in `craftsResult.craftsRequired` (already
computed just above, with the plan's true combined `needed` for that name)
and cap the backstop at `Math.min(row.needed, have)` instead of the raw
stock figure. When `have` is at or below `needed` (the tight-stock case
refinement history's existing tests already cover) this is a no-op —
`Math.min` just returns `have` again; only the newly-possible excess case
changes.

**Verified**: `npm run typecheck` clean; 593/593 tests (1 new — a flagged
item stocked well beyond its target reports the have-only material row
capped at what's needed, not the full stock entered). Live-verified under
`xvfb-run` by importing the user's second export: Concrete now reads
**230×** (was 500×) and Stainless Plate **40×** (was 100×) in "Items &
Materials Needed", with every other row unchanged.

## Post-v2.1.0 refinements #9: Base Planner icons — crafting-machine recipe output, Warehouse/Cistern item pickers

Requested directly: show the selected recipe's output icon on crafting
buildings the same way the Smelter already shows its chosen material
(Assembler, Factory, Chemical Factory, Crystallizer, Bottling Plant — every
`RecipeConfig` building), and let the Warehouse label itself with any
storable item's icon (except liquids) and the Cistern with any liquid's.

**The real blocker was icon coverage, not UI.** The app bundles only 61
icons total (building art + the handful of raw-material icons the Smelter's
four tiers use) — zero for any of the ~310 items the five recipe machines
can actually produce, and zero for any of the game's 8 liquids. Asked the
user directly rather than guessing at scope; they pointed at a Google Drive
folder (`game-data-extracted/icons`) containing an already-reverse-engineered
export pipeline for the *entire* game icon set: the raw glyph sprite sheets
(`sprite_sheet_icon_64.png`, `hd_sprite-sheet_ic.png` — greyscale by
design, see that folder's `README_icons.md`) plus a CSV (`items/_index.csv`)
recording every item's sheet/cell/CastleDB colour-gradient, from which the
in-game tinted icon can be reconstructed pixel-for-pixel without needing the
CDN the legacy web tool depended on at runtime.

Downloaded just the two sheets + the CSV (three files, not one download per
item) and wrote a one-off pure-Python PNG decode/crop/gradient-LUT script
(`scratchpad/gen_icons.py`, not checked in) matching that folder's own
`export_all_icons.py`/`tint_icons.py` logic, run once against the local
craftingCalculator catalog (`items.json` + `rawInfo.json`, 408 names) to
generate real icons for everything the app actually needs. 406 of 408
names matched by exact CSV row (the 2 misses are deprecated
shipwreck-only hull-frame variants, irrelevant here); of those, 12 more
turned out to point at the game's own shared "no icon assigned" placeholder
cell (a flat pink tile with a "P", confirmed by rendering a strip of the
sheet and comparing against real neighbouring art) and were deliberately
skipped rather than bundled — those items fall back to the existing
initials avatar, same as any other icon-less item, instead of shipping a
broken-looking placeholder. **394 real per-item icons landed** in
`assets/icons/` (`Item_<id>.png`), registered in `iconManifest.json`, with
a name→key lookup in the new `data/itemIconKeys.json`
(`iconKeyForItemName()` in `icons.ts`).

Design choice for Warehouse/Cistern: rather than inventing per-item build
costs, added a new `ItemPickerConfig` (`types.ts`) — `{ type: 'itemPicker',
field, label, liquidOnly }` — that is deliberately *not* wired into
`resolvePower`/`instanceMats` in `layoutLogic.ts` (unlike `VariantConfig`,
whose option replaces power/mats outright, which would have silently
zeroed Warehouse/Cistern's real build cost every time a player picked an
item). It only ever supplies a label/icon, matching how storage actually
works in-game. `storableItemNames()` (new `data/storableItems.ts`, same
read-only cross-feature-boundary convention as `machineRecipes.ts`) filters
craftingCalculator's full item catalog by `category === 'Gathering ·
Liquid'` for the Cistern vs. everything else for the Warehouse, respecting
the existing "show unobtainable items" visibility rule.

`BuildingIcon.tsx` was refactored to take the placed/armed `settings` bag
directly instead of separately pre-resolved `variantVal`/`material` props,
so it can resolve variant, recipe-output, and item-picker icons in one
place — the two grid-icon callers (`GridCanvas.tsx`, `Palette.tsx`)
simplified accordingly. A new `ItemPickerModal.tsx` mirrors
`RecipePickerModal.tsx`'s filterable-list pattern (Warehouse alone offers
~365 candidates, more than the Assembler's recipe list that motivated that
pattern originally) and reuses its `.recipe-picker-*`/`.prompt-dialog-*`
CSS. Wired into all three places `RecipeConfig` already is — `Palette.tsx`
(pre-placement default), `FloatToolbar.tsx` (single selection),
`BulkToolbar.tsx` (bulk edit) — for the same UX parity every other
per-instance building setting gets. Scope was deliberately just the
Cistern, not Mag-Plasma Cistern too, per what was actually asked.

**Verified**: `npm run typecheck` clean; 602/602 tests (9 new —
`storableItems.test.ts` for the liquid/visibility filtering,
`icons.test.ts` for icon-key resolution). Live-verified under `xvfb-run`:
armed an Assembler with the "Motor" recipe and saw its palette *and* grid
tile both switch to a split building/Motor-gear icon; opened the Warehouse
item picker (filterable, ~365 rows, each with a real icon), selected
"Anvil" Cockpit, confirmed the placed tile's icon updated via a pixel-crop
of the screenshot; opened the Cistern's picker and confirmed it lists
exactly the 8 real liquids (Water, Ethanol, Mercury, Sulphuric Acid,
Thermal Paste, Xenic Oil, Brine Water, Polluted Water) with correctly
per-item-tinted droplet icons, selected Water, confirmed the tile updated;
re-checked the Smelter's pre-existing variant/material picker still works
unchanged after the `BuildingIcon` refactor.

## Post-v2.1.0 refinements #10: recipe picker icons + a Clear button for placed buildings

Two direct follow-ups from #9. First, `RecipePickerModal.tsx` (Assembler
etc.'s recipe list) got the same per-row icon `ItemPickerModal.tsx` just
gained — it was the more glaring omission of the two, given the Assembler
alone lists ~250 candidates. Shared the exact same markup/CSS rather than
duplicating it: the icon now lives inside the existing `.recipe-picker-output`
span (already a flex row), so no new layout code was needed on either
side, and the icon-sizing class shared between both modals was renamed
`.item-picker-icon` → `.picker-row-icon` to stop implying it's
ItemPickerModal-only now that RecipePickerModal uses it too.

Second: `FloatToolbar.tsx` (the toolbar that appears when a single placed
building is selected) gained a "Clear" button next to the recipe/item
button, shown only once something's actually selected, for both the
`recipe` and `itemPicker` config types. Clearing a recipe sets its field
back to `''` (same as `RecipeConfig.default`, already handled everywhere a
recipe key is resolved — `recipeFromKey('')` safely returns null); clearing
an item sets its field to `undefined`. Deliberately scoped to
`FloatToolbar` only (single placed building), not `Palette` (the
pre-placement default has its own "— choose a recipe/item —" empty state
already) or `BulkToolbar`, matching exactly what was asked.

**Verified**: `npm run typecheck` clean; 602/602 tests (unchanged — both
changes are presentation/interaction-only, no new logic branches beyond
what existing tests already exercise through `updateBuildingSettings`).
Live-verified under `xvfb-run`: the recipe picker now shows a ship-part/
item icon on every row; placed an Assembler with "Motor" selected, saw
"Clear" appear next to it in the float toolbar, clicked it, watched the
toolbar revert to "— choose a recipe —" and the grid tile's icon revert to
the plain Assembler icon; repeated the same sequence for a placed
Warehouse's item picker with the same result.
