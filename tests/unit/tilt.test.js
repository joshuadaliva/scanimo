import { beforeAll, describe, expect, test } from 'vitest'
import { dice, loadWorker } from './worker'

const W = 900, H = 1270
let worker
beforeAll(async () => { worker = await loadWorker() })

const ROWS = [260, 360, 470, 560, 680, 790, 900], COLS = [130, 300, 520, 780]
// How dark a straight page is at x, y. Words are bars of small letters, like in shadow.test.js.
const letters = (x, y, x0, x1, top) => x > x0 && x < x1 && y >= top && y < top + 13 && (x % 11 < 3 || (y - top < 3 && x % 11 < 8)) && x % 83 < 68
const table = (x, y) => (x >= COLS[0] - 1 && x <= COLS.at(-1) + 1 && y >= ROWS[0] - 1 && y <= ROWS.at(-1) + 1 && (ROWS.some((r) => Math.abs(y - r) < 1.5) || COLS.some((c) => Math.abs(x - c) < 1.5)))
  || ROWS.slice(0, -1).some((r) => COLS.slice(0, -1).some((c, i) => letters(x, y, c + 12, COLS[i + 1] - 20, r + 14) || letters(x, y, c + 12, COLS[i + 1] - 50, r + 42)))
const letter = (x, y) => Array.from({ length: 24 }, (_, i) => 200 + i * 36).some((t, i) => letters(x, y, 120, i % 6 === 5 ? 500 : 780, t))
// The photo of that page. from(x, y) = the place on the straight page that is seen at x, y.
function photo(print, from = (x, y) => [x, y], shade = () => 0) {
  const roll = dice(), data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    let dark = 0
    for (const [a, b] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) if (print(...from(x + a, y + b))) dark += 0.25
    data.fill(250 - 215 * dark - shade(x, y) + (roll() - 0.5) * 6, i, i + 3)
    data[i + 3] = 255
  }
  return { data: data.buffer, w: W, h: H }
}
const copy = (img) => ({ ...img, data: img.data.slice(0) })
const run = (img) => { const { bend } = worker.run('tilt', { img: copy(img) }); return bend && worker.run('straighten', { img: copy(img), bend }).img }
const turned = (deg) => { const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180); return (x, y) => [W / 2 + (x - W / 2) * c + (y - H / 2) * s, H / 2 - (x - W / 2) * s + (y - H / 2) * c] }
// The tilt goes from a at the top to b at the bottom, as in a photo taken from the side.
const uneven = (a, b, lean = 0) => (x, y) => [x - lean * (y - H / 2), y - (a + (b - a) * (y / H)) * (x - W / 2)]
const curled = (x, y) => [x, y + 0.035 * (x - W / 2) - (y < 500 && x < W / 2 ? ((500 - y) / 500) * 0.00012 * (W / 2 - x) ** 2 : 0)]
// Every table line, looked for at three places. Gives how far apart the highest and lowest place are.
function offRow(img) {
  const d = new Uint8ClampedArray(img.data), at = (x, y) => d[(y * W + x) * 4]
  const lineAt = (x, y0) => { // the long dark line closest to y0
    let best = null
    for (let y = y0 - 45; y < y0 + 45; y++) {
      let n = 0
      for (let k = -22; k <= 22; k++) if (Math.min(at(x + k, y - 1), at(x + k, y), at(x + k, y + 1)) < 170) n++
      if (n >= 42 && (!best || Math.abs(y - y0) < Math.abs(best - y0))) best = y
    }
    return best
  }
  return Math.max(...ROWS.map((r) => { const v = [330, 420, 500, 650, 740].map((x) => lineAt(x, r)); return v.includes(null) ? 99 : Math.max(...v) - Math.min(...v) }))
}

describe('a table', () => {
  for (const [name, from] of Object.entries({
    'turned to the left': turned(2.5), 'turned to the right': turned(-3), 'turned a lot': turned(7), 'only a bit': turned(0.8),
    'more tilt at the bottom than at the top': uneven(-0.022, -0.055, 0.03), 'top and bottom tilted in other ways': uneven(0.03, -0.03), 'paper curled in one corner': curled,
  })) test(`${name}: the rows are straight again`, () => {
    const img = photo(table, from), before = offRow(img), out = run(img)
    expect(!!out).toBe(true)
    expect([out.w, out.h]).toEqual([W, H])
    expect(before).toBeGreaterThan(2)
    expect(offRow(out)).toBeLessThanOrEqual(4)
    expect(worker.run('tilt', { img: out }).bend).toBe(null) // nothing left to do
  })
})
describe('only text', () => {
  // Rows of letters are crisp when the page is straight: count how much the darkness of the rows differs.
  const crisp = (img) => { const d = new Uint8ClampedArray(img.data), sums = []; for (let y = 200; y < 1050; y++) { let n = 0; for (let x = 130; x < 480; x++) n += d[(y * W + x) * 4]; sums.push(n / 350) } return sums.reduce((k, v, i) => k + (i ? Math.abs(v - sums[i - 1]) : 0), 0) }
  const best = () => crisp(photo(letter))
  for (const [name, from] of Object.entries({ 'turned to the left': turned(3), 'turned to the right': turned(-2.5), 'more tilt at the bottom': uneven(0.02, 0.05) })) test(`${name}: the lines are straight again`, () => {
    const img = photo(letter, from), out = run(img)
    expect(crisp(img)).toBeLessThan(best() * 0.75)
    expect(crisp(out)).toBeGreaterThan(best() * 0.85)
  })
})
describe('left alone', () => {
  const shadow = (x, y) => (x < 200 && y > 900 ? 40 : 0)
  const wavy = (x, y) => y > 600 + x * 0.08 && y < 604 + x * 0.08 // one slanted pen line
  for (const [name, print, shade] of [['a straight table', table], ['straight text', letter], ['straight text with a shadow', letter, shadow], ['an empty page', () => false], ['a single slanted line', wavy], ['a straight table with a slanted pen line', (x, y) => table(x, y) || wavy(x, y)]])
    test(name, () => { expect(!!run(photo(print, undefined, shade))).toBe(false) })
})
test('print close to the edge is not cut off', () => {
  const mark = (x, y) => table(x, y) || (y > 24 && y < 44 && x > 20 && x < 880) || (y > 1226 && y < 1246 && x > 20 && x < 880)
  const d = new Uint8ClampedArray(run(photo(mark, turned(1.4))).data)
  const seen = (y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4] < 120) n++; return n / (860 * 20) }
  expect(seen(0, 100)).toBeGreaterThan(0.85)
  expect(seen(H - 100, H)).toBeGreaterThan(0.85)
})
