import { app } from 'electron'
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

// One JSON file per tool, all living under the app's userData directory.
// Each file is written atomically (write to a temp file, then rename) so a
// crash or power loss mid-write can't leave a half-written, corrupt file.
const STORE_FILES = {
  basePlanner: 'base-planner.json',
  craftingPlans: 'crafting-plans.json',
  corpRequests: 'corp-requests.json',
  windowState: 'window-state.json',
  blueprintOwnership: 'blueprint-ownership.json',
  shipPlanner: 'ship-planner.json',
  patchLoadout: 'patch-loadout.json',
  settings: 'settings.json'
} as const

export type StoreName = keyof typeof STORE_FILES

function dataDir(): string {
  return join(app.getPath('userData'), 'spacecraft-data')
}

function filePathFor(name: StoreName): string {
  return join(dataDir(), STORE_FILES[name])
}

export async function readStore(name: StoreName): Promise<unknown | null> {
  try {
    const raw = await readFile(filePathFor(name), 'utf-8')
    return JSON.parse(raw)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

export async function writeStore(name: StoreName, data: unknown): Promise<void> {
  await mkdir(dataDir(), { recursive: true })
  const target = filePathFor(name)
  // Unique per call, not just per process -- zustand's persist middleware can
  // fire store:write again before a prior write for the same store finishes
  // (e.g. rapid quantity-field edits), and a pid-only tmp name let both calls
  // share one file: the first rename() consumes it out from under the
  // second, which then fails with ENOENT trying to rename a file that's
  // already gone.
  const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8')
  await rename(tmp, target)
}
