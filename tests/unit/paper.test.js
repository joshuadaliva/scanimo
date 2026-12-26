import { expect, test } from 'vitest'
import { darker, paperTint, penLevel, sameWipe, whiten } from '../../src/ai/paper'
import { dice } from './worker'

const W = 420, H = 300
const sheet = (f = () => [255, 255, 255]) => { const data = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) data.set([...f(i % W, Math.floor(i / W)), 255], i * 4); return { data, width: W, height: H, pageW: 1200 } }
const px = (img, x, y) => [...img.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)]
const roll = dice()
// A soft gray shadow around x, y, as a wrinkle in the paper gives
const smudge = (x, y, cx = 200, cy = 150, r = 70, deep = 32) => 255 - deep * Math.max(0, 1 - Math.hypot(x - cx, (y - cy) * 1.3) / r) - roll() * 3
const stroke = (x, y, wide = 5) => Math.abs(y - 150 - (x - 200) * 0.4) < wide / 2 && x > 90 && x < 310
const worst = (img, skip) => { let v = 255; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!skip(x, y)) v = Math.min(v, ...px(img, x, y)); return v }
const clear = (x, y) => Math.abs(y - 150 - (x - 200) * 0.4) < 9 && x > 80 && x < 320

test('a wrinkle around a dark pen mark goes white, the mark stays', () => {
  const img = sheet((x, y) => (stroke(x, y) ? [30, 30, 34] : Array(3).fill(smudge(x, y))))
  whiten(img)
  expect(worst(img, clear)).toBe(255)
  expect(Math.max(...px(img, 200, 150))).toBeLessThan(45)
})
test('a light pen on a wrinkle keeps its strokes', () => {
  const img = sheet((x, y) => (stroke(x, y, 3) ? [186, 186, 190] : Array(3).fill(smudge(x, y))))
  whiten(img)
  expect(worst(img, clear)).toBe(255)
  for (const x of [110, 200, 290]) expect(px(img, x, Math.round(150 + (x - 200) * 0.4))[0]).toBeLessThan(225)
})
test('a very light pen is not taken for a crease', () => {
  const img = sheet((x, y) => (stroke(x, y, 3) ? [212, 212, 214] : [255, 255, 255]))
  whiten(img, true)
  expect(px(img, 200, 150)[0]).toBeLessThan(235)
})
test('a thin crease without ink goes white', () => {
  const img = sheet((x, y) => (Math.abs(x - 150 - y * 0.3) < 2 ? [228, 228, 230] : [255, 255, 255]))
  whiten(img)
  expect(worst(img, () => false)).toBe(255)
})
test('a colored logo next to a wrinkle keeps its colors, also pale gold', () => {
  const gold = [240, 226, 196], blue = [40, 60, 150]
  const img = sheet((x, y) => (Math.hypot(x - 100, y - 150) < 45 ? (y < 150 ? gold : blue) : Array(3).fill(smudge(x, y, 270, 150, 80))))
  whiten(img)
  expect(px(img, 100, 125)).toEqual(gold)
  expect(px(img, 100, 175)).toEqual(blue)
  expect(worst(img, (x, y) => Math.hypot(x - 100, y - 150) < 52)).toBe(255)
})
test('a light gray area that was printed, with a clear edge, stays gray', () => {
  const img = sheet((x, y) => (x > 100 && x < 300 && y > 80 && y < 220 ? [222, 222, 222] : [255, 255, 255]))
  whiten(img)
  expect(px(img, 200, 150)).toEqual([222, 222, 222])
})
test('a clean picture does not change', () => {
  const img = sheet((x, y) => (stroke(x, y) ? [20, 20, 20] : [255, 255, 255])), before = img.data.slice()
  whiten(img)
  expect(img.data).toEqual(before)
})
test('how dark the pen is: dark, light, thick and light, soft edges, and nothing there', () => {
  const box = { x0: 80, y0: 90, x1: 330, y1: 210 }
  const level = (v, wide, soft = 0) => penLevel(sheet((x, y) => { const d = Math.abs(y - 150 - (x - 200) * 0.4) - wide / 2; return Array(3).fill(x < 90 || x > 310 || d > soft ? 255 : d <= 0 ? v : v + (255 - v) * (d / soft)) }), box, [])
  expect(level(30, 5)).toBeLessThan(120)
  expect(level(30, 5, 3)).toBeLessThan(120) // the soft edge is not a light pen
  expect(level(185, 3)).toBeGreaterThan(180)
  expect(level(185, 10)).toBeGreaterThan(180)
  expect(penLevel(sheet(), box, [])).toBe(255)
  // Printed words do not count
  expect(penLevel(sheet((x, y) => (y > 140 && y < 160 && x % 9 < 3 ? [20, 20, 20] : [255, 255, 255])), box, [{ x0: 0, x1: W, y0: 138, y1: 162, h: 24 }])).toBe(255)
})
test('only a light pen gets a darker copy, and wiped parts are wiped in the real picture', () => {
  const img = sheet((x) => (x < 200 ? [190, 190, 200] : [255, 255, 255]))
  expect(darker(img, 60)).toBe(null)
  expect(darker(img, 255)).toBe(null)
  const copy = darker(img, 190), before = copy.data.slice()
  expect(px(copy, 10, 10)[0]).toBeLessThan(150)
  expect(px(img, 10, 10)).toEqual([190, 190, 200])
  for (let x = 0; x < 100; x++) copy.data.fill(255, (10 * W + x) * 4, (10 * W + x) * 4 + 4)
  sameWipe(img.data, before, copy.data)
  expect(px(img, 50, 10)).toEqual([255, 255, 255])
  expect(px(img, 150, 10)).toEqual([190, 190, 200])
})

// Paper with a purple shadow, as in a photo, and a seal in the middle
const purple = (x, y) => { const k = Math.min(1, Math.max(0, (x - 170) / 60)) * (0.8 + 0.2 * Math.sin(y / 30)); return [255 - 18 * k, 255 - 26 * k, 255 - 16 * k] }
const seal = (fill) => (x, y) => { const r = Math.hypot(x - 210, y - 150); return r < 55 ? fill : r < 60 ? [70, 90, 40] : purple(x, y) }
const inSeal = (x, y) => x > 135 && x < 285 && y > 75 && y < 225
const cutSeal = (img) => { const w = 150, h = 150, data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) data.set(img.data.subarray(((y + 75) * W + 135) * 4, ((y + 75) * W + 285) * 4), y * w * 4); return { data, width: w, height: h, pageW: 1200 } }
test('a purple shadow around a logo goes white, the logo keeps its color', () => {
  for (const fill of [[240, 222, 180], [60, 130, 190], [235, 214, 238]]) {
    const img = sheet(seal(fill)), tint = paperTint(img, inSeal), logo = cutSeal(img)
    expect(tint).toBeTruthy()
    whiten(logo, false, tint)
    let worst = 255
    for (let y = 0; y < 150; y++) for (let x = 0; x < 150; x++) if (Math.hypot(x - 75, y - 75) > 64) worst = Math.min(worst, ...logo.data.slice((y * 150 + x) * 4, (y * 150 + x) * 4 + 3))
    expect(worst).toBe(255)
    const mid = [...logo.data.slice((75 * 150 + 75) * 4, (75 * 150 + 75) * 4 + 3)]
    mid.forEach((v, k) => expect(Math.abs(v - fill[k])).toBeLessThan(fill[2] === 238 ? 28 : 3))
  }
})
test('white paper, gray wrinkles and words have no tint', () => {
  expect(paperTint(sheet(), inSeal)).toBe(null)
  expect(paperTint(sheet((x, y) => Array(3).fill(smudge(x, y))), inSeal)).toBe(null)
  expect(paperTint(sheet((x) => (x % 9 < 4 ? [190, 30, 30] : [255, 255, 255])), inSeal)).toBe(null)
})
