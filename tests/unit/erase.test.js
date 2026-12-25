import { describe, expect, test } from 'vitest'
import { fill, groups, moveStrokes, unturn } from '../../src/erase'

const W = 300, H = 200
const sheet = (at = () => [240, 238, 232]) => {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) data.set([...at(x, y), 255], i)
  return { data, width: W, height: H }
}
const px = (img, x, y) => [...img.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)]
const near = (a, b, by) => a.every((v, i) => Math.abs(v - b[i]) <= by)

describe('fill', () => {
  test('a black dot becomes the color of the paper', () => {
    const img = sheet((x, y) => (Math.hypot(x - 100, y - 100) < 8 ? [10, 10, 10] : [240, 238, 232]))
    fill(img, [{ r: 14, p: [[100, 100]] }])
    expect(near(px(img, 100, 100), [240, 238, 232], 1)).toBe(true)
    expect(near(px(img, 94, 104), [240, 238, 232], 1)).toBe(true)
  })
  test('nothing outside the brush changes', () => {
    const img = sheet((x) => (x % 10 < 3 ? [20, 20, 20] : [250, 250, 250])); const old = img.data.slice()
    fill(img, [{ r: 10, p: [[100, 100], [150, 100]] }])
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (y < 87 || y > 113 || x < 87 || x > 163) expect(img.data[(y * W + x) * 4]).toBe(old[(y * W + x) * 4])
  })
  test('words close by do not make the patch gray', () => {
    const img = sheet((x, y) => (y > 118 && x % 6 < 2 ? [20, 20, 20] : Math.hypot(x - 150, y - 100) < 6 ? [0, 0, 0] : [255, 255, 255]))
    fill(img, [{ r: 14, p: [[150, 100]] }])
    expect(px(img, 150, 100)).toEqual([255, 255, 255])
  })
  test('uneven light: the patch follows it', () => {
    const light = (x) => [130 + x * 0.3, 130 + x * 0.3, 135 + x * 0.3]
    const img = sheet((x, y) => (Math.hypot(x - 150, y - 100) < 20 ? [0, 0, 0] : light(x)))
    fill(img, [{ r: 30, p: [[150, 100]] }])
    expect(near(px(img, 150, 100), light(150), 5)).toBe(true)
    expect(px(img, 172, 100)[0]).toBeGreaterThan(px(img, 128, 100)[0])
  })
  test('a speck on a dark header stays dark', () => {
    const img = sheet((x, y) => (Math.hypot(x - 150, y - 100) < 5 ? [255, 255, 255] : [30, 40, 80]))
    fill(img, [{ r: 12, p: [[150, 100]] }])
    expect(near(px(img, 150, 100), [30, 40, 80], 3)).toBe(true)
  })
  test('at the corner and partly outside of the page', () => {
    const img = sheet((x, y) => (x + y < 40 ? [20, 90, 50] : [255, 255, 255]))
    fill(img, [{ r: 45, p: [[0, 0], [-10, 5]] }])
    expect(near(px(img, 0, 0), [255, 255, 255], 2)).toBe(true)
  })
  test('the whole page rubbed out is white, not a crash', () => {
    const img = sheet(() => [10, 10, 10])
    fill(img, [{ r: 900, p: [[150, 100]] }])
    expect(px(img, 150, 100)).toEqual([255, 255, 255])
  })
  test('completely outside of the page: nothing happens', () => {
    const img = sheet(); const old = img.data.slice()
    fill(img, [{ r: 5, p: [[-100, -100]] }])
    expect(img.data).toEqual(old)
  })
})

describe('groups', () => {
  const dot = (x, y, r = 0.02) => ({ r, p: [x, y] })
  test('strokes next to each other are one group, far ones are not', () => {
    expect(groups([dot(0.1, 0.1), dot(0.12, 0.1), dot(0.9, 0.9)], 1000, 1000).map((g) => g.length).sort()).toEqual([1, 2])
  })
  test('joined later by a stroke in between', () => {
    expect(groups([dot(0.1, 0.1), dot(0.4, 0.1), { r: 0.02, p: [0.1, 0.1, 0.4, 0.1] }], 1000, 1000)).toHaveLength(1)
  })
  test('two long strokes that cross', () => {
    expect(groups([{ r: 0.002, p: [0, 0, 1, 1] }, { r: 0.002, p: [0, 1, 1, 0] }], 1000, 1000)).toHaveLength(1)
  })
  test('a big mark rubbed out with several strokes leaves no dark part', () => {
    const img = sheet((x, y) => (Math.hypot(x - 150, y - 100) < 30 ? [0, 0, 0] : [255, 255, 255]))
    const strokes = [-20, 0, 20].map((d) => ({ r: 14 / W, p: [105 / W, (100 + d) / H, 195 / W, (100 + d) / H] }))
    const all = groups(strokes, W, H)
    expect(all).toHaveLength(1)
    fill(img, all[0])
    for (const [x, y] of [[150, 100], [150, 78], [150, 122], [130, 90]]) expect(near(px(img, x, y), [255, 255, 255], 1)).toBe(true)
  })
})

test('unturn: finds the place on the page for every rotation, also below zero', () => {
  const same = (a, b) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9))
  same(unturn(0.2, 0.7, 0), [0.2, 0.7])
  same(unturn(1 - 0.7, 0.2, 90), [0.2, 0.7])
  same(unturn(0.8, 0.3, 180), [0.2, 0.7])
  same(unturn(0.7, 0.8, 270), [0.2, 0.7])
  same(unturn(0.7, 0.8, -90), [0.2, 0.7])
  same(unturn(1 - 0.7, 0.2, 450), [0.2, 0.7])
})

describe('moveStrokes', () => {
  const q = (...p) => p.map(([x, y]) => ({ x, y }))
  const whole = q([0, 0], [1, 0], [1, 1], [0, 1]), half = q([0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75])
  test('from a small crop to the whole photo', () => {
    const [s] = moveStrokes([{ r: 0.1, p: [0, 0, 0.5, 0.5] }], half, whole)
    ;[0.25, 0.25, 0.5, 0.5].forEach((v, i) => expect(s.p[i]).toBeCloseTo(v, 6))
    expect(s.r).toBeCloseTo(0.05, 6)
  })
  test('there and back again on a tilted page', () => {
    const tilt = q([0.12, 0.08], [0.9, 0.15], [0.84, 0.93], [0.05, 0.8])
    const [s] = moveStrokes(moveStrokes([{ r: 0.02, p: [0.3, 0.6] }], tilt, whole), whole, tilt)
    expect(s.p[0]).toBeCloseTo(0.3, 6)
    expect(s.p[1]).toBeCloseTo(0.6, 6)
  })
  test('same corners or no strokes: untouched', () => {
    const list = [{ r: 0.1, p: [0.5, 0.5] }]
    expect(moveStrokes(list, half, half)).toBe(list)
    expect(moveStrokes(undefined, half, whole)).toBeUndefined()
  })
})
