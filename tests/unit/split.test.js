import { expect, test } from 'vitest'
import { splitRows } from '../../src/ai/split'

const T = (text, box_2d, more) => ({ text, box_2d, ...more })
const table = { col_edges: [100, 300, 900], row_edges: [100, 200, 300, 400], border: 'all', cells: [] }
const run = (texts, t = table) => splitRows({ texts, tables: t ? [t] : [] })
const words = (list) => list.map((t) => t.text)

test('two rows read as one text are split into their own rows', () => {
  const out = run([T('A-12\nA-13', [110, 110, 225, 180], { bold: true }), T('Send', [110, 310, 125, 400]), T('Pay', [210, 310, 225, 400])])
  expect(words(out)).toEqual(['A-12', 'A-13', 'Send', 'Pay'])
  expect(out[0].box_2d[2]).toBeLessThan(200)
  expect(out[1].box_2d[0]).toBeGreaterThan(200)
  expect(out[1]).toMatchObject({ bold: true })
})
test('the line break written as the two characters \\n, and no line break at all', () => {
  expect(words(run([T('A-12\\nA-13', [110, 110, 225, 180]), T('x', [110, 310, 125, 400])]))).toEqual(['A-12', 'A-13', 'x'])
  expect(words(run([T('A-12 A-13', [110, 110, 280, 180]), T('x', [110, 310, 125, 400])]))).toEqual(['A-12', 'A-13', 'x'])
})
test('three rows, and two lines that stay together in one row', () => {
  expect(words(run([T('1\n2\n3', [110, 110, 330, 180]), T('x', [110, 310, 125, 400])]))).toEqual(['1', '2', '3', 'x'])
  expect(words(run([T('a\nb\nc', [130, 110, 240, 180]), T('x', [110, 310, 125, 400])]))).toEqual(['a\nb', 'c', 'x'])
})
test('bold that goes over both rows is closed and opened again', () => {
  expect(words(run([T('<b>A-12\nA-13</b>', [110, 110, 225, 180]), T('x', [110, 310, 125, 400])]))).toEqual(['<b>A-12</b>', '<b>A-13</b>', 'x'])
})
test('left alone: words of one cell, a box that is a little too tall, and a row that has its own words', () => {
  const small = T('x', [110, 310, 125, 400])
  for (const t of [T('two\nlines', [110, 110, 150, 180]), T('two\nlines', [170, 110, 206, 180]), T('one line', [110, 110, 125, 180])]) expect(run([t, small])).toEqual([t, small])
  const own = [T('A-12\nmore', [110, 110, 225, 180]), T('A-13', [240, 110, 255, 180]), small]
  expect(run(own)).toEqual(own)
})
test('left alone: a merged cell, a table without lines, no table, and texts outside it', () => {
  const t = T('A-12\nA-13', [110, 110, 225, 180])
  expect(run([t], { ...table, cells: [{ row: 0, col: 0, row_span: 2, col_span: 1 }] })).toEqual([t])
  expect(run([t], { ...table, border: 'none' })).toEqual([t])
  expect(run([t], null)).toEqual([t])
  const out = T('Dear\nSir', [500, 110, 700, 180])
  expect(run([out])).toEqual([out])
  expect(splitRows({ texts: [T('x', null), T(undefined, [1, 2, 3, 4])], tables: [table] })).toHaveLength(2)
})
