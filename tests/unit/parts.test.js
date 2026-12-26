import { expect, test } from 'vitest'
import { firstStop, headerStops, nearestStop, pageParts } from '../../src/ai/parts'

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
test('the AI saw no header, or an older page without its answer: the logos still show where it is', () => {
  const all = ['logo', 'Office of the Mayor', 'Main Street']
  expect(names(page([...head, ...body, ...foot]))).toEqual([all, []])
  expect(names({ ...page([...head, ...body, ...foot]), parts: undefined })).toEqual([all, []])
})
test('no logo and nothing said: everything stays in the page', () => {
  expect(names(page([head[1], head[2], ...body]))).toEqual([[], []])
})
test('a table at the top stays in the page', () => {
  expect(names(page([...head, ...body], { top: 105 }, [grid(70, 400)]))[0]).toEqual([])
  expect(names(page([text('In a table', 60, {}), ...body], { top: 105 }, [grid(30, 100)]))[0]).toEqual([])
})
test('too far down, or the whole page: not a header', () => {
  expect(names(page([text('Far down', 300), ...body.slice(1)], { top: 310 }))[0]).toEqual([])
  expect(names(page(head, { top: 105 }))[0]).toEqual([])
})
test('a title beside the logo: both stay in the page', () => {
  expect(names(page([image('logo', 40, 100), text('TITLE', 130)], { top: 100 }))[0]).toEqual([])
})
test('a signature or pen mark never goes in the footer or header', () => {
  expect(names(page([...body, image('sign', 780, 40, 'signature'), text('Name', 830)], { bottom: 770 }))[1]).toEqual([])
})
for (const kind of ['handwriting', 'signature', 'photo', 'stamp']) for (const said of [105, 0]) {
  test(`a ${kind} over the header does not stop it, and keeps its place on the page (AI line ${said})`, () => {
    expect(names(page([image('mark', 5, 20, kind), ...head, image('mark2', 50, 60, kind), ...body], { top: said }))[0]).toEqual(['logo', 'Office of the Mayor', 'Main Street'])
  })
}
test('a frame around the whole page does not matter, a colored bar with words stays in the page', () => {
  const frame = { id: 'frame', type: 'box', x: 10, y: 10, w: 575, h: 820 }, bar = { id: 'bar', type: 'box', x: 0, y: 30, w: 595, h: 60, fill: '#123456' }
  expect(names(page([frame, ...head, ...body], { top: 105 }))[0]).toHaveLength(3)
  expect(names(page([bar, ...head, ...body], { top: 105 }))[0]).toEqual([])
})
test('words that were moved out of the header in the editor stay in the page', () => {
  expect(names(page([...head.slice(0, 2), text('Main Street', 400), ...body], { top: 105 }))[0]).toEqual(['logo', 'Office of the Mayor'])
})

// A page like a real letterhead: two logos, four lines, and a bigger title below.
const lines = ['Republic of Somewhere', 'Province of Here', 'Municipality of There', 'FARMERS ASSOCIATION'].map((t, i) => text(t, 80 + i * 13))
const letter = [image('left', 51, 66), image('right', 60, 54), ...lines, text('FINANCIAL REPORT', 173, { size: 15 }), text('C/Y 2030', 192), text('Beginning balance', 214)]
const whole = ['left', 'right', ...lines.map((l) => l.id)]
for (const said of [0, 70, 90, 104, 112, 118, 125, 150, 165, 172, 180, 195, 205, 400]) {
  test(`letterhead: right when the AI puts the line at ${said}`, () => {
    const ai = page(letter, { top: said }, [grid(280, 700)])
    expect(names(ai)[0]).toEqual(whole)
    const { top } = pageParts(ai)
    expect(top).toBeGreaterThan(119); expect(top).toBeLessThan(162) // under the lines, above the title
    // Saved from the editor, the same things stay in it.
    expect(names({ ...ai, parts: { ...ai.parts, top, fixed: true } })[0]).toEqual(whole)
  })
}
test('one logo above centered lines, a line across the page closes the header', () => {
  const rule = { id: 'rule', type: 'line', x1: 50, x2: 540, y1: 120, y2: 120 }
  const items = [{ ...image('logo', 30, 50), x: 175 }, text('City High School', 93), text('Main Street, tel. 123', 106), rule, text('Dear parents', 170)]
  expect(names(page(items))[0]).toEqual(['logo', 'City High School', 'Main Street, tel. 123', 'rule'])
})
test('a logo without words beside it, a paragraph beside it, or a logo in the middle of the page: no header', () => {
  expect(names(page([image('logo', 40), text('TITLE', 200), text('Words', 300)]))[0]).toEqual([])
  expect(names(page([image('logo', 40, 100), text('a\nb\nc\nd\ne\nf', 55), ...body.map((b) => ({ ...b, base: b.base + 60 }))]))[0]).toEqual([])
  expect(names(page([text('TITLE', 60), text('Words', 100), image('logo', 300), text('More', 500)]))[0]).toEqual([])
})
test('words right under the logos that start at the left are not taken in', () => {
  expect(names(page([...head, text('Name:', 101, { x: 40, w: 40 }), ...body]))[0]).toEqual(['logo', 'Office of the Mayor', 'Main Street'])
})
test('without a logo the line goes to the biggest space close to what the AI said', () => {
  const items = [...lines, text('TITLE', 170), text('Words', 300)]
  for (const said of [100, 112, 121, 150, 163]) expect(names(page(items, { top: said }))[0], String(said)).toEqual(lines.map((l) => l.id))
})

test('a line set by the user is final: everything above it is in the header', () => {
  const mark = image('mark', 5, 20, 'handwriting'), items = [mark, ...letter], tables = [grid(280, 700)]
  const at = (top) => names(page(items, { top, fixed: true }, tables))[0]
  expect(at(140)).toEqual(['mark', ...whole])
  expect(at(182)).toEqual(['mark', ...whole, 'FINANCIAL REPORT'])
  expect(at(0)).toEqual([]) // “No header”
  expect(at(2)).toEqual([]) // nothing above it
})
test('the line stops only between things, never on a table and not below the middle of the page', () => {
  const ai = page(letter, {}, [grid(280, 700)]), stops = headerStops(ai)
  for (const s of stops) for (const i of ai.items.filter((x) => x.type === 'text')) expect(s > i.base - 0.68 * i.size && s < i.base, `${s} ${i.id}`).toBe(false)
  expect(Math.max(...stops)).toBeLessThan(280); expect(Math.min(...stops)).toBeGreaterThan(116) // the logos are not cut
  expect(nearestStop(stops, 150)).toBeLessThan(162)
  expect(headerStops(page([text('a', 100), text('b', 500), text('c', 700)])).every((s) => s < 421)).toBe(true)
  expect(headerStops(page([], {}, [grid(30, 100)]))).toEqual([])
  expect(nearestStop([], 10)).toBe(null)
})
test('a header that is added by hand starts where one looks likely', () => {
  expect(firstStop(page(letter, {}, [grid(280, 700)]))).toBeCloseTo(pageParts(page(letter, {}, [grid(280, 700)])).top)
  const at = firstStop(page([...lines, text('TITLE', 170), text('Words', 300)]))
  expect(at).toBeGreaterThan(120); expect(at).toBeLessThan(160)
  expect(firstStop(page([], {}, [grid(30, 100)]))).toBe(0)
})
