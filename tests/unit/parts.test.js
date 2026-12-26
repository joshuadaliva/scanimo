import { expect, test } from 'vitest'
import { pageParts } from '../../src/ai/parts'

const text = (id, base, more) => ({ id, type: 'text', text: id, size: 11, lh: 13, base, x: 100, w: 200, ...more })
const image = (id, y, h = 50, kind = 'logo') => ({ id, type: 'image', kind, x: 60, w: 50, y, h })
const grid = (y0, y1) => ({ id: 't1', xs: [50, 500], ys: [y0, (y0 + y1) / 2, y1] })
const page = (items, parts, tables = []) => ({ W: 595, H: 842, items, tables, parts: { top: 0, bottom: 842, ...parts } })
const names = (ai) => { const { header, footer } = pageParts(ai); return [[...header].map((i) => i.id), [...footer].map((i) => i.id)] }

const head = [image('logo', 40), text('Office of the Mayor', 60), text('Main Street', 75)], body = [text('TITLE', 140), text('Words', 300)], foot = [text('Page 1 of 2', 815)]

test('logos and the lines beside them are the header, the title is not', () => {
  expect(names(page([...head, ...body], { top: 105 }))).toEqual([['logo', 'Office of the Mayor', 'Main Street'], []])
})
test('a header without logos, and a line under it', () => {
  const rule = { id: 'rule', type: 'line', x1: 50, x2: 500, y1: 90, y2: 90 }
  expect(names(page([head[1], head[2], rule, ...body], { top: 100 }))[0]).toEqual(['Office of the Mayor', 'Main Street', 'rule'])
})
test('a footer', () => expect(names(page([...body, ...foot], { bottom: 790 }))).toEqual([[], ['Page 1 of 2']]))
test('a header and a footer around a table', () => {
  expect(names(page([...head, ...foot], { top: 105, bottom: 790 }, [grid(200, 700)]))).toEqual([['logo', 'Office of the Mayor', 'Main Street'], ['Page 1 of 2']])
})
test('nothing said, or an older page: everything stays in the page', () => {
  expect(names(page([...head, ...body, ...foot]))).toEqual([[], []])
  expect(names({ ...page([...head, ...body]), parts: undefined })).toEqual([[], []])
})
test('a table at the top stays in the page', () => {
  expect(names(page([...head, ...body], { top: 105 }, [grid(70, 400)]))[0]).toEqual([])
  expect(names(page([text('In a table', 60, {}), ...body], { top: 105 }, [grid(30, 100)]))[0]).toEqual([])
})
test('too far down, or the whole page: not a header', () => {
  expect(names(page([...head, ...body], { top: 330 }))[0]).toEqual([])
  expect(names(page(head, { top: 105 }))[0]).toEqual([])
})
test('a title beside the logo: both stay in the page', () => {
  expect(names(page([image('logo', 40, 100), text('TITLE', 130)], { top: 100 }))[0]).toEqual([])
})
test('a signature or pen mark never goes in the footer or header', () => {
  expect(names(page([...body, image('sign', 780, 40, 'signature'), text('Name', 830)], { bottom: 770 }))[1]).toEqual([])
  expect(names(page([...head, image('note', 10, 20, 'handwriting'), ...body], { top: 105 }))[0]).toEqual([])
})
test('a frame around the whole page does not matter, a colored bar with words stays in the page', () => {
  const frame = { id: 'frame', type: 'box', x: 10, y: 10, w: 575, h: 820 }, bar = { id: 'bar', type: 'box', x: 0, y: 30, w: 595, h: 60, fill: '#123456' }
  expect(names(page([frame, ...head, ...body], { top: 105 }))[0]).toHaveLength(3)
  expect(names(page([bar, ...head, ...body], { top: 105 }))[0]).toEqual([])
})
test('words that were moved out of the header in the editor stay in the page', () => {
  expect(names(page([...head.slice(0, 2), text('Main Street', 400), ...body], { top: 105 }))[0]).toEqual(['logo', 'Office of the Mayor'])
})
