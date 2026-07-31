import type { ShipEnvironmentId } from './shipFormulas'

export interface HullStats {
  sp: number
  frame: number
  weight: number
  hull: number
  /** Confirmed absent from every Hull frame item in the game's own data — not a gap. Steering only exists on Engine/Wing parts (see ShipPartDef). */
  steering: null
  heatCap: number
  /** Confirmed matching the CDB's own `HeatInterfaceParts` attribute value-for-value across all 50 hull frames (see docs/V2-ROADMAP.md's full-audit entry) — corrects an earlier, stale claim that this field couldn't be verified against the CDB at all. */
  partsHeatInterface: number
  heatCond: number
  deco: number
}

export interface HullFrameDef {
  key: string
  /** Matches a craftingCalculator ITEMS key exactly — cost/value/weight are looked up live, not duplicated here. May not exist in ITEMS (see itemInfo.ts's graceful fallback) for a couple of items with no recipe sourced yet. */
  itemName: string
  material: string
  variant: string
  /** null = no stat coverage — none currently, kept nullable for forward-compat if a new material appears before its stats are sourced. */
  stats: HullStats | null
  /** True for content the game's own data tags unlockType 3 (Cannot_Unlock) -- no player can obtain it through any known means (the entire "Alloy X" material). Set here rather than looked up from craftingCalculator's ITEMS[itemName].hidden because a couple of these items have no ITEMS entry at all (no recipe data exists for them whatsoever). Hidden from the part catalog unless the "Show unobtainable items" settings toggle is on. */
  hidden?: boolean
  /**
   * True once this item's `stats` have been individually cross-checked
   * value-for-value against a direct CastleDB export (`data.cdb.json`), not
   * merely present in the game's `item` sheet by name. As of the full audit
   * documented in docs/V2-ROADMAP.md, this is `true` for all 50 hull
   * frames — there is currently no item in this file sourced only from the
   * original Google Sheet / external reference tool with no CDB
   * corroboration. Absent or `false` would mean "not yet verified this
   * way — treat with the same caution as any externally-sourced stat until
   * it's checked."
   */
  cdbVerified?: boolean
}

export interface StatValue {
  value: number
  unit: string
}

/** A non-Hull ship part's raw stat bag: whatever fields the source data exposes for it, normalized to camelCase keys but otherwise unmodified. An empty `stats` object is a confirmed fact for a handful of items (Ammunition, Module, a few others) — the game's own data carries no function/combat stats for them, not a data-collection gap. */
export interface ShipPartDef {
  key: string
  itemName: string
  category: string
  stats: Record<string, StatValue>
  /** Only set for items with distinct mining/attack fire modes carrying different stats — the 2 dual-purpose Missile Launchers, plus Crude/Simple Mining Laser (which also carry a Mine skill's stats alongside a MinerAttack combat skill). See docs/V2-ROADMAP.md. */
  modes?: Record<string, Record<string, StatValue>>
  /**
   * True for a part that exists in the game's data but can't actually be
   * obtained or used. Hidden from the part catalog, and excluded from
   * Auto-Fill's candidate pool entirely, unless the "Show unobtainable
   * items" settings toggle is on.
   *
   * Set from either of two independent signals in the source data — see
   * craftingCalculator/types.ts `Recipe.tier` for the measured overlap
   * between them (only 12 of 51 NOT IMPL items are also unlockType 3, so
   * neither signal subsumes the other):
   *  - unlockType 3 (Cannot_Unlock) on the item's only recipe — a handful
   *    of ship modules whose recipe is an unimplemented placeholder (one
   *    routed through a machine literally called "Uncraftable").
   *  - a `[NOT IMPL]` prefix on the item's own CDB description, marking a
   *    feature designed but never shipped. This covers 19 further parts
   *    that recipe data alone reports as perfectly obtainable, including
   *    all 5 named Cockpits, Fusion/Isotopic Generator, Paradoxical
   *    Battery, and Power Projector — the last of which Auto-Fill was
   *    observed proposing in real builds (see docs/V2-ROADMAP.md #23/#24).
   */
  hidden?: boolean
  /**
   * Set only for items whose CDB `itemTag` carries the `InstallOnce` flag
   * (bit 0 of the tag's `flags` field — confirmed via the tag sheet's own
   * column schema, `"10:InstallOnce"`), the game's own "a ship can't have
   * more than one of these" rule. Confirmed set on exactly two tags: "FTL
   * Engine" (the 6 real engine items, not the Mag-Plasma Tanks/Cosmic
   * Navigator that share the "FTL Module" category but not the tag) and
   * "Shield" (all 8 real shield items, not the unimplemented Magnetokinetic
   * Shield Generator, which carries no tag in the source data at all). See
   * docs/V2-ROADMAP.md for full provenance.
   */
  installOnceTag?: string
  /**
   * Which Patch families (see patches.ts) this part accepts, computed once
   * from confirmed stat-key presence (e.g. "Battery" iff the part has a
   * `powerStorage` stat) or, for FTL Engine patches whose effects have no
   * corresponding tracked stat at all, by reusing `installOnceTag`. Only
   * set on parts with a positive `patchSlots` stat. See docs/V2-ROADMAP.md.
   */
  patchFamilies?: string[]
  /**
   * Set only for items whose CDB `item.props.skills` carries a real,
   * non-combat "active" skill — one whose `displayAttributes` only apply
   * while the skill is in use (confirmed per-item, not inferred from
   * category: e.g. Radar's "Gravitron" and Shield's "Magnetokinetic Shield
   * Generator" carry no skill at all and are correctly excluded). See
   * ShipBuild.activeOverrides and docs/V2-ROADMAP.md for the full list and
   * provenance.
   */
  hasActiveSkill?: boolean
  /** Same meaning as HullFrameDef.cdbVerified — `true` for all 115 ship parts as of the full audit in docs/V2-ROADMAP.md (mode-aware: dual-mode items have both their base `stats` and every `modes` bag individually checked). */
  cdbVerified?: boolean
}

/**
 * One effect of a PatchDef (see patches.ts). `statKey` is a normalized stat
 * key (matching ShipPartDef.stats' keys) the effect modifies — `percent`
 * true means multiply the target part's existing value by `(1 + value/100)`,
 * false means add `value` directly (initializing from 0 first if the target
 * part has no base value for this stat at all — see applyPatches() in
 * shipLogic.ts — which is how patch-introduced stats like the Mining Laser
 * loot-bonus effects work: there is no base "Increased Output" on any
 * laser, the patch is the only source of that stat). `statKey` is null for
 * effects with no corresponding tracked stat in this planner at all (FTL
 * fuel/jump mechanics, which this planner doesn't model) — informational
 * only, never applied to any total. `unit` is the CDB's own display unit
 * for this effect (`'%'` or `''`) — independent of `percent`, since a flat
 * (non-multiplicative) effect can still be denominated in percentage
 * points, e.g. Increased Output's `+25` is a flat add but is itself a %
 * quantity.
 */
export interface PatchEffect {
  statKey: string | null
  value: number
  percent: boolean
  unit: string
}

export interface PatchDef {
  key: string
  /** Matches a craftingCalculator ITEMS key exactly, same convention as ShipPartDef.itemName. */
  itemName: string
  /**
   * Which *parts* accept this patch — matched against ShipPartDef.patchFamilies.
   * A compatibility group, **not** an exclusivity group: the Laser family holds
   * 5 distinct patches and FTLEngine 4, all of which can be fitted alongside
   * each other. Using this for exclusivity was a real bug (a Hi-Pi Laser can
   * carry Increased Output III *and* Mining Tier II) — see `group`.
   */
  family: string
  /**
   * Which patches are mutually exclusive: the tiers of one named patch, and
   * nothing else. Equipping Charted Skies III excludes Charted Skies I/II and
   * no other FTL patch.
   *
   * The game's own base item id with its tier suffix stripped
   * (`Patch_Charted_3` -> `Patch_Charted`) — every one of the 62 patch items
   * follows that `<base>_<tier>` shape, giving 22 groups against 11 families.
   * Data-derived rather than parsed out of the display name at runtime.
   */
  group: string
  tier: number
  effects: PatchEffect[]
}

/** hullFrame key or ShipPartDef key -> quantity placed. One flat namespace across every category. */
export type ShipParts = Record<string, number>

/**
 * `qty` units of a part key carrying identical `patchKeys` — lets different
 * physical copies of the same part key carry different patch loadouts (e.g.
 * 5 of 10 Simple Mining Lasers patched with "Increased Output III", the
 * other 5 with "Increased Output II"), without full per-instance identity.
 * `qty` is capped client-side at that part's own `patchSlots` count for
 * `patchKeys.length`, and the sum of every allocation's `qty` for a given
 * part key must not exceed that key's total placed quantity — see
 * ShipBuild.patches. `patchKeys.length` itself must not exceed the part's
 * `patchSlots` value (enforced in the UI, not here).
 */
export interface PatchAllocation {
  qty: number
  patchKeys: string[]
}

export interface ShipBuild {
  id: string
  name: string
  parts: ShipParts
  /**
   * Part key -> a list of patch allocations (see PatchAllocation) covering
   * some or all of that part key's placed quantity. Any placed quantity not
   * covered by an allocation (`partQty - sum(allocations[].qty)`) is
   * implicitly unpatched — there's no allocation entry for "no patches",
   * same as today's absent-key-means-none convention. This planner has no
   * per-instance identity (see docs/V2-ROADMAP.md) — an allocation is a
   * quantity split, not a set of individually-addressable units. Optional
   * for builds persisted before this field existed.
   */
  patches?: Record<string, PatchAllocation[]>
  /**
   * Part key -> selected fire mode, for the 4 dual-mode items (Crude/Simple
   * Mining Laser, 8-Tube/Single-Tube Missile Launcher — see ShipPartDef.modes).
   * Absent key means the default mode (see shipLogic.ts's DEFAULT_DUAL_MODE)
   * applies — same absent-key-means-default convention as `patches`. No
   * per-instance identity, same as patches: one mode applies to every unit
   * of that part key, not a per-unit split.
   */
  modeOverrides?: Record<string, string>
  /**
   * Part key -> whether it's actively in use, for items ShipPartDef.hasActiveSkill
   * flags (Mining Lasers, Radar/resource detectors, Shields, Scanning tools,
   * Missile Launchers' non-combat mode, fluid intake tools). Absent key means
   * active (the default) — same absent-key-means-default convention as
   * `modeOverrides`. An inactive part still counts toward System
   * Support/Requirements and every other "just installed" stat (see
   * shipLogic.ts's ALWAYS_ON_STATS) but contributes none of its power draw or
   * situational bonus stats — matching the real game's own distinction
   * between a module being present and it being switched on right now.
   */
  activeOverrides?: Record<string, boolean>
  /**
   * Part key -> whether it's locked against the goal-directed Auto-Fill
   * search (see shipOptimizer.ts). Absent key means unlocked (the default)
   * — same absent-key-means-default convention as `modeOverrides`/
   * `activeOverrides`. A locked part's quantity is fixed and never touched
   * by a search; every unlocked part (including at quantity 0, i.e. not yet
   * placed at all) is fair game for the search to add, remove, or adjust.
   */
  lockedParts?: Record<string, boolean>
  /**
   * Which environment/temperature band the heat simulation runs against
   * (see shipFormulas.ts's SHIP_ENVIRONMENTS) — a scenario input the player
   * picks, not a part-driven stat, so unlike `patches`/`modeOverrides`/
   * `activeOverrides`/`lockedParts` it's a plain scalar field, not a
   * per-part-key record (no stale-entry cleanup needed). Absent means
   * DEFAULT_SHIP_ENVIRONMENT applies, same "absent means default" spirit as
   * the per-key overrides above.
   */
  environment?: ShipEnvironmentId
  /**
   * Exact external temperature in display °C for the heat simulation,
   * overriding `environment`'s own band midpoint. Absent means "use the
   * midpoint" (see shipFormulas.ts's resolveExternalTempC), which is what
   * every build did before this field existed — so older saved builds keep
   * their previous numbers rather than silently shifting.
   *
   * Exists because real planets in the same band differ substantially: a
   * player measured 212°C and 250°C at the same altitude on two different
   * Very Hot planets, and 328°C vs 351°C near their surfaces, against a band
   * midpoint of 300°C. `environment` still selects the *bucket* (which
   * decides how System Efficiency scales active-tool heat, and whether the
   * Space equilibrium-toward-zero formula applies); this is only the
   * temperature that bucket sits at.
   */
  environmentTempC?: number
  /**
   * Whether the engines are running — surfaced as the Power section's
   * "Engines" toggle. Absent means parked, the worst case for heat, and the
   * condition the planner previously got wrong by always assuming full
   * thrust (see ShipHeatParams.inMotion). Gates the engines' own power draw
   * and their `engineHeatDissipation` cooling.
   */
  inMotion?: boolean
  /**
   * Whether the boosters are firing — the "Boosters" toggle. Gates boost
   * power draw and `BoosterHeatGeneration`'s contribution to the heat
   * model's Term B.
   *
   * Boosters imply engines: the store never leaves this set with `inMotion`
   * clear (switching Boosters on switches Engines on; switching Engines off
   * switches Boosters off). Engines run perfectly well without boosters,
   * so the dependency is one-directional.
   */
  boosting?: boolean
}

export interface ShipPlannerState {
  activeBuildId: string
  builds: Record<string, ShipBuild>
  /**
   * Display order of build ids. Builds are keyed by id rather than held in an
   * array (unlike Base Planner's layouts), so there is no intrinsic order to
   * reorder — object key order happens to be insertion order for string keys,
   * but relying on that to express a user-chosen order would be a bug waiting
   * to happen. Migrated from `Object.keys(builds)` for anything saved before
   * this existed, and reconciled against `builds` on load so a stale or
   * missing id can't hide a build from the picker.
   */
  buildOrder: string[]
}
