import { beforeEach, expect, test, vi } from 'vitest'
import { drop, FIELD, getBest, move, newGame, saveBest } from '../../src/stack'

const at = (game, x) => ({ ...game, moving: { ...game.moving, x } })
const top = (g) => g.stack.at(-1)
let store
beforeEach(() => { store = {}; vi.stubGlobal('localStorage', { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v } }) })

test('a new game has one sheet and no points', () => expect(newGame()).toMatchObject({ score: 0, over: false, stack: [{ x: 21, w: 58 }] }))
test('the sheet slides between both sides and never leaves the field', () => {
  let g = newGame(), lo = 99, hi = 0
  for (let i = 0; i < 600; i++) { g = move(g, 1 / 60); lo = Math.min(lo, g.moving.x); hi = Math.max(hi, g.moving.x + g.moving.w); expect(g.moving.x).toBeGreaterThanOrEqual(0); expect(g.moving.x + g.moving.w).toBeLessThanOrEqual(FIELD + 1e-9) }
  expect(lo).toBeLessThan(2); expect(hi).toBeGreaterThan(98)
})
test('coming back after a long pause does not throw the sheet away', () => {
  const a = newGame(), b = move(a, 3600)
  expect(Math.abs(b.moving.x - a.moving.x)).toBeLessThan(15)
  expect(move(a, -5).moving.x).toBe(a.moving.x)
})
test('exactly on top: the sheet keeps its width', () => {
  const g = drop(at(newGame(), 22))
  expect(g).toMatchObject({ score: 1, exact: true, off: null })
  expect(top(g)).toEqual({ x: 21, w: 58 })
})
test('exact drops in a row are counted, one cut or a miss starts again', () => {
  let g = newGame()
  for (let i = 1; i < 4; i++) { g = drop(at(g, 21)); expect(g.row).toBe(i) }
  g = drop(at(g, 25)); expect(g.row).toBe(0)
  g = drop(at(g, 25)); expect(g.row).toBe(1)
  expect(drop({ ...at(g, 0), stack: [{ x: 90, w: 5 }] }).row).toBe(0)
})
test('too far right or left: that part is cut off', () => {
  const r = drop(at(newGame(), 31)), l = drop(at(newGame(), 11))
  expect(top(r)).toEqual({ x: 31, w: 48 }); expect(r.off).toEqual({ x: 79, w: 10 }); expect(r.moving.w).toBe(48)
  expect(top(l)).toEqual({ x: 21, w: 48 }); expect(l.off).toEqual({ x: 11, w: 10 })
})
test('a miss ends the game, and more taps do nothing', () => {
  let g = drop(at(newGame(), 31)); g = drop(at(g, 31)); g = { ...g, stack: [...g.stack, { x: 0, w: 5 }] }
  const end = drop(at(g, 50))
  expect(end).toMatchObject({ over: true, score: 2 })
  expect(drop(end)).toBe(end); expect(move(end, 1)).toBe(end)
})
test('it gets faster, up to a limit', () => {
  const far = (score) => { const g = { ...newGame(), score, moving: { x: 0, w: 10, dir: 1 } }; return move(g, 0.1).moving.x }
  expect(far(20)).toBeGreaterThan(far(0)); expect(far(500)).toBe(far(1000)); expect(far(1000)).toBeLessThan(13)
})
test('only a better score is saved', () => {
  expect(getBest()).toBe(0)
  expect(saveBest(0)).toBe(false)
  expect([saveBest(7), saveBest(5), saveBest(7), saveBest(8)]).toEqual([true, false, false, true])
  expect(getBest()).toBe(8)
})
test('it also works without storage', () => {
  vi.stubGlobal('localStorage', { getItem() { throw new Error('no') }, setItem() { throw new Error('no') } })
  expect(getBest()).toBe(0); expect(saveBest(3)).toBe(true)
})
