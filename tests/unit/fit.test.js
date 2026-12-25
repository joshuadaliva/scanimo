import { expect, test } from 'vitest'
import { clearEdges, fitTables, inkBottom, inkTop } from '../../src/ai/fit'

const widest = (t) => Math.max(...t.text.split('\n').map((l) => l.length)) * 0.45
const T = (text, x, base, more = {}) => {
  const t = { text, size: 10, lh: 12, x, base, align: 'left', ...more }
  t.w ??= widest(t) * t.size
  if (t.align === 'center') t.x -= t.w / 2
  if (t.align === 'right') t.x -= t.w
  t.box = { x: t.x, y: inkTop(t), w: t.w, h: inkBottom(t) - inkTop(t) }
  return t
}
const grid = (xs, ys, border = 'all', merge = []) => {
  const cells = []
  for (let row = 0; row < ys.length - 1; row++) for (let col = 0; col < xs.length - 1; col++) {
    if (merge.includes(row)) { if (!col) cells.push({ x: xs[0], y: ys[row], r: xs.at(-1), b: ys[row + 1], row, col, rows: 1 }); continue }
    cells.push({ x: xs[col], y: ys[row], r: xs[col + 1], b: ys[row + 1], row, col, rows: 1 })
  }
  return { xs, ys, border, cells }
}
const XS = [50, 150, 250, 350, 450], YS = [100, 150, 200, 250, 300, 350]
// Moves everything the way a tilted photo does. up = points between the left and right edge.
const tilt = (list, up, lean = 0) => list.forEach((t) => {
  const x = t.x + t.w / 2, y = (inkTop(t) + inkBottom(t)) / 2
  t.base -= (up * (x - 250)) / 400
  t.x += (lean * (y - 225)) / 250
  t.box = { x: t.x, y: inkTop(t), w: t.w, h: inkBottom(t) - inkTop(t) }
})
const full = (more) => YS.slice(0, -1).flatMap((y, r) => XS.slice(0, -1).map((x, c) => T(['one', 'one\ntwo', 'one\ntwo\nthree', 'a word'][(r + c) % 4], x + 5, y + 10, { ...more, r, c })))
const inside = (t, g) => { const c = g.cells.find((k) => k.row === t.r && k.col === t.c); return inkTop(t) >= c.y + 0.5 && inkBottom(t) <= c.b - 0.5 && t.x >= c.x + 0.5 && t.x + widest(t) * t.size <= c.r - 0.5 }
const spread = (l) => Math.max(...l) - Math.min(...l)

test('a neat table stays where it was', () => {
  const g = grid(XS, YS), list = full(), before = list.map((t) => ({ ...t }))
  fitTables(list, [g], widest)
  list.forEach((t, i) => { expect(Math.abs(t.x - before[i].x)).toBeLessThan(0.01); expect(Math.abs(t.base - before[i].base)).toBeLessThan(0.01); expect(t.size).toBe(10) })
})
for (const up of [-14, -8, 8, 14]) {
  test(`tilted by ${up}: rows and columns are straight again, inside their cells`, () => {
    const g = grid(XS, YS), list = full()
    tilt(list, up, up)
    fitTables(list, [g], widest)
    for (let r = 0; r < 5; r++) expect(spread(list.filter((t) => t.r === r).map((t) => t.base))).toBeLessThan(0.01)
    for (let c = 0; c < 4; c++) expect(spread(list.filter((t) => t.c === c).map((t) => t.x))).toBeLessThan(0.01)
    expect(list.every((t) => inside(t, g))).toBe(true)
    expect(list.every((t) => t.size === 10)).toBe(true)
  })
}
test('words in the middle of their cells stay in the middle', () => {
  const g = grid(XS, YS)
  const list = YS.slice(0, -1).flatMap((y, r) => XS.slice(0, -1).map((x, c) => { const n = ((r + c) % 3) + 1; return T(Array(n).fill('word').join('\n'), x + 50, y + 25 + 3.4 - (n - 1) * 6, { align: 'center', r, c }) }))
  tilt(list, 6)
  fitTables(list, [g], widest)
  for (const t of list) {
    expect(Math.abs((inkTop(t) + inkBottom(t)) / 2 - (YS[t.r] + 25))).toBeLessThan(1)
    expect(Math.abs(t.x + t.w / 2 - (XS[t.c] + 50))).toBeLessThan(0.01)
  }
})
test('right-aligned numbers keep one right edge', () => {
  const g = grid(XS, YS), list = YS.slice(0, -1).flatMap((y, r) => [T('Item', 55, y + 20, { r, c: 0 }), T(['5', '1,250.00', '30.50'][r % 3], 445 + (r % 2), y + 20, { align: 'right', r, c: 3 })])
  fitTables(list, [g], widest)
  expect(spread(list.filter((t) => t.c === 3).map((t) => t.x + t.w))).toBeLessThan(0.01)
})
test('a real indent in a column stays', () => {
  const g = grid(XS, YS), list = YS.slice(0, -1).map((y, r) => T('word', r === 2 ? 75 : 55, y + 12, { r, c: 0 }))
  fitTables(list, [g], widest)
  expect(list[2].x - list[0].x).toBeCloseTo(20, 5)
})
test('words that touch the line below move up, and their whole row with them', () => {
  const g = grid(XS, YS), a = T('one\ntwo\nthree\nfour', 55, 116, { r: 0, c: 0 }), b = T('one', 155, 116, { r: 0, c: 1 })
  expect(inkBottom(a)).toBeGreaterThan(150)
  fitTables([a, b], [g], widest)
  expect(inside(a, g)).toBe(true)
  expect(a.base).toBeCloseTo(b.base, 5)
})
test('too many lines: closer lines first, then smaller words', () => {
  const g = grid(XS, YS)
  const a = T('a\na\na\na', 55, 110, { lh: 14, r: 0, c: 0 }), b = T('a\na\na\na\na\na', 55, 160, { r: 1, c: 0 })
  fitTables([a, b], [g], widest)
  expect(a.size).toBe(10); expect(a.lh).toBeLessThan(14)
  expect(b.size).toBeLessThan(10); expect(b.size).toBeGreaterThan(7)
  expect(inside(a, g) && inside(b, g)).toBe(true)
})
test('a line that is a bit too wide gets a bit smaller', () => {
  const g = grid(XS, YS), t = T('x'.repeat(23), 55, 120, { r: 0, c: 0 })
  fitTables([t], [g], widest)
  expect(t.size).toBeGreaterThan(8); expect(inside(t, g)).toBe(true)
})
test('a table that was read wrong does not make words tiny', () => {
  const g = grid(XS, [100, 108, 116]), t = T('a\na\na\na', 55, 104)
  fitTables([t], [g], widest)
  expect(t.size).toBe(10)
})
test('a title across several cells that were not merged keeps its size', () => {
  const g = grid(XS, YS), t = T('A VERY LONG TITLE ACROSS THE WHOLE TABLE THAT GOES ON', 55, 120)
  fitTables([t], [g], widest)
  expect(t.size).toBe(10); expect(t.x).toBe(55)
})
test('two texts in one cell keep their order and do not overlap', () => {
  const g = grid(XS, YS), a = T('Name', 55, 108, { r: 0, c: 0 }), b = T('Ana', 55, 124, { r: 0, c: 0 })
  fitTables([a, b], [g], widest)
  expect(b.base - a.base).toBeCloseTo(16, 5); expect(inside(a, g)).toBe(true)
})
test('a table without printed lines is not touched', () => {
  for (const border of ['none', 'outside']) {
    const list = full(); tilt(list, 10)
    const before = JSON.stringify(list)
    expect(fitTables(list, [grid(XS, YS, border)], widest).size).toBe(0)
    expect(JSON.stringify(list)).toBe(before)
  }
})
test('no tables, no words, one word', () => {
  expect(fitTables([], [], widest).size).toBe(0)
  expect(fitTables([], [grid(XS, YS)], widest).size).toBe(0)
  const t = T('a', 60, 120, { r: 0, c: 0 })
  fitTables([t], [grid(XS, YS)], widest)
  expect([t.x, t.base]).toEqual([60, 120])
})
test('a title that sits on the top line moves above it, but not onto the words above', () => {
  const g = grid(XS, YS), title = T('Market', 230, 101), far = T('Unit', 230, 60), out = T('Aside', 480, 101)
  clearEdges([title, far, out], [g], new Map())
  expect(inkBottom(title)).toBeLessThanOrEqual(98); expect(title.size).toBe(10); expect(far.base).toBe(60); expect(out.base).toBe(101)
  const low = T('Market', 230, 101), near = T('Unit', 230, 92.5)
  clearEdges([low, near], [g], new Map())
  expect(inkBottom(low)).toBeLessThanOrEqual(98); expect(low.size).toBeLessThan(10); expect(inkTop(low)).toBeGreaterThan(inkBottom(near))
})
test('words on the bottom line move below it, words far away stay', () => {
  const g = grid(XS, YS), note = T('Note', 60, 353), far = T('End', 60, 420)
  clearEdges([note, far], [g], new Map())
  expect(inkTop(note)).toBeGreaterThanOrEqual(352); expect(far.base).toBe(420)
})
test('a title that reaches into the first row is not taken for a cell', () => {
  const g = grid(XS, [100, 116, 150]), title = T('Market', 160, 104.5), head = T('Input', 160, 111)
  const inTable = fitTables([title, head], [g], widest)
  expect([inTable.has(title), inTable.has(head)]).toEqual([false, true])
  clearEdges([title, head], [g], inTable)
  expect(inkBottom(title)).toBeLessThanOrEqual(98)
})
