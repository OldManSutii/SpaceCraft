import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let userDataDir = ''

vi.mock('electron', () => ({
  app: { getPath: () => userDataDir }
}))

const { writeStore, readStore } = await import('../store')

describe('writeStore', () => {
  it('survives two concurrent writes to the same store without ENOENT', async () => {
    userDataDir = await mkdtemp(join(tmpdir(), 'spacecraft-store-test-'))
    try {
      // Regression test: writeStore's temp filename used to be pid-only, so two
      // in-flight writes for the same store (e.g. zustand's persist middleware
      // firing store:write again before a prior write finished) shared one tmp
      // file -- the first rename() consumed it out from under the second,
      // which then threw ENOENT trying to rename an already-gone file.
      await expect(Promise.all([writeStore('craftingPlans', { n: 1 }), writeStore('craftingPlans', { n: 2 })])).resolves.toBeDefined()

      const result = await readStore('craftingPlans')
      expect([{ n: 1 }, { n: 2 }]).toContainEqual(result)
    } finally {
      await rm(userDataDir, { recursive: true, force: true })
    }
  })

  it('leaves no stray .tmp files behind after concurrent writes', async () => {
    userDataDir = await mkdtemp(join(tmpdir(), 'spacecraft-store-test-'))
    try {
      await Promise.all([writeStore('settings', { a: 1 }), writeStore('settings', { a: 2 }), writeStore('settings', { a: 3 })])
      await expect(readFile(join(userDataDir, 'spacecraft-data', 'settings.json'), 'utf-8')).resolves.toMatch(/"a":\s*[123]/)
      const entries = await readdir(join(userDataDir, 'spacecraft-data'))
      expect(entries.filter((f) => f.endsWith('.tmp'))).toEqual([])
    } finally {
      await rm(userDataDir, { recursive: true, force: true })
    }
  })
})
