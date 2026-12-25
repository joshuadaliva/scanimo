import { expect, test } from '@playwright/test'
import * as L from '../fixtures/letter.js'

// Draws the certificate, answers like Gemini would, and runs the real page builder.
const build = (page, o = {}) => page.evaluate(async ({ L, o }) => {
  const cv = await import('/src/cv.js')
  const { buildPage } = await import('/src/ai/build.js')
  const { loadFonts, layout, indentOf, allText, plain } = await import('/src/ai/layout.js')
  await loadFonts([false, true].map((bold) => ({ type: 'text', text: 'a', font: 'times', bold, italic: false })))
  const indent = o.indent ?? L.INDENT, lines = L.LINES.slice(0, o.lines || 5), left = o.align === 'left'
  const c = cv.newCanvas(L.W, L.H), g = c.getContext('2d')
  g.fillStyle = o.paper || '#fff'; g.fillRect(0, 0, L.W, L.H)
  g.fillStyle = '#1b4a86'; g.beginPath(); g.arc(210, 190, 48, 0, 7); g.fill()
  g.fillStyle = '#10284a'; g.font = 'bold 34px sans-serif'; g.fillText('NORTH CAMPUS', 270, 180); g.font = '22px sans-serif'; g.fillText('CITY COLLEGE', 270, 212)
  g.fillStyle = '#151515'
  const words = { type: 'text', text: lines.join('\n'), font: 'times', bold: false, italic: false, underline: false, align: o.align || 'justify', size: L.SIZE, lh: L.STEP, x: L.LEFT, w: L.WIDE, base: L.TOP, indent }
  for (const s of layout(words)) { g.font = `${s.bold ? 700 : 400} ${L.SIZE}px "Scan Times"`; g.fillText(s.t, s.x, s.y) }
  const right = left || lines.length === 1 ? Math.max(...layout(words).map((s) => s.x + s.w)) : L.LEFT + L.WIDE
  const at = (x0, y0, x1, y1) => [(y0 / L.H) * 1000, (x0 / L.W) * 1000, (y1 / L.H) * 1000, (x1 / L.W) * 1000].map(Math.round)
  const T = (text, box, more) => ({ text, box_2d: box, font: 'arial', bold: false, italic: false, underline: false, align: 'left', color: '#000000', unsure: [], ...more })
  const para = T((o.spaces || '') + lines.join('\n'), at(lines.length > 1 ? L.LEFT : L.LEFT + indent, L.TOP - 23, right, L.TOP + (lines.length - 1) * L.STEP + 7), { font: 'times', align: o.align || 'justify' })
  const reply = { texts: [T('NORTH CAMPUS', at(270, 155, 540, 181)), T('CITY COLLEGE', at(270, 196, 420, 213)), para], tables: [], lines: [], boxes: [], images: [{ kind: 'logo', box_2d: at(162, 142, 258, 238) }] }
  const p = { w: L.W, h: L.H, filter: o.filter || 'magic', result: await cv.toBlob(c, 0.92), n: 1 }
  const ai = await buildPage(reply, p, { paper: 'a4', matchFonts: true, keepImages: o.images !== false, model: 'x' })
  const t = ai.items.find((i) => i.type === 'text' && plain(i.text).includes('This is to certify')), k = ai.W / L.W
  const segs = layout(t), ys = [...new Set(segs.map((s) => s.y))]
  const rows = ys.map((y) => { const l = segs.filter((s) => s.y === y); return { x0: l[0].x / k, x1: Math.max(...l.map((s) => s.x + s.w)) / k } })
  const image = ai.items.find((i) => i.type === 'image')
  const out = { indent: indentOf(t) / k, size: t.size / k, text: t.text, rows, texts: ai.items.filter((i) => i.type === 'text').map((i) => plain(i.text)), all: allText(ai.items), logo: image && [image.x, image.y, image.x + image.w, image.y + image.h].map((v) => v / k) }
  if (o.files) {
    const { makeFiles } = await import('/src/export.js'), { readZip } = await import('/src/zip.js'), { aiJpg } = await import('/src/ai/files.js')
    out.xml = await (await readZip((await makeFiles([{ ...p, ai }], 'docx', 'x', true)).files[0])).get('word/document.xml').text()
    out.pdf = (await (await makeFiles([{ ...p, ai }], 'pdf', 'x', true)).files[0].slice(0, 5).text())
    // In the JPG: how much ink is in the empty space before the first line, and in the logo's words
    const jpg = await cv.readPhoto(await aiJpg(ai)), q = jpg.width / L.W
    const ink = (x0, y0, x1, y1) => { const d = jpg.getContext('2d').getImageData(x0 * q, y0 * q, (x1 - x0) * q, (y1 - y0) * q).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] < 128; return n / (d.length / 4) }
    out.ink = { space: ink(L.LEFT, L.TOP - 26, L.LEFT + indent - 6, L.TOP + 4), line: ink(L.LEFT + indent, L.TOP - 26, L.LEFT + 500, L.TOP + 4), logoWords: ink(268, 150, 540, 215) }
  }
  return out
}, { L, o })

test.beforeEach(({ page }) => page.goto('/'))
const near = (v, want, by) => { expect(v).toBeGreaterThan(want - by); expect(v).toBeLessThan(want + by) }

for (const [name, o] of Object.entries({ 'justified': {}, 'left aligned': { align: 'left' }, 'two lines': { lines: 2 }, 'gray photo without a filter': { filter: 'original', paper: '#c9c6c0' }, 'Gemini also typed spaces': { spaces: '        ' }, 'a small indent': { indent: 50 } })) {
  test(`first line keeps its indent: ${name}`, async ({ page }) => {
    const r = await build(page, o)
    near(r.indent, o.indent ?? L.INDENT, 8)
    near(r.rows[0].x0, L.LEFT + (o.indent ?? L.INDENT), 10)
    for (const row of r.rows.slice(1)) near(row.x0, L.LEFT, 5)
    near(r.size, L.SIZE, 1.6)
    expect(r.text).not.toMatch(/^\s/)
    if (!o.align) near(r.rows[0].x1, L.LEFT + L.WIDE, 5) // the right side is still straight
  })
}
for (const [name, o] of Object.entries({ 'a normal paragraph': { indent: 0 }, 'one line': { lines: 1 } })) {
  test(`no indent is made up: ${name}`, async ({ page }) => {
    const r = await build(page, o)
    expect(r.indent).toBe(0)
    near(r.size, L.SIZE, 1.6)
  })
}
test('Word, PDF and JPG have the indent, and the words of the logo', async ({ page }) => {
  const r = await build(page, { files: true })
  near(Number(/w:firstLine="(\d+)"/.exec(r.xml)[1]) / 20, (L.INDENT / L.W) * 595.28, 4)
  expect(r.xml.match(/w:firstLine/g)).toHaveLength(1)
  expect(r.xml.replace(/<[^>]+>/g, '')).toContain('has checked the corrections and comments')
  expect(r.pdf).toBe('%PDF-')
  expect(r.ink.space).toBe(0)
  expect(r.ink.line).toBeGreaterThan(0.05)
  expect(r.ink.logoWords).toBeGreaterThan(0.1)
})
test('words beside the logo stay in its picture, and search still finds them', async ({ page }) => {
  const r = await build(page)
  expect(r.texts).toHaveLength(1)
  expect(r.logo[0]).toBeLessThan(162); expect(r.logo[2]).toBeGreaterThan(540)
  expect(r.all).toContain('NORTH CAMPUS CITY COLLEGE')
})
test('pictures turned off: the words beside the logo are typed', async ({ page }) => {
  const r = await build(page, { images: false })
  expect(r.logo).toBeFalsy()
  expect(r.texts).toEqual(expect.arrayContaining(['NORTH CAMPUS', 'CITY COLLEGE']))
})
