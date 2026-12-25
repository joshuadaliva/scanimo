import { expect, test } from 'vitest'
import { measureIndent } from '../../src/ai/indent'

const W = 400, SIZE = 20, STEP = 40
const rows = (n) => Array.from({ length: n }, (_, i) => ({ y0: i * STEP, y1: i * STEP + 14 }))
// Lines of small bars that look like letters. starts = where each line begins
const scan = (starts, { paper = 255, ink = 20, tilt = 0 } = {}) => {
  const h = starts.length * STEP, data = new Uint8ClampedArray(W * h * 4).fill(paper)
  starts.forEach((s, i) => { for (let x = s; x < W - 3; x += 9) for (let y = i * STEP; y < i * STEP + 14; y++) for (let k = 0; k < 3; k++) { const yy = y + tilt; if (yy < h) data.fill(ink, (yy * W + x + k) * 4, (yy * W + x + k) * 4 + 3) } })
  return { data, width: W, height: h }
}
test('a first line that starts further right', () => expect(measureIndent(scan([92, 12, 12, 12]), rows(4), SIZE)).toBe(80))
test('two lines are enough', () => expect(measureIndent(scan([92, 12]), rows(2), SIZE)).toBe(80))
test('no indent', () => expect(measureIndent(scan([12, 12, 12]), rows(3), SIZE)).toBe(0))
test('a few pixels of shake are not an indent', () => expect(measureIndent(scan([24, 12, 14]), rows(3), SIZE)).toBe(0))
test('a list: the first line starts further left', () => expect(measureIndent(scan([12, 50, 50]), rows(3), SIZE)).toBe(0))
test('lines that start all over the place are not a paragraph', () => expect(measureIndent(scan([150, 12, 60, 110, 170]), rows(5), SIZE)).toBe(0))
test('gray paper in the original photo', () => expect(measureIndent(scan([92, 12, 12], { paper: 150, ink: 40 }), rows(3), SIZE)).toBe(80))
test('a slightly tilted page', () => expect(measureIndent(scan([92, 12, 12], { tilt: 6 }), rows(3), SIZE)).toBe(80))
test('a speck of dirt in front of the first line does not hide the indent', () => {
  const img = scan([92, 12, 12])
  for (const p of [[40, 5], [41, 5], [40, 6], [41, 6]]) img.data.fill(20, (p[1] * W + p[0]) * 4, (p[1] * W + p[0]) * 4 + 3)
  expect(measureIndent(img, rows(3), SIZE)).toBe(80)
})
test('one line, or an empty scan', () => {
  expect(measureIndent(scan([92]), rows(1), SIZE)).toBe(0)
  expect(measureIndent({ data: new Uint8ClampedArray(W * 80 * 4).fill(255), width: W, height: 80 }, rows(2), SIZE)).toBe(0)
})
