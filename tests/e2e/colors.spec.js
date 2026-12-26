import { expect, test } from '@playwright/test'

const W = 1200, H = 1697
// Draws a page, answers like Gemini would (with weak or wrong colors), and runs the real page builder.
// o: { fade, filter, header, footer, pages, purple, plain }
const build = (page, o = {}) => page.evaluate(async ({ W, H, o }) => {
  const cv = await import('/src/cv.js'), { buildPage } = await import('/src/ai/build.js'), { loadFonts, layout, measure } = await import('/src/ai/layout.js')
  const { makeFiles } = await import('/src/export.js'), { readZip } = await import('/src/zip.js')
  await loadFonts([false, true].map((bold) => ({ type: 'text', text: 'a', font: 'arial', bold, italic: false })))
  const c = cv.newCanvas(W, H), g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H)
  if (o.purple) for (const [x, y] of [[250, 90], [120, 230], [260, 260]]) { const s = g.createRadialGradient(x, y, 5, x, y, 130); s.addColorStop(0, 'rgba(205,180,212,.5)'); s.addColorStop(1, 'rgba(205,180,212,0)'); g.fillStyle = s; g.fillRect(0, 0, 500, 420) }
  const at = (x0, y0, x1, y1) => [(y0 / H) * 1000, (x0 / W) * 1000, (y1 / H) * 1000, (x1 / W) * 1000].map(Math.round)
  const texts = [], faded = (hex) => { const k = o.gray ? 1 : 1 - (o.fade || 0); return `rgb(${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * k)).join()})` }
  // real = the color on the paper, said = what the AI answers
  const T = (text, x, y, real = '#1a1a1a', said = '#000000', m = {}) => {
    const lines = text.split('\n'), size = m.size || 24, wide = lines.map((l) => measure(l, 'arial', false, false) * size), w = Math.max(...wide)
    g.fillStyle = faded(real); g.font = `400 ${size}px "Scan Arial"`
    lines.forEach((l, i) => g.fillText(l, m.align === 'center' ? x + (w - wide[i]) / 2 : x, y + i * size * 1.35))
    texts.push({ text: m.text || text, box_2d: m.box ? at(...m.box) : at(x, y - size * 0.72, x + w, y + (lines.length - 1) * size * 1.35 + size * 0.2), font: 'arial', bold: false, italic: false, underline: false, align: m.align || 'left', color: said, unsure: [] })
  }
  const seal = [200, 160]
  if (o.header !== false) {
    g.fillStyle = '#4a6a2a'; g.beginPath(); g.arc(...seal, 52, 0, 7); g.fill(); g.fillStyle = '#f0dcb0'; g.beginPath(); g.arc(...seal, 40, 0, 7); g.fill(); g.fillStyle = '#2a6fb0'; g.fillRect(180, 150, 40, 24)
    T('Republic of Somewhere', 460, 140, '#1a1a1a', '#000000', { align: 'center' }); T('Farmers Association', 480, 180, '#1a1a1a', '#000000', { align: 'center' })
  }
  T('FINANCIAL REPORT OF THE YEAR', 380, 330)
  T('Beginning balance', 120, 420); T('39,067.90', 420, 420, '#c01822', '#7b4f4f')
  T('Approved in March', 120, 470, '#1f55b0', '#454545')
  T('Paid by check', 120, 520, '#1a1a1a', '#7b4f4f') // the AI sees a color that is not there
  const X = [120, 330, 860, 1080], Y = [600, 690, 740, 790, 840]
  g.fillStyle = faded('#f7c21a'); g.fillRect(X[2], Y[3], X[3] - X[2], 50)
  g.fillStyle = faded('#bfe3c4'); g.fillRect(X[1], Y[2], X[2] - X[1], 50) // the AI does not mention this one
  g.fillStyle = '#111'; for (const y of Y) g.fillRect(X[0], y - 1, X[3] - X[0], 2); for (const x of X) g.fillRect(x - 1, Y[0], 2, Y[4] - Y[0])
  T('WITHDRAWAL\nHISTORY', 145, 635, '#1a1a1a', '#000000', { align: 'center', text: 'WITHDRAWAL HISTORY' })
  T('EXPENSES', 530, 650, '#c01822', '#7b4f4f', { align: 'center' })
  T('AMOUNT', 900, 650, '#1a1a1a', '#000000', { box: [870, 606, 1070, 684], align: 'center' }) // a box as high as the cell
  T('March 17', 135, 725, '#1f55b0', '#454545'); T('Water tender', 350, 725); T('Dam guard', 350, 775); T('TOTAL', 350, 825, '#c01822', '#7b4f4f'); T('34,800', 900, 825, '#c01822', '#000000')
  if (o.footer) T('Form 12, page 1 of 2', 450, 1640)
  const v = (l, n) => l.map((x) => Math.round((x / n) * 1000))
  const reply = { texts, tables: [{ col_edges: v(X, W), row_edges: v(Y, H), border: 'all', cells: [{ row: 3, col: 2, row_span: 1, col_span: 1, fill: '#ffeb3c' }] }], lines: [], boxes: [], images: o.header === false ? [] : [{ kind: 'logo', box_2d: at(146, 106, 254, 214) }], header_end: o.header === false ? 0 : Math.round((230 / H) * 1000), footer_start: o.footer ? Math.round((1600 / H) * 1000) : 1000 }
  if (o.old) { delete reply.header_end; delete reply.footer_start }
  if (o.gray) { const d = g.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) d.data[i] = d.data[i + 1] = d.data[i + 2] = d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11; g.putImageData(d, 0, 0) }
  const p = { w: W, h: H, filter: 'magic', result: await cv.toBlob(c, 0.85) }
  const ai = await buildPage(reply, p, { paper: 'a4', matchFonts: true, keepImages: true, model: 'x' })
  const out = { texts: Object.fromEntries(ai.items.filter((i) => i.type === 'text').map((i) => [i.text, { color: i.color, size: i.size, x: Math.min(...layout(i).map((s) => s.x)), r: Math.max(...layout(i).map((s) => s.x + s.w)) }])), fills: Object.fromEntries(ai.items.filter((i) => i.type === 'box' && i.fill).map((i) => [i.at, i.fill])), cell: ai.tables[0].xs }
  const logo = ai.items.find((i) => i.kind === 'logo')
  if (logo) {
    const q = await cv.readPhoto(logo.blob), d = q.getContext('2d').getImageData(0, 0, q.width, q.height).data, k = 120 / q.width
    out.around = 255; out.inside = [...d.slice((Math.round(q.height * 0.27) * q.width + (q.width >> 1)) * 4, (Math.round(q.height * 0.27) * q.width + (q.width >> 1)) * 4 + 3)]
    for (let y = 0; y < q.height; y++) for (let x = 0; x < q.width; x++) if (Math.hypot(x - q.width / 2, y - q.height / 2) * k > 57) out.around = Math.min(out.around, d[(y * q.width + x) * 4 + 1])
  }
  const zip = await readZip((await makeFiles((o.pages || [true]).map((on, i) => ({ ...p, n: i + 1, ai: on ? ai : { ...ai, parts: { top: 0, fixed: true } } })), 'docx', 'x', true)).files[0])
  out.files = {}
  for (const [name, f] of zip) if (/\.(xml|rels)$/.test(name)) out.files[name] = await f.text()
  return out
}, { W, H, o })
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const isRed = (hex) => { const [r, g, b] = rgb(hex); expect(r, hex).toBeGreaterThan(130); expect(Math.max(g, b), hex).toBeLessThan(r * 0.35) }
const isBlue = (hex) => { const [r, g, b] = rgb(hex); expect(b, hex).toBeGreaterThan(110); expect(r, hex).toBeLessThan(b * 0.45); expect(g, hex).toBeLessThan(b * 0.85) }

test.beforeEach(({ page }) => page.goto('/'))
for (const [name, o] of Object.entries({ 'clear scan': {}, 'washed out photo': { fade: 0.35 } })) {
  test(`colors come from the scan and are strong: ${name}`, async ({ page }) => {
    const { texts: t, fills } = await build(page, o)
    for (const k of ['39,067.90', 'EXPENSES', 'TOTAL', '34,800']) isRed(t[k].color)
    expect(new Set(['39,067.90', 'EXPENSES', 'TOTAL'].map((k) => t[k].color)).size).toBe(1)
    for (const k of ['Approved in March', 'March 17']) isBlue(t[k].color)
    for (const k of ['Beginning balance', 'Paid by check', 'Water tender', 'Dam guard', 'AMOUNT']) expect(t[k].color, k).toBe('#000000')
    const [r, g, b] = rgb(fills['3,2'])
    expect(r).toBeGreaterThan(240); expect(g).toBeGreaterThan(180); expect(g).toBeLessThan(222); expect(b).toBeLessThan(o.fade ? 130 : 45)
    if (!o.fade) expect(Object.keys(fills).sort()).toEqual(['2,1', '3,2']) // also the green cell that the AI left out
  })
}
test('a gray scan stays black', async ({ page }) => {
  const { texts } = await build(page, { gray: true })
  for (const t of Object.values(texts)) { const c = rgb(t.color); expect(Math.max(...c) - Math.min(...c)).toBeLessThan(28) }
})
test('a title on two lines keeps them, and no words leave their cell', async ({ page }) => {
  const { texts, cell } = await build(page)
  const t = texts['WITHDRAWAL\nHISTORY']
  expect(t).toBeTruthy()
  expect(t.x).toBeGreaterThan(cell[0]); expect(t.r).toBeLessThan(cell[1])
  expect(Math.abs(t.size - texts['Water tender'].size)).toBeLessThan(1.6)
  expect(Math.abs(texts.AMOUNT.size - texts['Water tender'].size)).toBeLessThan(1.6) // its box was as high as the cell
})
test('a purple shadow around a logo goes away, the logo keeps its colors', async ({ page }) => {
  const { around, inside } = await build(page, { purple: true })
  expect(around).toBeGreaterThan(247)
  expect(inside[0]).toBeGreaterThan(225); expect(inside[2]).toBeLessThan(195) // pale gold
})
test('Word: the logo and top lines are a real header, the title is not', async ({ page }) => {
  const { files } = await build(page, { footer: true })
  const head = files['word/header1.xml'], foot = files['word/footer2.xml'], doc = files['word/document.xml']
  expect(head).toContain('Republic of Somewhere'); expect(head).toContain('Farmers Association'); expect(head).toContain('<pic:pic')
  expect(foot).toContain('Form 12, page 1 of 2')
  for (const s of ['Republic of Somewhere', 'Form 12']) expect(doc).not.toContain(s)
  for (const s of ['FINANCIAL REPORT OF THE YEAR', 'Water tender']) { expect(doc).toContain(s); expect(head + foot).not.toContain(s) }
  expect(files['word/_rels/header1.xml.rels']).toMatch(/rIdImg1/)
  expect(files['word/_rels/document.xml.rels']).not.toMatch(/rIdImg1/)
  expect(files['[Content_Types].xml']).toContain('/word/header1.xml')
  expect(doc).toMatch(/<w:sectPr><w:headerReference[^>]+\/><w:footerReference[^>]+\/><w:type/)
  // Every file is valid XML
  expect(await page.evaluate((all) => Object.entries(all).filter(([, x]) => new DOMParser().parseFromString(x, 'text/xml').querySelector('parsererror')).map(([n]) => n), files)).toEqual([])
})
test('Word: no header when the page has none', async ({ page }) => {
  const { files } = await build(page, { header: false })
  expect(Object.keys(files).filter((f) => /header|footer/.test(f))).toEqual([])
  expect(files['word/document.xml']).not.toContain('headerReference')
  expect(files['word/document.xml']).toContain('FINANCIAL REPORT OF THE YEAR')
})
test('Word: a page that was read before headers existed gets one too', async ({ page }) => {
  const { files } = await build(page, { old: true })
  for (const s of ['Republic of Somewhere', 'Farmers Association', '<pic:pic']) expect(files['word/header1.xml']).toContain(s)
  expect(files['word/document.xml']).toContain('FINANCIAL REPORT OF THE YEAR'); expect(files['word/header1.xml']).not.toContain('FINANCIAL')
})
test('Word: a page without a header does not repeat the one of the page before', async ({ page }) => {
  const { files } = await build(page, { pages: [false, true, false] })
  const refs = files['word/document.xml'].split('<w:sectPr>').slice(1).map((s) => /<w:headerReference[^>]+r:id="rIdPart(\d)"/.exec(s)?.[1])
  expect(refs).toEqual([undefined, '1', '2'])
  expect(files['word/header1.xml']).toContain('Republic'); expect(files['word/header2.xml']).not.toContain('<w:t')
})
