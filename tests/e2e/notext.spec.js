import { expect, test } from '@playwright/test'
import { readDb } from './helpers'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const sheet = (page) => page.getByRole('dialog', { name: 'No text found' })
// A photo as a file. words = a paper with text on a dark table, wall = a wall with a window, blur = the paper, not sharp
const photo = async (page, kind) => ({ name: `${kind}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(await page.evaluate(async (kind) => {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 900; c.height = 1200
  if (kind === 'wall') { g.fillStyle = '#dfe9e8'; g.fillRect(0, 0, 900, 1200); g.fillStyle = '#9dbdb9'; g.fillRect(230, 380, 700, 520); g.fillStyle = '#6f8a88'; g.fillRect(200, 340, 40, 900); g.fillRect(200, 880, 700, 34) } else {
    g.fillStyle = '#3b3a38'; g.fillRect(0, 0, 900, 1200); g.fillStyle = '#e8e7e9'; g.fillRect(90, 120, 720, 960)
    if (kind === 'words') { g.fillStyle = '#1a1a1a'; g.font = '30px serif'; for (let i = 0; i < 14; i++) g.fillText('Some printed words on this paper', 170, 240 + i * 55) }
  }
  return [...new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.95))).arrayBuffer())]
}, kind)) })
const upload = async (page, ...kinds) => {
  const files = []
  for (const k of kinds) files.push(await photo(page, k))
  await page.locator('input[type=file]').first().setInputFiles(files)
}
// Every request to Gemini is counted
const gemini = async (page) => {
  const log = []
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'test'); localStorage.setItem('gemini-key-works', 'yes') })
  await page.route('https://generativelanguage.googleapis.com/**', async (r) => { log.push(1); await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ json: { candidates: [{ content: { parts: [{ text: '{"texts":[],"tables":[],"lines":[],"boxes":[],"images":[]}' }] } }] } }).catch(() => {}) })
  return log
}
const slowCheck = (page, ms) => page.route('**/src/ai/words.js*', async (r) => { await new Promise((ok) => setTimeout(ok, ms)); await r.continue() })
const pageId = (page) => Number(/view\/(\d+)/.exec(page.url())[1])

test('a photo without text: it says so right after the photo, and it can be scanned again', async ({ page }) => {
  await page.goto('/'); await upload(page, 'wall')
  await expect(page.getByRole('heading', { name: 'Adjust corners' })).toBeVisible()
  await expect(sheet(page)).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notext.png` })
  await sheet(page).getByRole('button', { name: 'Scan again' }).click()
  await expect(page).toHaveURL(/camera/)
})
test('keep it: the page is saved, and Scan with AI does not ask again', async ({ page }) => {
  const log = await gemini(page)
  await page.goto('/'); await upload(page, 'wall')
  await sheet(page).getByRole('button', { name: 'Keep it' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Adjust corners' })).toBeVisible() // the corners can still be moved
  await button(page, 'Next').click(); await expect(page).toHaveURL(/view/)
  const { docId, textOk } = await readDb(page, pageId(page)); expect(textOk).toBe('kept')
  await page.goto(`/#/ai/${docId}`); await button(page, 'Scan 1 page with AI').click()
  await expect.poll(() => log.length).toBe(1)
})
test('closing the message keeps the photo too', async ({ page }) => {
  await page.goto('/'); await upload(page, 'wall')
  await sheet(page).getByRole('button', { name: 'Close' }).click()
  await page.waitForTimeout(500); await expect(sheet(page)).toHaveCount(0)
  await button(page, 'Next').click(); await expect(page).toHaveURL(/view/)
})
test('a paper with text: no message, and it is remembered', async ({ page }) => {
  await page.goto('/'); await upload(page, 'words')
  await expect(button(page, 'Next')).toBeEnabled(); await page.waitForTimeout(2500)
  await expect(sheet(page)).toHaveCount(0)
  await button(page, 'Next').click(); await expect(page).toHaveURL(/view/)
  expect((await readDb(page, pageId(page))).textOk).toBe('found')
})
test('an empty paper counts as no text', async ({ page }) => {
  await page.goto('/'); await upload(page, 'empty')
  await expect(sheet(page)).toBeVisible()
})
test('Next before the check is done: it asks first, and Keep it goes on by itself', async ({ page }) => {
  await slowCheck(page, 1500)
  await page.goto('/'); await upload(page, 'wall')
  await button(page, 'Next').click()
  await expect(button(page, 'Next')).toBeDisabled()
  await expect(sheet(page)).toBeVisible(); await expect(page).toHaveURL(/crop/)
  await sheet(page).getByRole('button', { name: 'Keep it' }).click()
  await expect(page).toHaveURL(/view/)
  expect((await readDb(page, pageId(page))).textOk).toBe('kept')
})
test('a very slow phone: Next does not wait forever, and Scan with AI still checks the page', async ({ page }) => {
  await gemini(page); await slowCheck(page, 9000)
  await page.goto('/'); await upload(page, 'wall')
  await button(page, 'Next').click()
  await expect(page).toHaveURL(/view/, { timeout: 8000 })
  const { docId, textOk } = await readDb(page, pageId(page)); expect(textOk).toBeUndefined()
  await page.goto(`/#/ai/${docId}`); await button(page, 'Scan 1 page with AI').click()
  await expect(page.getByRole('heading', { name: 'No text found on page 1' })).toBeVisible({ timeout: 20000 })
})
test('the check cannot run: the photo is just saved', async ({ page }) => {
  await page.route('**/src/ai/words.js*', (r) => r.abort())
  await page.goto('/'); await upload(page, 'wall')
  await button(page, 'Next').click(); await expect(page).toHaveURL(/view/)
})
test('leaving while it checks: no message on another screen', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message))
  await slowCheck(page, 1500)
  await page.goto('/'); await upload(page, 'wall')
  await button(page, 'Dismiss').click(); await button(page, 'Back').click(); await page.waitForTimeout(2500)
  await expect(page.getByRole('dialog')).toHaveCount(0); expect(errors).toEqual([])
})
test('a finger on a corner is not interrupted', async ({ page }) => {
  await slowCheck(page, 1500)
  await page.goto('/'); await upload(page, 'wall')
  const b = await page.getByRole('button', { name: /^Top left corner/ }).boundingBox()
  await page.mouse.move(b.x + 22, b.y + 22); await page.mouse.down(); await page.mouse.move(b.x + 40, b.y + 40)
  await page.waitForTimeout(3000); await expect(sheet(page)).toHaveCount(0)
  await page.mouse.up(); await expect(sheet(page)).toBeVisible()
})
test('many photos at once: nothing stops, and only the page without text is marked', async ({ page }) => {
  const log = await gemini(page)
  await page.goto('/'); await upload(page, 'words', 'wall')
  await expect(button(page, 'Open page 2. No text')).toBeVisible({ timeout: 20000 })
  await expect(button(page, 'Open page 1')).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notext-many.png` })
  const docId = Number(/doc\/(\d+)/.exec(page.url())[1])
  // It was not asked about yet, so Scan with AI does.
  await button(page, 'Scan with AI').click(); await button(page, 'Scan 2 pages with AI').click()
  await expect(page.getByRole('heading', { name: 'No text found on page 2' })).toBeVisible(); expect(log).toHaveLength(0)
  await page.goto(`/#/doc/${docId}`)
  await button(page, 'Open page 2. No text').click()
  const ask = page.getByRole('dialog', { name: 'No text on page 2' }); await expect(ask).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notext-ask.png` })
  await ask.getByRole('button', { name: 'Keep it' }).click()
  await expect(button(page, 'Open page 2')).toBeVisible()
  await button(page, 'Scan with AI').click(); await button(page, 'Scan 2 pages with AI').click()
  await expect.poll(() => log.length).toBeGreaterThan(0)
})
test('many photos: retake leads to the camera for that page', async ({ page }) => {
  await page.goto('/'); await upload(page, 'words', 'wall')
  await button(page, 'Open page 2. No text').click({ timeout: 20000 })
  await page.getByRole('dialog').getByRole('button', { name: 'Retake' }).click()
  await expect(page).toHaveURL(/camera\?doc=\d+&page=\d+/)
})
test('a saved page: its corners can be changed without the message, and its text is looked for again', async ({ page }) => {
  await page.goto('/'); await upload(page, 'words')
  await button(page, 'Next').click(); await expect(page).toHaveURL(/view/)
  const id = pageId(page)
  const save = (move) => page.evaluate(async ({ id, move }) => { const d = await import('/src/draft.js'), { db } = await import('/src/db.js'); d.openPage(await db.pages.get(id), 1); const x = d.getDraft(); if (move) d.setCorners(x, x.corners.map((p, i) => (i ? p : { x: p.x + 0.05, y: p.y + 0.05 }))); else x.filter = 'gray'; await d.saveDraft(x); d.clearDraft(); return (await db.pages.get(id)).textOk }, { id, move })
  expect(await save(false)).toBe('found') // only another look
  expect(await save(true)).toBeUndefined()
  await button(page, 'Edit').click(); await button(page, 'Adjust corners').click()
  await expect(page.getByRole('heading', { name: 'Adjust corners' })).toBeVisible(); await page.waitForTimeout(1500)
  await expect(sheet(page)).toHaveCount(0)
})
