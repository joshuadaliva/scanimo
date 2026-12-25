import { expect, test } from '@playwright/test'

const W = 1000, H = 1414, X = [120, 320, 880], Y = [300, 420, 540, 660, 780]
// A page with a table, turned a bit, scanned with the app's own code
const scan = (page, deg) => page.evaluate(async ({ deg, W, H, X, Y }) => {
  const cv = await import('/src/cv.js'), { saveDraft } = await import('/src/draft.js'), { pagesOf } = await import('/src/db.js')
  const c = cv.newCanvas(W, H), g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.translate(W / 2, H / 2); g.rotate((deg * Math.PI) / 180); g.translate(-W / 2, -H / 2)
  g.fillStyle = '#111'
  for (const y of Y) g.fillRect(X[0], y - 1, X[2] - X[0], 3)
  for (const x of X) g.fillRect(x - 1, Y[0], 3, Y[4] - Y[0])
  g.font = '26px serif'
  Y.slice(0, 4).forEach((y, i) => { g.fillText(`A-1${i + 1}`, X[0] + 12, y + 34); g.fillText('The first line of this cell', X[1] + 12, y + 34); g.fillText('and then a second one', X[1] + 12, y + 70) })
  const docId = await saveDraft({ photo: c, corners: cv.WHOLE, rotation: 0, filter: 'original', flat: null })
  return { docId, id: (await pagesOf(docId))[0].id }
}, { deg, W, H, X, Y })
// Boxes as they are on the straight page. A-12 and A-13 come back as one text.
const at = (x0, y0, x1, y1) => [(y0 / H) * 1000, (x0 / W) * 1000, (y1 / H) * 1000, (x1 / W) * 1000].map(Math.round)
const T = (text, box_2d) => ({ text, box_2d, font: 'times', bold: false, italic: false, underline: false, align: 'left', color: '#000000', unsure: [] })
const reply = {
  texts: [T('A-11', at(132, 316, 185, 336)), T('A-12\nA-13', at(132, 436, 185, 576)), T('A-14', at(132, 676, 185, 696)), ...Y.slice(0, 4).map((y) => T('The first line of this cell\nand then a second one', at(332, y + 16, 610, y + 74)))],
  tables: [{ col_edges: X.map((x) => x), row_edges: Y.map((y) => (y / H) * 1000), border: 'all', cells: [] }], lines: [], boxes: [], images: [],
}
// How many pixels the table line at about y goes up or down between two places
const slope = (page, src, y) => page.evaluate(async ({ src, y }) => {
  const im = new Image(); im.src = src; await im.decode()
  const c = document.createElement('canvas'); c.width = 1000; c.height = 1414; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 1000, 1414)
  const top = (x) => { const d = g.getImageData(x, y - 60, 60, 120).data; for (let r = 0; r < 120; r++) { let n = 0; for (let k = 0; k < 60; k++) n += d[(r * 60 + k) * 4] < 150; if (n > 25) return r } return 999 }
  return Math.abs(top(800) - top(640))
}, { src, y })
async function read(page, deg) {
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'test'); localStorage.setItem('gemini-key-works', 'yes') })
  let sent
  await page.route('https://generativelanguage.googleapis.com/**', async (r) => {
    sent = /"data":\s*"([^"]+)"/.exec(r.request().postData())[1]
    await r.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] } })
  })
  await page.goto('/')
  const { docId, id } = await scan(page, deg)
  const before = await page.evaluate(async (id) => (await (await import('/src/db.js')).db.pages.get(id)).result.size, id)
  await page.goto(`/#/ai/${docId}`)
  await page.getByRole('button', { name: 'Scan 1 page with AI' }).click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible({ timeout: 20000 })
  const saved = await page.evaluate(async (id) => { const p = await (await import('/src/db.js')).db.pages.get(id); return { size: p.result.size, scan: p.ai.scan?.size, texts: p.ai.items.filter((i) => i.type === 'text').map((i) => [i.text, i.base / p.ai.H]) } }, id)
  return { docId, id, before, saved, sent: `data:image/jpeg;base64,${sent}` }
}

test('a tilted table is straight for the AI and on the Check screen, and the saved scan stays the same', async ({ page }) => {
  const r = await read(page, 2.2)
  expect(await slope(page, r.sent, 420)).toBeLessThanOrEqual(1)
  expect(r.saved.size).toBe(r.before)
  const shown = await page.locator('svg image').evaluate(async (i) => { const b = await (await fetch(i.getAttribute('href'))).blob(); return new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b) }) })
  expect(await slope(page, shown, 420)).toBeLessThanOrEqual(1)
  const original = await page.evaluate(async (id) => { const b = (await (await import('/src/db.js')).db.pages.get(id)).result; return new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b) }) }, r.id)
  expect(await slope(page, original, 540)).toBeGreaterThan(4)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tilt.png` })
})
test('two rows that the AI read as one go to their own rows', async ({ page }) => {
  const { saved } = await read(page, -1.8)
  const y = Object.fromEntries(saved.texts.filter((t) => /^A-/.test(t[0])).map(([t, b]) => [t, b * H]))
  expect(Object.keys(y).sort()).toEqual(['A-11', 'A-12', 'A-13', 'A-14'])
  Y.slice(0, 4).forEach((top, i) => { expect(y[`A-1${i + 1}`]).toBeGreaterThan(top); expect(y[`A-1${i + 1}`]).toBeLessThan(Y[i + 1]) })
})
test('a straight page is sent as it is, and no second picture is kept', async ({ page }) => {
  const r = await read(page, 0)
  expect(r.saved.scan).toBe(undefined)
  expect(await slope(page, r.sent, 420)).toBeLessThanOrEqual(1)
})
test('the straight picture survives an edit, a backup and a restore', async ({ page }) => {
  const r = await read(page, 2)
  expect(r.saved.scan).toBeGreaterThan(1000)
  await page.getByRole('button', { name: 'Looks right' }).click()
  const back = await page.evaluate(async (id) => {
    const { db } = await import('/src/db.js'), { makeBackup, restoreBackup } = await import('/src/backup.js')
    const file = await makeBackup(), kept = (await db.pages.get(id)).ai.scan?.size
    await db.pages.clear(); await db.docs.clear()
    await restoreBackup(file)
    const p = (await db.pages.toArray())[0]
    return { kept, restored: p.ai.scan.size, type: p.ai.scan.type, checked: p.ai.checked }
  }, r.id)
  expect(back).toEqual({ kept: r.saved.scan, restored: r.saved.scan, type: 'image/jpeg', checked: true })
})
test('export of a straightened page still works as Word, PDF and image', async ({ page }) => {
  const r = await read(page, 2)
  const sizes = await page.evaluate(async (id) => { const { db } = await import('/src/db.js'), { makeFiles } = await import('/src/export.js'); const p = await db.pages.get(id), out = []; for (const k of ['docx', 'pdf', 'jpg']) out.push((await makeFiles([{ ...p, n: 1 }], k, 'x', true)).files[0].size); return out }, r.id)
  for (const s of sizes) expect(s).toBeGreaterThan(2000)
})
