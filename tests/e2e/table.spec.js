import { expect, test } from '@playwright/test'
import { MESSY, NEAT, TILTED, answer, Y } from '../fixtures/table.js'

// Runs an answer like Gemini's through the real page builder and looks where the words end up.
const build = (page, reply, more = {}) => page.evaluate(async ({ reply, more }) => {
  const cv = await import('/src/cv.js')
  const { buildPage } = await import('/src/ai/build.js')
  const { bounds, lineWidths, plain } = await import('/src/ai/layout.js')
  const c = cv.newCanvas(1240, 1754), g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, 1240, 1754)
  const ai = await buildPage(reply, { w: 1240, h: 1754, filter: 'magic', result: await cv.toBlob(c) }, { paper: more.paper || 'a4', matchFonts: more.fonts !== false, keepImages: true, model: 'x' })
  const lines = ai.items.filter((i) => i.type === 'line' && i.table)
  const texts = ai.items.filter((i) => i.type === 'text').map((t) => {
    const down = (/[gjpqy,;()Q]/.test(plain(t.text).split('\n').at(-1)) ? 0.2 : 0) * t.size
    const w = Math.max(...lineWidths(t)) * t.size
    const x0 = t.align === 'center' ? t.x + (t.w - w) / 2 : t.x
    return { text: t.text, size: t.size, base: t.base, x0, x1: x0 + w, y0: t.base - 0.68 * t.size, y1: t.base + (t.text.split('\n').length - 1) * t.lh + down, area: bounds(t) }
  })
  // Words that a table line runs through
  const cut = texts.filter((t) => lines.some((l) => (l.y1 === l.y2
    ? l.y1 > t.y0 + 0.2 && l.y1 < t.y1 - 0.2 && l.x1 < t.x1 && l.x2 > t.x0
    : l.x1 > t.x0 + 0.2 && l.x1 < t.x1 - 0.2 && l.y1 < t.y1 && l.y2 > t.y0))).map((t) => t.text.split('\n')[0])
  return { texts, cut, W: ai.W, H: ai.H }
}, { reply, more })

// The width of words in the real font, so the answers are as wide as real ones.
async function reply(page, kind, font = 'times') {
  const words = answer({ width: () => 1 }).texts.flatMap((t) => t.text.split('\n').map((l) => [l, t.bold]))
  const widths = await page.evaluate(async ({ words, font }) => {
    const { loadFonts, measure } = await import('/src/ai/layout.js')
    await loadFonts([false, true].map((bold) => ({ type: 'text', text: 'a', font, bold, italic: false })))
    return Object.fromEntries(words.map(([l, b]) => [`${b}${l}`, measure(l, font, b, false)]))
  }, { words, font })
  return answer({ ...kind, font, width: (l, b) => widths[`${b}${l}`] })
}
const spread = (l) => Math.max(...l) - Math.min(...l)
const start = (r, text) => r.texts.find((t) => t.text.startsWith(text))

test.beforeEach(({ page }) => page.goto('/'))

for (const [name, kind] of Object.entries({ neat: NEAT, tilted: TILTED, 'tilted the other way': { tilt: -16, lean: -14 }, messy: MESSY })) {
  test(`${name} table: no line runs through any words`, async ({ page }) => {
    const r = await build(page, await reply(page, kind))
    expect(r.texts).toHaveLength(41)
    expect(r.cut).toEqual([])
    // Rows are straight: the ID, the function and both long texts start at one height.
    for (const row of [['UT-A-01', 'Allocate Stall (', 'Select', 'The stall'], ['UT-A-05', 'Block', 'Attempt to change', 'The system rejects'], ['UT-A-08', 'Convert Applicant\nwith', 'Attempt conv', 'System']]) expect(spread(row.map((t) => start(r, t).base))).toBeLessThan(0.1)
    // Columns are straight, from the first row to the last.
    for (const col of [['UT-A-01', 'UT-A-04', 'UT-A-08'], ['Allocate Stall (', 'Publish', 'Convert Applicant\nwith'], ['Select', 'Post', 'Attempt conv'], ['The stall', 'The listing', 'System']]) expect(spread(col.map((t) => start(r, t).x0))).toBeLessThan(0.1)
    // Nothing got tiny, and the title stands above the table.
    expect(Math.min(...r.texts.map((t) => t.size))).toBeGreaterThan(7.5)
    expect(start(r, 'Market').y1).toBeLessThan((Y[0] / 1000) * r.H - 1)
    expect(start(r, 'Market').y0).toBeGreaterThan(start(r, 'Unit').y1)
  })
}
for (const paper of ['letter', 'long', 'legal', 'a5']) test(`tilted table on ${paper} paper`, async ({ page }) => { expect((await build(page, await reply(page, TILTED), { paper })).cut).toEqual([]) })
test('Match fonts off: Arial is wider and still fits', async ({ page }) => { expect((await build(page, await reply(page, TILTED), { fonts: false })).cut).toEqual([]) })
test('one line of the table is missing in the answer: words stay readable', async ({ page }) => {
  const a = await reply(page, TILTED)
  a.tables[0].row_edges = Y.filter((y) => y !== 759)
  const r = await build(page, a)
  expect(r.cut).toEqual([])
  expect(start(r, 'UT-A-08').base).toBeGreaterThan(start(r, 'UT-A-07').base + 30)
})
test('a letterhead with a line further away is typed: its letters are not in the logo picture', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const cv = await import('/src/cv.js')
    const { buildPage } = await import('/src/ai/build.js')
    const c = cv.newCanvas(1240, 1754), g = c.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, 1240, 1754)
    g.fillStyle = '#24408e'; g.beginPath(); g.arc(200, 140, 32, 0, 7); g.fill()
    g.fillStyle = '#111'; g.font = 'bold 26px serif'; g.fillText('CAMPUS NORTH', 238, 140); g.fillText('CITY COLLEGE', 290, 168)
    const at = (x0, y0, x1, y1) => [y0 / 1.754, x0 / 1.24, y1 / 1.754, x1 / 1.24].map(Math.round)
    const text = (t, b) => ({ text: t, box_2d: b, font: 'times', bold: true, italic: false, underline: false, align: 'left', color: '#000000', unsure: [] })
    const ai = await buildPage({ texts: [text('CAMPUS NORTH', at(238, 121, 440, 141)), text('CITY COLLEGE', at(290, 149, 482, 169))], tables: [], lines: [], boxes: [], images: [{ kind: 'logo', box_2d: at(168, 108, 240, 172) }] },
      { w: 1240, h: 1754, filter: 'magic', result: await cv.toBlob(c, 0.92) }, { paper: 'a4', matchFonts: true, keepImages: true, model: 'x' })
    const p = await cv.readPhoto(ai.items.find((i) => i.type === 'image').blob)
    const d = p.getContext('2d').getImageData(0, 0, p.width, p.height).data
    let black = 0, blue = 0
    for (let i = 0; i < d.length; i += 4) { if (d[i + 2] < 90) black++; if (d[i] < 120 && d[i + 2] > 120) blue++ }
    return { black, blue }
  })
  expect(r.black).toBe(0)
  expect(r.blue).toBeGreaterThan(3000)
})
test('Word file of a tilted table has every word', async ({ page }) => {
  const a = await reply(page, TILTED)
  const xml = await page.evaluate(async (a) => {
    const cv = await import('/src/cv.js'), { buildPage } = await import('/src/ai/build.js'), { makeFiles } = await import('/src/export.js'), { readZip } = await import('/src/zip.js')
    const c = cv.newCanvas(1240, 1754); c.getContext('2d').fillRect(0, 0, 1, 1)
    const p = { w: 1240, h: 1754, filter: 'magic', result: await cv.toBlob(c), n: 1 }
    const { files } = await makeFiles([{ ...p, ai: await buildPage(a, p, { paper: 'a4', matchFonts: true, keepImages: true, model: 'x' }) }], 'docx', 'x', true)
    return (await readZip(files[0])).get('word/document.xml').text()
  }, a)
  for (const w of ['UT-A-08', 'allocation', 'be assigned to a vendor.', 'APPLICATION MANAGEMENT MODULE']) expect(xml).toContain(w)
  expect(xml.match(/<w:tr>/g)).toHaveLength(Y.length - 1)
})
