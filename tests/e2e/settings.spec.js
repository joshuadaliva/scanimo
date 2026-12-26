import { expect, test } from '@playwright/test'
import { makeScan, openOptions, openScan, readDb } from './helpers'

const button = (page, name, exact = false) => page.getByRole('button', { name, exact })
const dialog = (page) => page.getByRole('dialog')
const choose = async (page, row, option) => { await button(page, row).click(); await dialog(page).getByRole('button', { name: option }).click(); await expect(dialog(page)).toHaveCount(0) }
const open = async (page) => { await page.goto('/#/settings'); await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible() }

// A photo of a coloured paper, big enough to see the difference between the qualities.
const photo = (page) => page.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 3000; c.height = 4000
  const g = c.getContext('2d')
  g.fillStyle = '#2b2a28'; g.fillRect(0, 0, 3000, 4000)
  g.fillStyle = '#e6e2d8'; g.fillRect(150, 200, 2700, 3600)
  g.fillStyle = '#c02020'; g.font = 'bold 60px serif'
  for (let i = 0; i < 36; i++) g.fillText('Some printed red words that fill this whole page here', 330, 480 + i * 90)
  return c.toDataURL('image/jpeg', 0.9).split(',')[1]
}).then((b) => ({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b, 'base64') }))
async function upload(page) {
  await page.goto('/#/')
  await page.locator('input[type=file]').setInputFiles(await photo(page))
  await button(page, 'Next', true).click()
  await button(page, 'Save', true).click()
  await expect(button(page, 'Open page 1')).toBeVisible({ timeout: 20000 })
  return page.evaluate(async () => { const { db } = await import('/src/db.js'); const p = (await db.pages.toArray()).at(-1); return { id: p.id, filter: p.filter, quality: p.quality, long: Math.max(p.w, p.h), bytes: p.result.size, name: (await db.docs.get(p.docId)).name } })
}
// Google's list of models. answer() gives { status, message } for an error.
const google = (page, models = ['gemini-3.6-flash', 'gemini-3.5-flash'], answer = () => ({})) => page.route('https://generativelanguage.googleapis.com/**', async (r) => {
  const a = answer()
  if (a.offline) return r.abort()
  await r.fulfill(a.status ? { status: a.status, json: { error: { message: a.message } } } : { json: { models: models.map((m) => ({ name: `models/${m}`, supportedGenerationMethods: ['generateContent'] })) } })
})

test('every row shows its value, and nothing is wider than a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await open(page)
  for (const [row, value] of [['Paper size', 'A4'], ['Default filter', 'Magic color'], ['Scan quality', 'Balanced'], ['Default export', 'PDF'], ['File name', /Scan \d{4}-\d\d-\d\d/], ['Back up scans', 'Never'], ['Theme', 'Auto']]) await expect(button(page, row)).toContainText(value)
  await expect(page.getByText('No scans yet')).toBeVisible()
  await expect(button(page, /^Version \d+\.\d+(\.\d+)? · /)).toBeVisible()
  for (const row of ['AI scan', 'Paper size', 'Default filter', 'Scan quality', 'Default export', 'File name', 'Back up scans', 'Restore a backup', 'Theme']) {
    await button(page, row).click()
    await expect(dialog(page)).toBeVisible()
    expect(await page.evaluate(() => { const d = document.querySelector('dialog'); return [d.scrollWidth - d.clientWidth, document.documentElement.scrollWidth - innerWidth] })).toEqual([0, 0])
    await button(page, 'Close', true).first().click()
    await expect(dialog(page)).toHaveCount(0)
  }
})
test('choices are still there after a reload', async ({ page }) => {
  await open(page)
  await choose(page, 'Paper size', 'Folio (long)')
  await choose(page, 'Default filter', 'Grayscale')
  await choose(page, 'Scan quality', 'Best')
  await choose(page, 'Default export', 'Image')
  await choose(page, 'Theme', 'Dark')
  await page.reload()
  for (const [row, value] of [['Paper size', 'Folio (long)'], ['Default filter', 'Grayscale'], ['Scan quality', 'Best'], ['Default export', 'Image'], ['Theme', 'Dark']]) await expect(button(page, row)).toContainText(value)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})
test('default filter, file name and small quality are used by a new scan', async ({ page }) => {
  await open(page)
  await choose(page, 'Default filter', 'Grayscale')
  await choose(page, 'Scan quality', 'Small file')
  await button(page, 'File name').click()
  await page.getByLabel('Starts with').fill('Bill')
  await dialog(page).getByRole('button', { name: /^Number/ }).click()
  await expect(dialog(page).getByText('Bill 001')).toBeVisible()
  await button(page, 'Done').click()
  await expect(button(page, 'File name')).toContainText('Bill 001')
  expect(await upload(page)).toMatchObject({ filter: 'gray', quality: 'small', long: 1600, name: 'Bill 001' })
  expect((await upload(page)).name).toBe('Bill 002')
})
test('best quality is bigger than balanced, and editing an old scan keeps its own quality', async ({ page }) => {
  await open(page)
  const normal = await upload(page)
  await open(page); await choose(page, 'Scan quality', 'Best')
  const best = await upload(page)
  expect(normal).toMatchObject({ quality: 'balanced', long: 2400 })
  expect(best.long).toBeGreaterThan(2400)
  expect(best.bytes).toBeGreaterThan(normal.bytes)
  await openScan(page, 1)
  await button(page, 'Open page 1').click(); await button(page, 'Edit', true).click()
  await button(page, 'B&W').click(); await button(page, 'Done', true).click()
  await expect.poll(async () => (await readDb(page, normal.id)).filter).toBe('bw')
  const p = await readDb(page, normal.id)
  expect([p.quality, Math.max(p.w, p.h)]).toEqual(['balanced', 2400])
})
test('default export opens on that format; Word without an AI page becomes PDF', async ({ page }) => {
  const plain = await makeScan(page, 1), ai = await makeScan(page, 1, { ai: [1] })
  const format = async (docId, name) => { await openScan(page, docId); await openOptions(page); await button(page, 'Export', true).click(); await expect(button(page, name, true)).toHaveAttribute('aria-pressed', 'true') }
  await open(page); await choose(page, 'Default export', 'Image'); await format(plain.docId, 'JPG')
  await open(page); await choose(page, 'Default export', 'Word'); await format(ai.docId, 'Word'); await page.reload(); await format(plain.docId, 'PDF')
})
test('paper size: the scan screen starts with it, A5 is only there when chosen', async ({ page }) => {
  const { docId } = await makeScan(page, 1)
  const sizes = page.getByRole('group', { name: 'Paper size' }).getByRole('button')
  await page.goto(`/#/ai/${docId}`); await expect(sizes).toHaveCount(4)
  await open(page); await choose(page, 'Paper size', 'Legal')
  await page.goto(`/#/ai/${docId}`); await expect(sizes).toHaveCount(4); await expect(button(page, /^Legal/)).toHaveAttribute('aria-pressed', 'true')
  await open(page); await choose(page, 'Paper size', 'A5')
  await page.goto(`/#/ai/${docId}`); await expect(sizes).toHaveCount(5); await expect(button(page, /^A5/)).toHaveAttribute('aria-pressed', 'true')
})
test('key: nothing typed, tested, model picked, removed', async ({ page }) => {
  await google(page)
  await open(page)
  await button(page, 'Set up AI scan').click()
  await button(page, 'Test key').click()
  await expect(page.getByLabel('Gemini API key')).toBeFocused()
  await page.getByLabel('Gemini API key').fill('a-test-key')
  await expect(page.getByText('Not tested yet.')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Model' })).toHaveCount(0)
  await button(page, 'Show', true).click()
  await expect(page.getByLabel('Gemini API key')).toHaveAttribute('type', 'text')
  await button(page, 'Test key').click()
  await expect(page.getByText('This key works. AI scan is on.')).toBeVisible()
  await button(page, 'gemini-3.5-flash', true).click()
  await button(page, 'Close', true).click()
  await expect(button(page, 'AI scan is on')).toContainText('gemini-3.5-flash')
  await button(page, 'AI scan is on').click()
  await button(page, 'Remove API key').click(); await button(page, 'Keep key').click()
  await button(page, 'Remove API key').click(); await button(page, 'Remove key').click()
  await expect(page.getByText('API key removed')).toBeVisible()
  await expect(button(page, 'Set up AI scan')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('gemini-key'))).toBeNull()
})
test('key: refused, still marked after a reload; no internet does not blame the key', async ({ page }) => {
  let answer = { status: 400, message: 'API key not valid' }
  await google(page, undefined, () => answer)
  await open(page)
  await button(page, 'Set up AI scan').click()
  await page.getByLabel('Gemini API key').fill('wrong')
  await button(page, 'Test key').click()
  await expect(page.getByText('This key didn’t work.')).toBeVisible()
  await page.reload()
  await button(page, 'AI scan is off').click()
  answer = { offline: true }
  await page.getByLabel('Gemini API key').fill('another')
  await button(page, 'Test key').click()
  await expect(page.getByText('No connection to Gemini')).toBeVisible()
  await button(page, 'Close', true).click()
  await expect(button(page, 'Finish setting up AI scan')).toBeVisible()
})
test('key: the chosen model is not available for it', async ({ page }) => {
  await google(page, ['gemini-2.5-flash'])
  await open(page)
  await button(page, 'Set up AI scan').click()
  await page.getByLabel('Gemini API key').fill('k'); await button(page, 'Test key').click()
  await expect(page.getByText('gemini-3.6-flash is not available for it')).toBeVisible()
  await button(page, 'gemini-2.5-flash', true).click()
  await expect(page.getByText('This key works. AI scan is on.')).toBeVisible()
})
test('coming from Scan with AI: the key opens by itself and leads back', async ({ page }) => {
  await google(page)
  const { docId } = await makeScan(page, 1)
  await page.goto(`/#/ai/${docId}`)
  await page.getByRole('link', { name: 'Open Settings' }).click()
  await page.getByLabel('Gemini API key').fill('k'); await button(page, 'Test key').click()
  await dialog(page).getByRole('button', { name: 'Back to Scan with AI' }).click()
  await expect(button(page, /Scan .* with AI/)).toBeEnabled()
})
test('backup, then restore on an empty phone, twice', async ({ page, browser }) => {
  await makeScan(page, 2)
  await open(page)
  await expect(page.getByText(/^1 scan, [\d.]+ (KB|MB)$/)).toBeVisible()
  await expect(button(page, 'File name')).toHaveText(/^File nameScan \d{4}-\d\d-\d\d$/) // no (2) that would be cut off
  await button(page, 'Back up scans').click()
  const [file] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save' }).click()])
  await expect(page.getByText('Backup made.')).toBeVisible()
  await button(page, 'Done').click()
  await expect(button(page, 'Back up scans')).toContainText('Today')
  const path = await file.path()
  const other = await (await browser.newContext({ serviceWorkers: 'block' })).newPage()
  await other.goto('http://localhost:5199/#/settings')
  for (const said of ['1 scan restored.', '1 scan already here.']) {
    await button(other, 'Restore a backup').click()
    await other.locator('input[type=file]').setInputFiles(path)
    await expect(other.getByText(said)).toBeVisible()
    await button(other, 'Done').click()
  }
  await expect(other.getByText(/^1 scan, /)).toBeVisible()
  await other.context().close()
})
test('backup with no scans, and a wrong file to restore', async ({ page }) => {
  await open(page)
  await button(page, 'Back up scans').click()
  await expect(page.getByText('No scans to back up yet.')).toBeVisible()
  await button(page, 'Done').click()
  await button(page, 'Restore a backup').click()
  await page.locator('input[type=file]').setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') })
  await expect(dialog(page).getByRole('status')).toHaveClass(/danger/)
  await expect(button(page, 'Choose backup file')).toBeEnabled()
})
test('A5: scanned with AI, built and exported in that size', async ({ page }) => {
  const reply = { texts: [{ box_2d: [100, 300, 160, 700], text: 'Hello', font: 'times', bold: false, italic: false, underline: false, align: 'left', color: '#000000', unsure: [] }], tables: [], lines: [], boxes: [], images: [] }
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'k'); localStorage.setItem('gemini-key-works', 'yes'); localStorage.setItem('paper', 'a5') })
  await page.route('https://generativelanguage.googleapis.com/**', (r) => r.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] } }))
  const { docId, ids } = await makeScan(page, 1)
  await page.goto(`/#/ai/${docId}`); await button(page, 'Scan 1 page with AI').click()
  await expect(page.getByText('AI page, A5')).toBeVisible({ timeout: 15000 })
  const { ai } = await readDb(page, ids[0])
  expect([Math.round(Math.min(ai.W, ai.H)), Math.round(Math.max(ai.W, ai.H))]).toEqual([420, 595])
  const box = await page.evaluate(async (id) => {
    const { db } = await import('/src/db.js'), { makeFiles } = await import('/src/export.js'), { PDFDocument } = await import('/node_modules/.vite/deps/pdf-lib.js')
    const { files } = await makeFiles([{ ...(await db.pages.get(id)), n: 1 }], 'pdf', 'x', true)
    const s = (await PDFDocument.load(await files[0].arrayBuffer())).getPage(0).getSize()
    return [Math.round(s.width), Math.round(s.height)]
  }, ids[0])
  expect(box).toEqual([420, 595])
})

test('the key is locked while the AI reads, and opens again when it is done', async ({ page }) => {
  let hold = true
  const text = { text: 'Hello page', box_2d: [100, 100, 130, 500], font: 'times', bold: false, italic: false, underline: false, align: 'left', color: '#000000', unsure: [] }
  const reply = JSON.stringify({ texts: [text], tables: [], lines: [], boxes: [], images: [], header_end: 0, footer_start: 1000 })
  await page.route('https://generativelanguage.googleapis.com/**', async (r) => {
    while (hold) await new Promise((f) => setTimeout(f, 50))
    await r.fulfill({ json: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: reply }] } }] } }).catch(() => {})
  })
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'k'); localStorage.setItem('gemini-key-works', 'yes') })
  const { docId, ids } = await makeScan(page, 1)
  await page.evaluate(async ([docId, id]) => { const { addPages } = await import('/src/ai/job.js'); addPages(docId, [{ id, n: 1 }], { paper: 'a4', model: 'gemini-3.6-flash', matchFonts: true, keepImages: true }); location.hash = '#/settings' }, [docId, ids[0]])
  await page.getByRole('button', { name: /AI is reading your pages/ }).click()
  await expect(page.getByRole('dialog', { name: 'Your key is in use' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'See progress' })).toBeVisible()
  await expect(page.getByLabel('Gemini API key')).toHaveCount(0)
  await page.keyboard.press('Escape')
  hold = false
  await page.getByRole('button', { name: /AI scan is on/ }).click()
  await expect(page.getByRole('button', { name: 'Remove API key' })).toBeVisible()
})
test('Privacy & Terms opens from Settings and goes back', async ({ page }) => {
  await page.goto('/#/settings')
  await page.getByRole('button', { name: 'Privacy & Terms' }).click()
  await expect(page.getByRole('heading', { name: 'Privacy & Terms' })).toBeInViewport()
  await expect(page.getByRole('heading', { name: 'Terms of use' })).toBeAttached()
  await page.getByRole('button', { name: 'Back to Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
})
