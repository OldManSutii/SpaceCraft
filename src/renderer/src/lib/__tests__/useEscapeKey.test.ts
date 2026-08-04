import { describe, expect, it, vi } from 'vitest'
import { escapeStackDepth, fireTopEscapeHandler, pushEscapeHandler } from '../useEscapeKey'

// The stack is module state, so every test unregisters what it pushes and
// leaves it empty for the next one.
describe('the escape handler stack', () => {
  it('reports that nothing handled the key when no modal is open', () => {
    expect(escapeStackDepth()).toBe(0)
    expect(fireTopEscapeHandler()).toBe(false)
  })

  it('runs only the topmost handler when several are stacked', () => {
    const outer = vi.fn()
    const inner = vi.fn()
    const popOuter = pushEscapeHandler(outer)
    const popInner = pushEscapeHandler(inner)

    fireTopEscapeHandler()
    expect(inner).toHaveBeenCalledTimes(1)
    expect(outer).not.toHaveBeenCalled()

    // Escape peels one layer: with the inner modal closed, the next press
    // reaches the one underneath rather than both going at once.
    popInner()
    fireTopEscapeHandler()
    expect(outer).toHaveBeenCalledTimes(1)
    expect(inner).toHaveBeenCalledTimes(1)

    popOuter()
    expect(escapeStackDepth()).toBe(0)
  })

  it('unregisters the right entry when modals close out of order', () => {
    const a = vi.fn()
    const b = vi.fn()
    const popA = pushEscapeHandler(a)
    const popB = pushEscapeHandler(b)

    popA()
    expect(escapeStackDepth()).toBe(1)
    fireTopEscapeHandler()
    expect(b).toHaveBeenCalledTimes(1)
    expect(a).not.toHaveBeenCalled()

    popB()
    expect(escapeStackDepth()).toBe(0)
  })

  it('is a no-op once every handler has unregistered', () => {
    const fn = vi.fn()
    const pop = pushEscapeHandler(fn)
    pop()
    expect(fireTopEscapeHandler()).toBe(false)
    expect(fn).not.toHaveBeenCalled()
  })

  it('tolerates a double unregister without disturbing the rest of the stack', () => {
    const a = vi.fn()
    const b = vi.fn()
    const popA = pushEscapeHandler(a)
    const popB = pushEscapeHandler(b)
    popB()
    popB()
    expect(escapeStackDepth()).toBe(1)
    fireTopEscapeHandler()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).not.toHaveBeenCalled()

    popA()
    expect(escapeStackDepth()).toBe(0)
  })
})
