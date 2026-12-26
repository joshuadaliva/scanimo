import { expect, test } from '@playwright/test'

// Builds the same page in the background and the old way, and compares them. o: { filter, tilt, broken }
const both = (page, o) => page.evaluate(async (o) => {
  const cv = await import('/src/cv.js'), old = { ...(await import('/src/ai/build.js')), ...(await import('/src/ai/prepare.js')) }, now = await import('/src/ai/builder.js')
  const c = cv.newCanvas(1000, 1414), g = c.getContext('2d')
  g.fillStyle = '#fbf9f6'; g.fillRect(0, 0, 1000, 1414)
  if (o.tilt) { g.translate(500, 700); g.rotate(0.012); g.translate(-500, -700) }
  g.fillStyle = '#2a6fb0'; g.beginPath(); g.arc(150, 130, 50, 0, 7); g.fill()
  const texts = [], T = (text, x, y, color = '#1a1a1a') => { g.fillStyle = color; g.font = '26px serif'; g.fillText(text, x, y); const w = g.measureText(text).width; texts.push({ text, box_2d: [(y - 20) / 1.414, x, (y + 6) / 1.414, x + w].map(Math.round), font: 'times', bold: false, italic: false, underline: false, align: 'left', color: '#000000', unsure: [] }) }
  T('Office of the Mayor', 400, 120); T('Main Street 12', 420, 155); T('Total 39,067.90', 120, 330, '#c01822')
  g.fillStyle = '#111'; for (let i = 0; i < 9; i++) { g.fillRect(100, 420 + i * 60, 800, 2); T(`Row number ${i} with some words`, 120, 460 + i * 60) }
  g.fillRect(100, 420, 2, 482); g.fillRect(900, 420, 2, 482)
  g.strokeStyle = '#223a9a'; g.lineWidth = 4; g.beginPath(); g.moveTo(600, 1200); g.bezierCurveTo(650, 1100, 700, 1300, 800, 1180); g.stroke()
  const reply = { texts, tables: [], lines: [], boxes: [], images: [{ kind: 'logo', box_2d: [55, 98, 128, 202] }, { kind: 'signature', box_2d: [800, 590, 870, 810] }], header_end: 120, footer_start: 1000 }
  const p = { id: 1, w: 1000, h: 1414, filter: o.filter, result: await cv.toBlob(c, 0.9), extra: () => {} /* cannot be sent to a worker */ }
  const opts = { paper: 'a4', matchFonts: true, keepImages: true, model: 'x' }
  if (o.broken) reply.texts[0].box_2d = null
  const pixels = async (b) => { const q = await cv.readPhoto(b); return { w: q.width, h: q.height, d: q.getContext('2d').getImageData(0, 0, q.width, q.height).data } }
  const off = async (a, b) => { if (!a || !b) return a === b ? 0 : 999; const [x, y] = [await pixels(a), await pixels(b)]; if (x.w !== y.w || x.h !== y.h) return 999; let most = 0; for (let i = 0; i < x.d.length; i++) most = Math.max(most, Math.abs(x.d[i] - y.d[i])); return most }
  const plain = (ai) => JSON.stringify({ ...ai, items: ai.items.map(({ blob, ...i }) => i) })
  const [a, b] = [await old.buildPage(reply, p, opts), await now.buildPage(reply, p, opts)], [m, n] = [await old.preparePage(p.result), await now.preparePage(p.result)]
  return { same: plain(a) === plain(b), a: plain(a), b: plain(b), pictures: await Promise.all(a.items.filter((i) => i.blob).map((i) => off(i.blob, b.items.find((j) => j.id === i.id)?.blob))), jpg: await off(m.jpg, n.jpg), scan: [!!m.scan, await off(m.scan, n.scan)] }
}, o)

for (const [name, o] of Object.entries({ 'a normal page': { filter: 'magic' }, 'an unfiltered photo': { filter: 'original' }, 'a tilted page': { filter: 'magic', tilt: true } })) {
  test(`the background gives the same page as before: ${name}`, async ({ page }) => {
    const workers = []; page.on('worker', (w) => workers.push(w.url()))
    await page.goto('/')
    const r = await both(page, o)
    expect(workers.some((u) => u.includes('build-worker'))).toBe(true)
    expect(r.b).toBe(r.a)
    expect(r.pictures).toHaveLength(2)
    for (const p of [...r.pictures, r.jpg, r.scan[1]]) expect(p).toBeLessThan(4)
    expect(r.scan[0]).toBe(!!o.tilt)
  })
}
for (const [name, script] of Object.entries({
  'cannot draw in the background': () => { delete window.OffscreenCanvas },
  'has no background workers for this': () => { const W = window.Worker; window.Worker = function (u, o) { if (String(u).includes('build-worker')) throw new Error('no'); return new W(u, o) } },
  'stops it halfway': () => { const W = window.Worker; window.Worker = function (u, o) { const w = new W(u, o); if (String(u).includes('build-worker')) w.postMessage = () => setTimeout(() => w.onerror({}), 50); return w } },
})) {
  test(`a phone that ${name} still builds the page`, async ({ page }) => {
    await page.addInitScript(script)
    await page.goto('/')
    const r = await both(page, { filter: 'original' })
    expect(r.b).toBe(r.a)
  })
}
test('problems with a page keep their kind, so the app says the right thing', async ({ page }) => {
  await page.goto('/')
  const kinds = await page.evaluate(async () => {
    const { buildPage } = await import('/src/ai/builder.js'), cv = await import('/src/cv.js'), p = { w: 100, h: 140, filter: 'magic', result: await cv.toBlob(cv.newCanvas(100, 140)) }, o = { paper: 'a4', matchFonts: true, keepImages: true }
    return Promise.all([{ texts: [], images: [] }, {}].map((r) => buildPage(r, p, o).then(() => 'fine', (e) => [e.kind, e.message])))
  })
  expect(kinds.map((k) => k[0])).toEqual(['empty', 'busy']); expect(kinds[0][1]).toContain('No text')
})
