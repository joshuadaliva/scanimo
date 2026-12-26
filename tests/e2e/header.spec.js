import { expect, test } from '@playwright/test'
import { makeScan, readDb } from './helpers'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const LINES = ['Republic of Somewhere', 'Province of Here', 'FARMERS ASSOCIATION']
// An AI page like a letterhead. o: { logo, parts, table }
async function open(page, o = {}) {
  const { ids, docId } = await makeScan(page, 1, { ai: [1] })
  await page.evaluate(async ({ id, o, LINES }) => {
    const { db } = await import('/src/db.js'), { newCanvas, toBlob } = await import('/src/cv.js')
    const c = newCanvas(80, 80), g = c.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, 80, 80); g.fillStyle = '#2a6fb0'; g.beginPath(); g.arc(40, 40, 36, 0, 7); g.fill()
    const text = (id, text, base, more) => ({ id, type: 'text', text, font: 'arial', bold: false, italic: false, underline: false, align: 'center', color: '#000000', unsure: [], size: 11, x: 150, w: 300, base, lh: 13, ...more })
    const { ai } = await db.pages.get(id), blob = await toBlob(c)
    const items = [...(o.logo === false ? [] : [{ id: 'logo', type: 'image', kind: 'logo', x: 60, y: 50, w: 56, h: 56, blob }]), ...LINES.map((t, i) => text(`h${i}`, t, 68 + i * 14)), text('title', 'FINANCIAL REPORT', 160, { size: 16 }), text('date', 'March 17', 190), text('body', 'Beginning balance', 420, { align: 'left', x: 60 })]
    const tables = o.table ? [{ id: 't1', xs: [60, 500], ys: [220, 260, 300], border: 'all', owner: [['0,0'], ['1,0']] }] : []
    await db.pages.update(id, { ai: { ...ai, items, tables, parts: o.parts } })
  }, { id: ids[0], o, LINES })
  await page.goto(`/#/doc/${docId}`)
  await page.goto(`/#/edit/${ids[0]}`)
  await page.reload()
  await expect(page.getByRole('img', { name: 'AI page' })).toBeVisible()
  return ids[0]
}
const slider = (page) => page.getByRole('slider', { name: 'End of the header' })
// The words in the header of the Word file, and those in the page itself
const word = (page, id) => page.evaluate(async (id) => {
  const { db } = await import('/src/db.js'), { makeFiles } = await import('/src/export.js'), { readZip } = await import('/src/zip.js')
  const zip = await readZip((await makeFiles([{ ...(await db.pages.get(id)), n: 1 }], 'docx', 'x', true)).files[0]), out = { header: '', body: '', pictures: 0 }
  for (const [name, f] of zip) { const x = /header1.xml$|document.xml$/.test(name) && (await f.text()); if (!x) continue; const t = [...x.matchAll(/<w:t[ >][^<]*<|<w:t>[^<]*</g)].map((m) => m[0].replace(/<[^>]*>|</g, '')).join('|'); if (/header/.test(name)) { out.header = t; out.pictures = x.split('<pic:pic').length - 1 } else out.body = t }
  return out
}, id)
const saved = async (page, id) => { await button(page, 'Done').click(); await expect(page.getByRole('heading', { name: 'Edit page' })).toHaveCount(0); return (await readDb(page, id)).ai }
const dragLine = async (page, dy) => {
  const b = await slider(page).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy / 2, { steps: 4 }); await page.mouse.move(x, y + dy, { steps: 4 }); await page.mouse.up()
}
const unit = async (page) => (await page.getByRole('img', { name: 'AI page' }).boundingBox()).width / 595.28

test('an older page: the header is found and shown, and it is what Word gets', async ({ page }) => {
  const id = await open(page)
  await expect(button(page, 'Header')).toBeVisible()
  await expect(button(page, 'Add header')).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/head1.png` })
  const w = await word(page, id)
  for (const l of LINES) { expect(w.header).toContain(l); expect(w.body).not.toContain(l) }
  expect(w.pictures).toBe(1); expect(w.body).toContain('FINANCIAL REPORT')
  await saved(page, id)
  expect((await readDb(page, id)).ai.parts).toBeUndefined() // only looking changes nothing
})
test('drag the line down: the title goes in too, undo and redo, and it is still there after a restart', async ({ page }) => {
  const id = await open(page)
  await button(page, 'Header').click()
  await expect(page.getByRole('heading', { name: 'Header' })).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/head2.png` })
  const before = Number(await slider(page).getAttribute('aria-valuenow'))
  await dragLine(page, 62 * await unit(page))
  await expect.poll(async () => Number(await slider(page).getAttribute('aria-valuenow'))).toBeGreaterThan(160)
  await button(page, 'Undo').click()
  await expect(slider(page)).toHaveAttribute('aria-valuenow', String(before))
  await button(page, 'Redo').click()
  await button(page, 'OK').click()
  await expect(slider(page)).toHaveCount(0)
  await page.waitForTimeout(600); await page.reload()
  await expect(button(page, 'Header')).toBeVisible()
  const w = await word(page, id)
  expect(w.header).toContain('FINANCIAL REPORT'); expect(w.header).not.toContain('March 17'); expect(w.body).toContain('March 17')
})
test('no header: everything is in the page, and it can be added again', async ({ page }) => {
  const id = await open(page)
  await button(page, 'Header').click()
  await button(page, 'No header').click()
  await expect(button(page, 'Header')).toHaveCount(0)
  await page.waitForTimeout(600)
  let w = await word(page, id)
  expect(w.header).toBe(''); for (const l of LINES) expect(w.body).toContain(l)
  await button(page, 'Add header').click()
  await expect(slider(page)).toBeVisible()
  await page.waitForTimeout(600)
  w = await word(page, id)
  expect(w.header).toContain(LINES[2]); expect(w.header).not.toContain('FINANCIAL')
})
test('no logo and nothing detected: the user adds it', async ({ page }) => {
  const id = await open(page, { logo: false })
  await expect(button(page, 'Header')).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/head3.png` })
  await button(page, 'Add header').click()
  const { parts } = await saved(page, id)
  expect(parts.fixed).toBe(true)
  expect((await word(page, id)).header).toContain(LINES[0])
})
test('the line cannot go on a table, and never cuts through words', async ({ page }) => {
  const id = await open(page, { table: true })
  await button(page, 'Header').click()
  await dragLine(page, 260)
  const at = () => slider(page).getAttribute('aria-valuenow').then(Number)
  expect(await at()).toBeLessThan(220); expect(await at()).toBeGreaterThan(190)
  await slider(page).focus()
  await page.keyboard.press('ArrowUp')
  expect(await at()).toBeLessThan(188); expect(await at()).toBeGreaterThan(160)
  await page.keyboard.press('ArrowUp')
  expect(await at()).toBeLessThan(150); expect(await at()).toBeGreaterThan(98)
  expect((await saved(page, id)).parts.fixed).toBe(true)
})
test('editing a text keeps the header that was shown, also when its logo is deleted', async ({ page }) => {
  const id = await open(page)
  const u = await unit(page), b = await page.getByRole('img', { name: 'AI page' }).boundingBox()
  await page.mouse.click(b.x + 88 * u, b.y + 90 * u)
  await button(page, 'Delete picture').click()
  await expect(button(page, 'Header')).toBeVisible()
  await saved(page, id)
  const w = await word(page, id)
  for (const l of LINES) expect(w.header).toContain(l)
  expect(w.pictures).toBe(0)
})
test('words can still be picked while a header is there', async ({ page }) => {
  await open(page)
  await button(page, 'Header').click()
  await page.waitForTimeout(400) // the page glides when the panel opens
  const u = await unit(page), b = await page.getByRole('img', { name: 'AI page' }).boundingBox()
  await page.mouse.click(b.x + 300 * u, b.y + 155 * u)
  await expect(slider(page)).toHaveCount(0)
  await expect(button(page, 'Delete text')).toBeVisible()
})
