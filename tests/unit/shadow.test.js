import { beforeAll, describe, expect, test } from 'vitest'
import { dice, loadWorker } from './worker'

const W = 900, H = 1200
let worker
beforeAll(async () => { worker = await loadWorker() })

// A gray photo of a paper. shade(x, y) = how much light is left (1 = all). Prints lines of "words" and what else is asked for.
function paper({ shade = () => 1, print = () => null, words = true, color = [184, 183, 188], noise = 3 } = {}) {
  const roll = dice()
  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const letter = words && x > 110 && x < 790 && y > 250 && y < 1130 && y % 34 < 14 && (x % 13 < 3 || (y % 34 < 3 && x % 13 < 9)) && x % 90 < 74
    const c = print(x, y) || (letter ? [38, 38, 40] : color)
    const light = shade(x, y), n = (roll() - 0.5) * 2 * noise
    for (let k = 0; k < 3; k++) data[i + k] = c[k] * light + n
    data[i + 3] = 255
  }
  return { data: data.buffer, w: W, h: H }
}
const filter = (img, name) => { const r = worker.run('filter', { img, name }).img; return new Uint8ClampedArray(r.data) }
const isWord = (x, y) => x > 104 && x < 796 && y > 244 && y < 1136 && y % 34 < 19 // a bit wider than the letters
// Share of the empty paper in this area that is not white
const dirty = (out, x0, y0, x1, y1, below = 215) => {
  let bad = 0, all = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { if (isWord(x, y)) continue; all++; if (out[(y * W + x) * 4 + 1] < below) bad++ }
  return bad / all
}
const soft = (d, width) => 1 / (1 + Math.exp(-d / (width / 6))) // 0..1 over about `width` pixels
// The shadow of a phone in the bottom left corner, like in the photo that showed the problem
const phone = (width, left = 0.2, bx = 120, by = 960) => (x, y) => 1 - (1 - left) * soft(bx - x, width) * soft(y - by, width)

describe('a shadow on the paper is removed', () => {
  for (const name of ['magic', 'gray', 'bw']) {
    test(`phone shadow in the corner, ${name}`, () => {
      const out = filter(paper({ shade: phone(60) }), name)
      expect(dirty(out, 4, 860, 230, H - 4)).toBeLessThan(0.02)
    })
  }
  for (const [name, width] of [['sharper', 34], ['soft', 110], ['very soft', 200]]) {
    test(`${name} edge`, () => expect(dirty(filter(paper({ shade: phone(width) }), 'magic'), 4, 800, 300, H - 4)).toBeLessThan(0.03))
  }
  test('light shadow', () => expect(dirty(filter(paper({ shade: phone(60, 0.6) }), 'magic'), 4, 860, 230, H - 4)).toBeLessThan(0.02))
  test('colored light: every channel comes out white', () => {
    const out = filter(paper({ shade: phone(60), color: [190, 170, 140] }), 'magic')
    let bad = 0, all = 0
    for (let y = 860; y < H - 4; y++) for (let x = 4; x < 100; x++) { all++; const i = (y * W + x) * 4; if (Math.min(out[i], out[i + 1], out[i + 2]) < 205) bad++ }
    expect(bad / all).toBeLessThan(0.03)
  })
  test('shadow of an arm over the words: paper is white and the words stay', () => {
    const out = filter(paper({ shade: (x, y) => 1 - 0.7 * soft(x - 560, 70) * soft(y - 500, 70) }), 'magic')
    expect(dirty(out, 480, 420, W - 4, H - 4)).toBeLessThan(0.03)
    let ink = 0, all = 0
    for (let y = 700; y < 1100; y++) for (let x = 640; x < 780; x++) if (x % 90 < 74 && y % 34 > 2 && y % 34 < 13 && x % 13 === 1) { all++; if (out[(y * W + x) * 4 + 1] < 120) ink++ }
    expect(ink / all).toBeGreaterThan(0.95)
  })
})

describe('things that are really dark stay dark', () => {
  const mean = (out, x0, y0, x1, y1) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, n++) s += out[(y * W + x) * 4 + 1]; return s / n }
  for (const name of ['magic', 'gray', 'bw']) {
    test(`printed header over the full width, ${name}`, () => {
      const out = filter(paper({ print: (x, y) => (y < 130 ? [28, 40, 74] : null) }), name)
      expect(mean(out, 0, 10, W, 115)).toBeLessThan(90)
    })
  }
  test('a dark photo or box in the page', () => expect(mean(filter(paper({ words: false, print: (x, y) => (x > 200 && x < 520 && y > 500 && y < 760 ? [40, 38, 36] : null) }), 'magic'), 210, 510, 510, 750)).toBeLessThan(70))
  test('a printed header next to a shadow', () => {
    const out = filter(paper({ print: (x, y) => (y < 130 ? [28, 40, 74] : null), shade: phone(60) }), 'magic')
    expect(mean(out, 0, 10, W, 115)).toBeLessThan(90)
    expect(dirty(out, 4, 860, 230, H - 4)).toBeLessThan(0.02)
  })
  test('a slightly blurry header (photo out of focus)', () => {
    const img = paper({ words: false }); const d = new Uint8ClampedArray(img.data)
    for (let y = 0; y < 160; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) d[(y * W + x) * 4 + k] = 184 - 140 * soft(130 - y, 9)
    expect(mean(filter({ ...img, data: d.buffer }, 'magic'), 0, 10, W, 110)).toBeLessThan(90)
  })
})

test('a clean page is white with black words, as before', () => {
  const out = filter(paper(), 'magic')
  expect(dirty(out, 4, 4, W - 4, H - 4)).toBeLessThan(0.001)
})
test('a tiny picture does not crash', () => {
  const data = new Uint8ClampedArray(12 * 9 * 4).fill(200)
  for (const name of ['magic', 'gray', 'bw']) expect(worker.run('filter', { img: { data: data.buffer, w: 12, h: 9 }, name }).img.w).toBe(12)
})
