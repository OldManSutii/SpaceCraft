/**
 * Whole-app backup: one file containing every persisted store, and the
 * inverse restore. Distinct from Ship Planner's per-build export/import
 * (see BuildSelectorBar), which only ever handles a single build.
 *
 * Each Zustand store persists to its own JSON file via createElectronStorage
 * (see persist.ts and src/main/store.ts), so an export is just "read every
 * one of those" and a restore is "write every one back". The pure
 * build/parse halves live here, free of `window.store`, so they can be
 * tested without Electron; the two async functions at the bottom are the
 * thin IPC wrappers.
 */

export const BACKUP_FORMAT = 'spacecraft-toolbox-backup'

/**
 * Bumped only for a change that an older app couldn't safely read. Restore
 * refuses a *higher* version than it knows (that file may contain stores
 * with meanings this build doesn't understand) but accepts lower ones,
 * since a missing store is handled per-key rather than wholesale.
 */
export const BACKUP_VERSION = 1

/**
 * Every store carrying user data, and deliberately not the two that don't:
 *
 * - `windowState` — the main window's position and size. Machine-specific,
 *   and restoring it onto a different monitor layout would place the window
 *   somewhere unhelpful or offscreen.
 * - `overlayWindow` — whether the overlay window is currently open, written
 *   by the main process (src/main/overlay.ts). Live window state rather
 *   than a preference; a restore shouldn't reach out and open a window.
 *
 * Names match the Zustand persist `name` of each store 1:1, which is also
 * the StoreName key in src/main/store.ts.
 */
export const BACKED_UP_STORES = [
  'basePlanner',
  'craftingPlans',
  'corpRequests',
  'blueprintOwnership',
  'shipPlanner',
  'patchLoadout',
  'settings',
  'overlay'
] as const

export type BackedUpStore = (typeof BACKED_UP_STORES)[number]

export interface Backup {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: string
  /**
   * One entry per store. A `null` value is meaningful and preserved — it
   * means "this store had nothing saved", which restores as "clear it",
   * distinct from a key being absent entirely (see parseBackup).
   */
  stores: Partial<Record<BackedUpStore, unknown>>
}

export function buildBackup(stores: Partial<Record<BackedUpStore, unknown>>, now: Date = new Date()): Backup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    stores
  }
}

export interface ParsedBackup {
  backup: Backup
  /**
   * Store keys in the file that this build doesn't know. Kept rather than
   * silently dropped so the UI can say a newer export was restored only in
   * part, instead of quietly losing data the user believed was in the file.
   */
  unknownStores: string[]
}

export class BackupFormatError extends Error {}

/**
 * Validates a parsed JSON value as a backup file. Throws BackupFormatError
 * with a message meant for the user — this is the guard against restoring
 * some unrelated JSON (a single ship build, say) over the whole app.
 */
export function parseBackup(raw: unknown): ParsedBackup {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new BackupFormatError("That file isn't a Space Craft Toolbox backup.")
  }
  const obj = raw as Record<string, unknown>
  if (obj.format !== BACKUP_FORMAT) {
    // The most likely mistake is picking a single-build export, so name it.
    throw new BackupFormatError(
      "That file isn't a full backup — it may be a single Ship Planner build, which imports from the Ship Planner's own Import button."
    )
  }
  const version = obj.version
  if (typeof version !== 'number' || !Number.isFinite(version)) {
    throw new BackupFormatError('That backup is missing a version number, so it can’t be read safely.')
  }
  if (version > BACKUP_VERSION) {
    throw new BackupFormatError(
      `That backup was written by a newer version of the app (format ${version}, this build reads up to ${BACKUP_VERSION}). Update the app and try again.`
    )
  }
  if (typeof obj.stores !== 'object' || obj.stores === null || Array.isArray(obj.stores)) {
    throw new BackupFormatError('That backup has no store data in it.')
  }

  const known = new Set<string>(BACKED_UP_STORES)
  const stores: Partial<Record<BackedUpStore, unknown>> = {}
  const unknownStores: string[] = []
  for (const [name, value] of Object.entries(obj.stores as Record<string, unknown>)) {
    if (known.has(name)) stores[name as BackedUpStore] = value
    else unknownStores.push(name)
  }
  if (Object.keys(stores).length === 0) {
    throw new BackupFormatError('That backup contains no stores this version of the app recognises.')
  }

  return { backup: { format: BACKUP_FORMAT, version, exportedAt: String(obj.exportedAt ?? ''), stores }, unknownStores }
}

/** Filename for a backup taken now, e.g. `spacecraft-toolbox-backup-2026-07-28.json`. */
export function backupFileName(now: Date = new Date()): string {
  return `spacecraft-toolbox-backup-${now.toISOString().slice(0, 10)}.json`
}

/** Human summary of what a restore will touch, for the confirmation prompt. */
export function describeBackup(parsed: ParsedBackup): string {
  const count = Object.keys(parsed.backup.stores).length
  const when = parsed.backup.exportedAt ? ` taken ${parsed.backup.exportedAt.slice(0, 10)}` : ''
  const unknown = parsed.unknownStores.length > 0 ? ` ${parsed.unknownStores.length} unrecognised section(s) will be skipped.` : ''
  return `Restore ${count} data section(s) from this backup${when}? This replaces ALL current data — every base layout, crafting plan, ship build, blueprint ownership record and setting.${unknown}`
}

export async function readAllStores(): Promise<Partial<Record<BackedUpStore, unknown>>> {
  const entries = await Promise.all(BACKED_UP_STORES.map(async (name) => [name, await window.store.read(name)] as const))
  return Object.fromEntries(entries)
}

/**
 * Writes every store the backup carries. Keys the file *omits* are left
 * alone rather than cleared — an older backup simply predates a store, and
 * wiping the user's current data for it would be a silent loss they never
 * asked for. An explicit `null` is a different thing and does clear, since
 * that's what "this store was empty when exported" round-trips as.
 */
export async function writeAllStores(stores: Partial<Record<BackedUpStore, unknown>>): Promise<void> {
  await Promise.all(Object.entries(stores).map(([name, value]) => window.store.write(name, value)))
}
