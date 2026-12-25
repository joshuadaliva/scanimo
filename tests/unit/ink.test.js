import { expect, test } from 'vitest'
import { cleanInk, cleanLogo } from '../../src/ai/ink'

const W = 400, H = 200
const sheet = () => ({ data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H, pageW: 1000, pageH: 1400 })
const box = (img, x0, y0, x1, y1, c = [20, 20, 22]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data.set(c, (y * W + x) * 4) }
const line = (img, x0, y0, x1, y1, r = 3, c) => { for (let t = 0; t <= 400; t++) { const x = Math.round(x0 + ((x1 - x0) * t) / 400), y = Math.round(y0 + ((y1 - y0) * t) / 400); box(img, x - r, y - r, x + r + 1, y + r + 1, c) } }
const dark = (img, x, y) => img.data[(y * W + x) * 4] < 150
const count = (img, x0, y0, x1, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += dark(img, x, y); return n }
// Letters as small upright bars: x = 50, 70, 90 ... in the words area
const NAME = { x0: 40, y0: 120, x1: 360, y1: 150, h: 30 }
const letters = (img) => { for (let x = 50; x < 350; x += 20) box(img, x, 124, x + 4, 146) }

test('letters go, the pen above them stays', () => {
  const img = sheet(); letters(img); line(img, 60, 80, 300, 40)
  const pen = count(img, 0, 0, W, 100)
  expect(cleanInk(img, [NAME])).toBe('black')
  expect(count(img, 0, 110, W, H)).toBe(0)
  expect(count(img, 0, 0, W, 100)).toBe(pen)
})
test('a pen that crosses the name stays in one piece', () => {
  const img = sheet(); letters(img); line(img, 180, 30, 230, 190)
  cleanInk(img, [NAME])
  for (let t = 0; t <= 20; t++) expect(dark(img, Math.round(180 + 2.5 * t), 30 + 8 * t)).toBe(true)
  expect(count(img, 40, 120, 180, 150)).toBe(0)
  expect(count(img, 250, 120, 360, 150)).toBe(0)
})
test('a pen that ends inside the name keeps its end', () => {
  const img = sheet(); letters(img); line(img, 180, 30, 205, 138)
  cleanInk(img, [NAME])
  expect(dark(img, 202, 126)).toBe(true)
})
test('letters that stick out of a badly placed box are removed too', () => {
  const img = sheet(); letters(img); line(img, 60, 60, 300, 20)
  cleanInk(img, [{ ...NAME, y0: 130 }])
  expect(count(img, 0, 110, W, H)).toBe(0)
})
test('a printed line under the signature is removed, the pen crossing it is not cut', () => {
  const img = sheet(); box(img, 20, 100, 380, 103); line(img, 150, 30, 200, 170)
  cleanInk(img, [{ x0: 20, y0: 93, x1: 380, y1: 110, h: 0 }])
  expect(dark(img, 60, 101)).toBe(false)
  expect(dark(img, 330, 101)).toBe(false)
  expect(dark(img, 175, 101)).toBe(true)
})
test('a faint pencil part is not wiped away', () => {
  const img = sheet(); letters(img); line(img, 60, 80, 200, 40); line(img, 220, 60, 330, 60, 2, [200, 200, 200])
  cleanInk(img, [NAME])
  expect(img.data[(60 * W + 280) * 4]).toBe(200)
})
test('signature written only on top of the name: nothing is changed, so it cannot get lost', () => {
  const img = sheet(); letters(img); line(img, 60, 135, 340, 132)
  const before = img.data.slice()
  expect(cleanInk(img, [NAME])).toBe('none')
  expect(img.data).toEqual(before)
})
test('a black stamp is left alone', () => {
  const img = sheet(); letters(img); line(img, 60, 80, 300, 40)
  expect(cleanInk(img, [NAME], 'stamp')).toBe('none')
})
test('blue pen: print goes, blue stays', () => {
  const img = sheet(); letters(img); line(img, 180, 30, 230, 190, 3, [35, 64, 192])
  expect(cleanInk(img, [NAME])).toBe('colored')
  expect(dark(img, 205, 110)).toBe(true)
  expect(count(img, 40, 120, 180, 150)).toBe(0)
})
test('nothing printed nearby, or an empty cut', () => {
  const img = sheet(); line(img, 60, 80, 300, 40)
  expect(cleanInk(img, [])).toBe('none')
  expect(cleanInk(sheet(), [NAME])).toBe('none')
})

const AREA = { x0: 200, y0: 60, x1: 390, y1: 90 }
test('logo: letters beside it go, the logo stays', () => {
  const img = sheet(); box(img, 20, 30, 150, 170, [30, 60, 160]); for (let x = 210; x < 380; x += 20) box(img, x, 64, x + 6, 86)
  expect(cleanLogo(img, [AREA])).toBe(true)
  expect(count(img, 200, 0, W, H)).toBe(0)
  expect(img.data[(100 * W + 80) * 4 + 2]).toBe(160)
})
test('logo: a logo that reaches into the words keeps its shape', () => {
  const img = sheet(); box(img, 20, 30, 230, 170); box(img, 300, 64, 306, 86)
  cleanLogo(img, [AREA])
  expect(count(img, 20, 30, 230, 170)).toBe(210 * 140)
  expect(count(img, 290, 0, W, H)).toBe(0)
})
test('logo: nothing in the words area, nothing is changed', () => {
  const img = sheet(); box(img, 20, 30, 150, 170)
  const before = img.data.slice()
  expect(cleanLogo(img, [AREA])).toBe(false)
  expect(img.data).toEqual(before)
})
