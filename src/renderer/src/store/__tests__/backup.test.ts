import { describe, expect, it } from 'vitest'
import {
  BACKED_UP_STORES,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupFormatError,
  backupFileName,
  buildBackup,
  describeBackup,
  parseBackup
} from '../backup'

const sampleStores = {
  basePlanner: { state: { layouts: [] }, version: 0 },
  settings: { state: { showUnobtainable: true }, version: 0 }
}

describe('buildBackup', () => {
  it('stamps the format, version and an ISO timestamp', () => {
    const b = buildBackup(sampleStores, new Date('2026-07-28T09:30:00.000Z'))
    expect(b.format).toBe(BACKUP_FORMAT)
    expect(b.version).toBe(BACKUP_VERSION)
    expect(b.exportedAt).toBe('2026-07-28T09:30:00.000Z')
    expect(b.stores).toEqual(sampleStores)
  })

  it('round-trips through JSON and parseBackup unchanged', () => {
    const b = buildBackup(sampleStores)
    const { backup, unknownStores } = parseBackup(JSON.parse(JSON.stringify(b)))
    expect(backup.stores).toEqual(sampleStores)
    expect(unknownStores).toEqual([])
  })

  it('excludes machine-specific window state from the backed-up set', () => {
    // Restoring a window position onto a different monitor layout, or
    // reopening the overlay window, isn't wanted -- see BACKED_UP_STORES.
    expect(BACKED_UP_STORES).not.toContain('windowState')
    expect(BACKED_UP_STORES).not.toContain('overlayWindow')
  })
})

describe('parseBackup rejects things that are not backups', () => {
  it('rejects a non-object', () => {
    expect(() => parseBackup('nope')).toThrow(BackupFormatError)
    expect(() => parseBackup(null)).toThrow(BackupFormatError)
    expect(() => parseBackup([1, 2])).toThrow(BackupFormatError)
  })

  it('rejects a single ship build, and says so by name', () => {
    // The realistic mis-click: the Ship Planner's own per-build export.
    const shipBuild = { name: 'My Ship', parts: { 'hull-a': 3 }, patches: {}, lockedParts: {} }
    expect(() => parseBackup(shipBuild)).toThrow(/single Ship Planner build/)
  })

  it('rejects a backup with no version', () => {
    expect(() => parseBackup({ format: BACKUP_FORMAT, stores: sampleStores })).toThrow(/version/)
  })

  it('rejects a backup from a newer app than this build understands', () => {
    expect(() => parseBackup({ format: BACKUP_FORMAT, version: BACKUP_VERSION + 1, stores: sampleStores })).toThrow(/newer version/)
  })

  it('accepts an older version, since missing stores are handled per-key', () => {
    const { backup } = parseBackup({ format: BACKUP_FORMAT, version: 0, stores: { settings: { a: 1 } } })
    expect(backup.stores).toEqual({ settings: { a: 1 } })
  })

  it('rejects a backup with no stores object at all', () => {
    expect(() => parseBackup({ format: BACKUP_FORMAT, version: 1 })).toThrow(/no store data/)
  })

  it('rejects a backup whose stores are all unrecognised', () => {
    expect(() => parseBackup({ format: BACKUP_FORMAT, version: 1, stores: { somethingElse: {} } })).toThrow(/recognises/)
  })
})

describe('parseBackup handling of individual stores', () => {
  it('keeps a null store value, which round-trips "this was empty" and clears on restore', () => {
    const { backup } = parseBackup({ format: BACKUP_FORMAT, version: 1, stores: { settings: null, overlay: { a: 1 } } })
    expect('settings' in backup.stores).toBe(true)
    expect(backup.stores.settings).toBeNull()
  })

  it('separates unrecognised stores rather than dropping them silently', () => {
    const { backup, unknownStores } = parseBackup({
      format: BACKUP_FORMAT,
      version: 1,
      stores: { settings: { a: 1 }, futureThing: { b: 2 } }
    })
    expect(Object.keys(backup.stores)).toEqual(['settings'])
    expect(unknownStores).toEqual(['futureThing'])
  })

  it('omits absent stores entirely, so a restore leaves those untouched', () => {
    const { backup } = parseBackup({ format: BACKUP_FORMAT, version: 1, stores: { settings: { a: 1 } } })
    expect('shipPlanner' in backup.stores).toBe(false)
  })
})

describe('presentation helpers', () => {
  it('names the backup file by date', () => {
    expect(backupFileName(new Date('2026-07-28T23:59:00.000Z'))).toBe('spacecraft-toolbox-backup-2026-07-28.json')
  })

  it('warns that a restore replaces everything, and counts the sections', () => {
    const parsed = parseBackup(JSON.parse(JSON.stringify(buildBackup(sampleStores, new Date('2026-07-28T09:30:00.000Z')))))
    const text = describeBackup(parsed)
    expect(text).toContain('2 data section(s)')
    expect(text).toContain('2026-07-28')
    expect(text).toMatch(/replaces ALL current data/)
  })

  it('mentions skipped sections when the file has ones this build does not know', () => {
    const parsed = parseBackup({ format: BACKUP_FORMAT, version: 1, stores: { settings: { a: 1 }, futureThing: {} } })
    expect(describeBackup(parsed)).toMatch(/1 unrecognised section\(s\) will be skipped/)
  })
})
