import { expect, test } from 'vitest'
import { drawGame, whiteText } from '../../src/components/sky'
import { drop, newGame } from '../../src/stack'

// A picture that only remembers what is drawn: every box with its color, and every number.
function paper(round = true) {
  const log = { boxes: [], numbers: [], sky: [], legs: [], floor: [] }
  let path = null
  const note = (...n) => log.numbers.push(...n)
  const c = { globalAlpha: 1, save() {}, restore() {}, translate: note, scale: note, rotate: note, beginPath() {}, arc: note, stroke() {}, moveTo: note, lineTo(...n) { note(...n); log.legs.push(n) }, ellipse(...n) { note(...n); log.floor.push(n[1] - n[3]) },
    rect(...n) { note(...n); path = n }, fillRect(...n) { note(...n) }, fill() { if (path) log.boxes.push({ at: path, color: c.fillStyle, alpha: c.globalAlpha }); path = null },
    createLinearGradient(...n) { note(...n); const stops = []; log.sky.push(stops); return { addColorStop: (at, color) => { note(at); stops.push(color) } } } }
  if (round) c.roundRect = (x, y, w, h, r) => { note(x, y, w, h, r); path = [x, y, w, h] }
  return { c, log }
}
const tower = (n) => { let g = newGame(); for (let i = 0; i < n; i++) g = drop({ ...g, moving: { ...g.moving, x: g.stack.at(-1).x } }); return g }
const scene = (n, more = {}) => ({ W: 360, H: 560, time: 3.3, up: n, camera: n + 1, game: tower(n), land: 9, piece: null, next: 0, calm: false, ...more })
const rgb = (c) => (c[0] === '#' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g).slice(0, 3).map(Number))
const table = (log) => log.boxes.find((b) => b.color === '#12192b')
const sheets = (log) => log.boxes.filter((b) => b.at[2] > 100 && b.at[3] > 15)

for (const [W, H] of [[360, 560], [360, 400], [1024, 700], [360, 900]]) test(`only real numbers, on the way from day to night, ${W} x ${H}`, () => {
  for (let n = 0; n <= 60; n += 3) for (const land of [0, 0.1, 0.2, 0.5, 9]) {
    const { c, log } = paper()
    drawGame(c, scene(n, { W, H, land, piece: { x: 10, w: 5, i: n, side: -1, t: Math.min(1, land) } }))
    expect(log.numbers.every(Number.isFinite)).toBe(true); expect(c.globalAlpha).toBeLessThanOrEqual(1)
  }
})
test('the moving sheet and the top sheet are always in view', () => {
  for (const H of [400, 470, 560, 900]) for (const n of [0, 1, 5, 40]) {
    const { c, log } = paper(); drawGame(c, scene(n, { H }))
    const [moving] = sheets(log).slice(-1), top = n ? sheets(log).at(-2) : table(log)
    expect(moving.at[1]).toBeGreaterThan(150); expect(moving.at[1] + moving.at[3]).toBeLessThan(top.at[1] + 1); expect(top.at[1] + top.at[3]).toBeLessThan(H - 28)
  }
})
test('every sheet can be told apart from the sky behind it', () => {
  for (let n = 0; n <= 60; n++) {
    const { c, log } = paper(); drawGame(c, scene(n))
    const [a, b] = log.sky[0].map(rgb), at = 0.62, sky = a.map((v, i) => v + (b[i] - v) * at)
    const far = Math.hypot(...rgb(sheets(log).at(-1).color).map((v, i) => v - sky[i]))
    expect(far, `sheet ${n + 1}`).toBeGreaterThan(60)
  }
})
test('the score can be read in front of every sky', () => {
  const light = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  for (let up = 0; up <= 60; up += 0.5) {
    const { c, log } = paper(); drawGame(c, scene(Math.floor(up), { up }))
    const [a, b] = log.sky[0].map(rgb), sky = light(a.map((v, i) => v + (b[i] - v) * 0.2)), text = light(whiteText(up) ? [255, 255, 255] : [18, 25, 43])
    expect((Math.max(sky, text) + 0.05) / (Math.min(sky, text) + 0.05), `up ${up}`).toBeGreaterThan(3.9)
  }
})
test('the next sheet waits before it shows, and is gone after a miss', () => {
  const count = (more) => { const { c, log } = paper(); drawGame(c, scene(3, more)); return sheets(log).length }
  expect(count({ next: 0 }) - count({ next: 0.18 })).toBe(1)
  expect(count({}) - count({ game: { ...tower(3), over: true } })).toBe(1)
})
test('calm: the picture is the same at any time, without a cut piece', () => {
  const draw = (more) => { const { c, log } = paper(); drawGame(c, scene(20, { calm: true, ...more })); return JSON.stringify(log) }
  expect(draw({ time: 1 })).toBe(draw({ time: 7, land: 0.1, piece: { x: 1, w: 9, i: 3, side: 1, t: 0.4 } }))
})
test('a phone that cannot draw round corners still shows everything', () => {
  const a = paper(), b = paper(false); drawGame(a.c, scene(9)); drawGame(b.c, scene(9))
  expect(sheets(b.log)).toHaveLength(sheets(a.log).length)
})
test('the number of sheets is the score, from an empty table on', () => {
  for (const H of [400, 560, 900]) for (let n = 0; n <= (H < 500 ? 3 : 5); n++) { // more do not fit on a short screen
    const { c, log } = paper(); drawGame(c, scene(n, { H, next: 1 }))
    expect(sheets(log), `${n} sheets, ${H} high`).toHaveLength(n)
  }
})
test('the table stands on the floor, the first sheet lies on it, and both stay behind on the way up', () => {
  for (const H of [400, 560, 900]) {
    const { c, log } = paper(); drawGame(c, scene(0, { H }))
    const feet = Math.max(...log.legs.map((l) => l[1])), top = table(log).at
    expect(feet).toBeGreaterThan(top[1] + top[3] + 10); expect(feet).toBeLessThan(H - 28); expect(Math.min(...log.floor)).toBeLessThan(feet)
    const one = paper(); drawGame(one.c, scene(1, { H, next: 1 }))
    const [first] = sheets(one.log), t = table(one.log).at
    expect(t[1] - first.at[1] - first.at[3]).toBeGreaterThanOrEqual(0); expect(t[1] - first.at[1] - first.at[3]).toBeLessThan(4)
    expect(first.at[0]).toBeCloseTo(t[0], 5); expect(first.at[2]).toBeCloseTo(t[2], 5) // as wide as the table
  }
  const high = paper(); drawGame(high.c, scene(30)); expect(table(high.log)).toBeUndefined()
})
test('starting again: the table comes back into view', () => {
  const { c, log } = paper(); drawGame(c, scene(0, { up: 12, camera: 1.2 }))
  expect(table(log).at[1]).toBeLessThan(560 - 28); expect(sheets(log)).toHaveLength(1) // only the moving one
})
