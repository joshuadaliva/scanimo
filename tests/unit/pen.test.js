import { expect, test } from 'vitest'
import { tracePen } from '../../src/ai/pen'

const W = 500, H = 400, BLACK = [20, 20, 22], NAVY = [12, 20, 62], BLUE = [35, 64, 192], RED = [170, 25, 35]
const sheet = () => ({ data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H, pageW: 850 })
const box = (img, x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data.set(c, (y * W + x) * 4) }
const line = (img, x0, y0, x1, y1, c, r = 2) => { for (let t = 0; t <= 600; t++) { const x = Math.round(x0 + ((x1 - x0) * t) / 600), y = Math.round(y0 + ((y1 - y0) * t) / 600); box(img, x - r, y - r, x + r + 1, y + r + 1, c) } }
const dark = (img, x, y) => img.data[(y * W + x) * 4 + 1] < 150
const NAME = { x0: 100, y0: 200, x1: 400, y1: 226, h: 26 }, TITLE = { x0: 100, y0: 330, x1: 380, y1: 352, h: 22 }
const letters = (img, a, c = BLACK) => { for (let x = a.x0 + 4; x < a.x1 - 6; x += 14) box(img, x, a.y0 + 3, x + 4, a.y1 - 3, c) }
const print = (img, c) => { letters(img, NAME, c); letters(img, TITLE, c) }
const BOX = { x0: 130, y0: 100, x1: 330, y1: 190 }
const has = (r, x, y) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1

for (const [name, c, colored] of [['black', BLACK, false], ['dark blue', NAVY, true], ['blue', BLUE, true], ['red', RED, true]]) {
  test(`${name} pen: a stroke that leaves the box is followed through the name to its end`, () => {
    const img = sheet(); print(img); line(img, 150, 120, 300, 130, c); line(img, 220, 125, 260, 290, c)
    const r = tracePen(img, BOX, [NAME, TITLE])
    expect(!!r.sure).toBe(colored)
    expect(has(r, 260, 288)).toBe(true)
    expect(dark(img, 256, 275)).toBe(true)
    expect(r.y1).toBeLessThan(TITLE.y0)
  })
  test(`${name} pen: a stroke that goes on at the side`, () => {
    const img = sheet(); print(img); line(img, 150, 120, 440, 160, c)
    expect(has(tracePen(img, BOX, [NAME, TITLE]), 438, 160)).toBe(true)
  })
}
test('everything is in the box: the cut stays as it is', () => {
  const img = sheet(); print(img); line(img, 150, 120, 300, 170, NAVY)
  expect(tracePen(img, BOX, [NAME, TITLE])).toMatchObject(BOX)
})
test('other ink around the box is not taken along', () => {
  const img = sheet(); print(img); line(img, 150, 120, 350, 150, NAVY); line(img, 440, 100, 480, 140, NAVY); line(img, 345, 175, 360, 180, BLACK)
  const r = tracePen(img, BOX, [NAME, TITLE])
  expect(r.x1).toBeLessThan(400)
  expect(dark(img, 460, 120)).toBe(false)
  expect(dark(img, 352, 178)).toBe(false)
})
test('two signatures that touch: each keeps to its own box', () => {
  const img = sheet(); print(img); line(img, 150, 120, 470, 150, NAVY)
  expect(tracePen(img, BOX, [NAME, TITLE], [{ x0: 360, y0: 100, x1: 480, y1: 190 }]).x1).toBeLessThan(375)
})
test('a line without an end, such as a page edge, is not followed', () => {
  for (const c of [BLACK, NAVY]) {
    const img = sheet(); print(img); line(img, 150, 120, 300, 130, c); line(img, 2, 150, 497, 150, c)
    expect(tracePen(img, BOX, [NAME, TITLE])).toMatchObject(BOX)
  }
})
test('a table line that touches the pen is not followed, and goes out of the picture around the box', () => {
  const img = sheet(); print(img); line(img, 200, 120, 260, 215, NAVY); box(img, 20, 192, 480, 195, BLACK)
  tracePen(img, BOX, [NAME, TITLE, { x0: 20, y0: 189, x1: 480, y1: 198, h: 0, frame: true }])
  expect(dark(img, 40, 193)).toBe(false)
  expect(dark(img, 460, 193)).toBe(false)
})
test('blue print and a blue pen: color cannot tell them apart', () => {
  const img = sheet(); print(img, BLUE); line(img, 150, 120, 300, 130, BLUE)
  expect(tracePen(img, BOX, [NAME, TITLE]).sure).toBe(null)
})
test('empty cut, no words around, and a box over the edge of the page', () => {
  expect(tracePen(sheet(), BOX, [])).toMatchObject({ ...BOX, sure: null })
  const img = sheet(); line(img, 10, 20, 60, 30, NAVY)
  expect(tracePen(img, { x0: -8, y0: -5, x1: 90, y1: 60 }, [])).toMatchObject({ x0: 0, y0: 0, x1: 90, y1: 60 })
})
