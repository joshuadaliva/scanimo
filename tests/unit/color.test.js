import { expect, test } from 'vitest'
import { areaColor, linesIn, paperColor, readInk, splitLike, vivid, wordColors } from '../../src/ai/color'
import { dice } from './worker'

// Words drawn as strokes with soft edges on some paper. ink and paper: [r, g, b], or a function of x.
const WHITE = [255, 255, 255]
function words(ink, { paper = WHITE, w = 180, h = 26, wash = 0, more } = {}) {
  const data = new Uint8ClampedArray(w * h * 4), roll = dice()
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = typeof paper === 'function' ? paper(x, y) : paper, c = typeof ink === 'function' ? ink(x) : ink
    const off = Math.abs((x % 9) - 4), on = y < 4 || y > h - 5 || x < 4 || x > w - 5 ? 0 : off < 1 ? 1 : off < 2 ? 0.5 : 0
    const px = p.map((v, k) => v + (((c[k] + (255 - c[k]) * wash) * v) / 255 - v) * on + roll() * 3 - 1.5)
    data.set([...(more?.(x, y, px) || px), 255], (y * w + x) * 4)
  }
  return { data, width: w, height: h }
}
const black = () => readInk(words([25, 25, 28]))
// The color of one text on a page with black words
const read = (img, skip) => wordColors([{ parts: black() }, { parts: black() }, { parts: black() }, { parts: readInk(img, skip) }])[3]
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hue = (hex) => { const [r, g, b] = rgb(hex), hi = Math.max(r, g, b), d = hi - Math.min(r, g, b); return Math.round((60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4))) % 360 }
const strong = (hex) => { const c = rgb(hex); return (Math.max(...c) - Math.min(...c)) / Math.max(...c) }

for (const [name, ink, from, to] of [['red', [190, 30, 35], 340, 375], ['blue', [40, 70, 170], 205, 245], ['green', [30, 120, 50], 100, 160], ['orange', [215, 110, 20], 15, 45], ['dark navy', [25, 40, 90], 205, 245]]) {
  test(`${name} words get their color`, () => {
    const c = read(words(ink)), h = hue(c)
    expect(h < 180 && to > 360 ? h + 360 : h).toBeGreaterThan(from)
    expect(h < 180 && to > 360 ? h + 360 : h).toBeLessThan(to)
    expect(strong(c)).toBeGreaterThan(0.7)
  })
}
test('red that a photo washed out becomes a clear red again', () => {
  const c = read(words([190, 30, 35], { wash: 0.45 }))
  expect(strong(c)).toBeGreaterThan(0.8)
  expect(rgb(c)[0]).toBeGreaterThan(150)
})
test('black and gray stay without a color, also faded', () => {
  expect(read(words([20, 20, 22]))).toBe('')
  expect(read(words([20, 20, 22], { wash: 0.4 }))).toBe('')
  expect(read(words([120, 120, 122]))).toBe('')
})
test('black ink that looks a bit blue on the whole page is still black', () => {
  const one = () => ({ parts: readInk(words([38, 38, 50])) })
  expect(wordColors([one(), one(), one(), one()])).toEqual(['', '', '', ''])
})
test('a hint of color in dark words is not enough', () => expect(read(words([30, 24, 26]))).toBe(''))
test('a shadow and tinted paper do not count as color', () => {
  expect(read(words([25, 25, 28], { paper: (x) => [250 - x * 0.4, 246 - x * 0.4, 252 - x * 0.35] }))).toBe('')
  expect(read(words([25, 25, 28], { paper: [244, 232, 205] }))).toBe('')
})
test('red words in a yellow cell are red, black ones black', () => {
  const h = hue(read(words([190, 30, 35], { paper: [250, 200, 15] })))
  expect(h < 180 ? h : 360 - h).toBeLessThan(15)
  expect(read(words([25, 25, 28], { paper: [250, 200, 15] }))).toBe('')
})
test('one red word in a black line does not make the line red', () => {
  expect(read(words((x) => (x > 130 ? [190, 30, 35] : [25, 25, 28])))).toBe('')
})
test('a blue signature over a black name does not make the name blue', () => {
  const pen = (x, y, px) => (Math.abs(y - 13 - (x - 60) * 0.1) < 4 && x > 20 && x < 160 ? [30, 60, 190] : px)
  expect(read(words([25, 25, 28], { more: pen }), [{ x0: 0, y0: 5, x1: 180, y1: 25 }])).toBe(null) // left to the AI
})
test('words of one color get exactly the same color', () => {
  const out = wordColors([black(), black(), black(), readInk(words([190, 30, 35])), readInk(words([184, 36, 38], { w: 90 })), readInk(words([190, 30, 35], { wash: 0.1 })), readInk(words([40, 70, 170]))].map((parts) => ({ parts })))
  expect(out[3]).toBe(out[4]); expect(out[4]).toBe(out[5])
  expect(out[6]).not.toBe(out[3])
})
test('white words on a dark bar, an empty area and a tiny one: the scan cannot tell', () => {
  expect(readInk(words([255, 255, 255], { paper: [30, 40, 90] }))).toBe(null)
  expect(readInk(words([255, 255, 255]))).toBe(null)
  expect(readInk(words([0, 0, 0], { w: 5, h: 5 }))).toBe(null)
  expect(wordColors([{ parts: null }])).toEqual([null])
})
test('a line under or through the box is not ink of the words', () => {
  expect(read(words([25, 25, 28], { more: (x, y, px) => (y > 22 ? [190, 30, 35] : px) }))).toBe('')
})

test('the fill of a cell: its real color, a bit stronger, whatever is written in it', () => {
  const a = areaColor(words([190, 30, 35], { paper: [243, 190, 6] }))
  expect(a.clear).toBe(true)
  const [r, g, b] = rgb(a.color)
  expect(r).toBeGreaterThan(243); expect(Math.abs(g - 200)).toBeLessThan(14); expect(b).toBeLessThan(12)
})
test('white cells have no fill, light gray ones a gray fill', () => {
  expect(areaColor(words([20, 20, 20]))).toBe(null)
  expect(areaColor(words([20, 20, 20], { paper: [214, 214, 216] }), [214, 214, 216])).toBe(null) // gray photo, white paper
  const gray = areaColor(words([20, 20, 20], { paper: [214, 214, 216] }))
  expect(gray.clear).toBe(false)
  expect(new Set(rgb(gray.color)).size).toBe(1)
})
test('a dark blue bar with white words is dark blue', () => {
  const [r, , b] = rgb(areaColor(words([255, 255, 255], { paper: [30, 50, 120], more: (x, y, px) => (x % 9 === 4 && y > 5 && y < 20 ? WHITE : px) })).color)
  expect(b).toBeGreaterThan(100); expect(r).toBeLessThan(45)
})
test('a pale purple shadow is not a colored cell', () => {
  expect(areaColor(words([20, 20, 20], { paper: [237, 229, 238] }))?.clear || false).toBe(false)
})
test('the color of the paper', () => {
  for (const [i, v] of paperColor(words([0, 0, 0], { paper: [230, 226, 215] })).entries()) expect(Math.abs(v - [230, 226, 215][i])).toBeLessThan(4)
})

test('logo colors get stronger, black, gray and white do not change', () => {
  const data = new Uint8ClampedArray([200, 90, 80, 255, 0, 0, 0, 255, 128, 128, 130, 255, 255, 255, 255, 255])
  vivid({ data })
  expect(data[0]).toBeGreaterThan(215); expect(data[1]).toBeLessThan(82)
  expect([...data.slice(4)]).toEqual([0, 0, 0, 255, 128, 128, 130, 255, 255, 255, 255, 255])
})

// A box with printed lines of these widths, high as a table cell
const block = (widths, { w = 200, line = 14, gap = 10, top = 6 } = {}) => {
  const h = top * 2 + widths.length * line + (widths.length - 1) * gap
  return words([0, 0, 0], { w, h, more: (x, y) => { const i = Math.floor((y - top) / (line + gap)), inLine = y >= top && (y - top) % (line + gap) < line && i < widths.length; return inLine && Math.abs(x - w / 2) < widths[i] / 2 && x % 6 < 3 ? [20, 20, 20] : WHITE } })
}
test('counts the printed lines in a box', () => {
  for (const n of [1, 2, 3]) expect(linesIn(block(Array(n).fill(150)))).toHaveLength(n)
  expect(linesIn(words([255, 255, 255]))).toHaveLength(0)
})
test('words are split where the paper breaks them', () => {
  const wide = (s) => s.length
  expect(splitLike(['WITHDRAWAL', 'HISTORY'], linesIn(block([150, 100])), wide)).toEqual(['WITHDRAWAL', 'HISTORY'])
  expect(splitLike('Name of the person who pays'.split(' '), linesIn(block([170, 95])), wide)).toEqual(['Name of the person', 'who pays'])
  expect(splitLike('Date of the first day of work'.split(' '), linesIn(block([110, 120, 80])), wide)).toHaveLength(3)
  expect(splitLike(['One'], [{}, {}], wide)).toBe(null)
})

// A photo with a blue tint: black ink looks dark blue on the whole page
const ink = (c, more) => ({ parts: readInk(words(c, more)) })
test('black ink in a clearly tinted photo is still black', () => {
  for (const c of [[36, 40, 66], [40, 45, 62], [58, 46, 38]]) expect(wordColors([ink(c), ink(c), ink(c), ink(c)]), String(c)).toEqual(['', '', '', ''])
})
test('also with only one or two texts on the page', () => {
  expect(wordColors([ink([36, 40, 66])])).toEqual([''])
  expect(wordColors([ink([36, 40, 66]), ink([36, 40, 66])])).toEqual(['', ''])
})
test('red and blue words in a tinted photo keep their color', () => {
  const t = [36, 40, 66], [a, b, red, c, blue, d] = wordColors([ink(t), ink(t), ink([190, 30, 50]), ink(t), ink([40, 70, 190]), ink(t)])
  expect([a, b, c, d]).toEqual(['', '', '', ''])
  expect(hue(red) < 180 ? hue(red) : 360 - hue(red)).toBeLessThan(20)
  expect(hue(blue)).toBeGreaterThan(205); expect(hue(blue)).toBeLessThan(245)
})
test('a page printed fully in a clear color keeps it', () => {
  for (const c of [[31, 63, 174], [31, 56, 120], [176, 32, 32], [30, 120, 50]]) for (const x of wordColors([ink(c), ink(c), ink(c), ink(c)])) expect(x, String(c)).not.toBe('')
  expect(wordColors([ink([31, 63, 174])])[0]).not.toBe('')
})
test('a black heading stays black on a page that is mostly dark navy', () => {
  const navy = [40, 48, 84], list = wordColors([ink([24, 24, 27]), ...Array.from({ length: 8 }, () => ink(navy))])
  expect(list[0]).toBe('')
  expect(list.filter((c) => c && hue(c) < 60)).toEqual([]) // nothing turned brown
})
test('really brown and red words on such a page keep their color', () => {
  const navy = [40, 48, 84], [brown, red] = wordColors([ink([120, 70, 30]), ink([190, 30, 35]), ...Array.from({ length: 8 }, () => ink(navy))])
  expect(hue(brown)).toBeLessThan(50); expect(strong(brown)).toBeGreaterThan(0.4)
  expect(hue(red) > 340 || hue(red) < 15).toBe(true)
})
