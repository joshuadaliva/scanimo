import { expect, test } from '@playwright/test'
import { makeScan, readDb } from './helpers'

const reply = { texts: [{ box_2d: [100, 300, 160, 700], text: 'Hello from the test', font: 'times', bold: false, italic: false, underline: false, align: 'left', color: '#000000', unsure: [] }], tables: [], lines: [], boxes: [], images: [] }
// Stands in for Google. answer(n) decides about the nth request.
async function gemini(page, answer = () => ({})) {
  const log = { count: 0, now: 0, most: 0 }
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'test'); localStorage.setItem('gemini-key-works', 'yes') })
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const a = answer(++log.count)
    log.most = Math.max(log.most, ++log.now)
    await new Promise((ok) => setTimeout(ok, a.wait ?? 300))
    log.now--
    await route.fulfill(a.status ? { status: a.status, json: { error: { message: a.message || 'x' } } } : { json: { candidates: [{ content: { parts: [{ text: JSON.stringify(a.empty ? { ...reply, texts: [] } : reply) }] } }] } }).catch(() => {})
  })
  return log
}
const button = (page, name) => page.getByRole('button', { name })
const start = async (page, docId, n) => { await page.goto(`/#/ai/${docId}`); await button(page, `Scan ${n} ${n === 1 ? 'page' : 'pages'} with AI`).click(); await expect(page).toHaveURL(/\/run$/) }

test('the setup screen is unchanged: no speed choice', async ({ page }) => {
  await gemini(page)
  const { docId } = await makeScan(page, 4)
  await page.goto(`/#/ai/${docId}`)
  await expect(button(page, 'Scan 4 pages with AI')).toBeVisible()
  await expect(page.getByRole('switch')).toHaveCount(2)
  await expect(page.getByText('Speed')).toHaveCount(0)
})
test('four pages, two at a time, then the first one is shown for checking', async ({ page }) => {
  const log = await gemini(page, () => ({ wait: 700 }))
  const { docId, ids } = await makeScan(page, 4)
  await start(page, docId, 4)
  await expect(page.getByText('Gemini is reading it')).toHaveCount(2)
  await expect(page.getByText('Waiting')).toHaveCount(2)
  await expect(page.getByText('2 of 4 pages ready')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible({ timeout: 15000 })
  expect(log).toMatchObject({ count: 4, most: 2 })
  for (const id of ids) expect((await readDb(page, id)).ai.items[0].text).toBe('Hello from the test')
})
test('keep using the app: the scan goes on and says when it is ready', async ({ page }) => {
  await gemini(page, () => ({ wait: 1500 }))
  const { docId, ids } = await makeScan(page, 2)
  await start(page, docId, 2)
  await button(page, 'Keep using app').click()
  await expect(button(page, 'Scanning with AI: 0 of 2 done')).toHaveText('0/2')
  await button(page, 'Open page 2').click() // look at another page meanwhile
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page 2 of 2')
  await expect.poll(async () => !!(await readDb(page, ids[1])).ai, { timeout: 15000 }).toBe(true)
  await button(page, 'Back').click()
  await button(page, '2 pages ready. Check them').click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
})
test('the message is also on the main screen, and leads back to the progress', async ({ page }) => {
  await gemini(page, () => ({ wait: 4000 }))
  const { docId } = await makeScan(page, 2)
  await start(page, docId, 2)
  await button(page, 'Back').click()
  await button(page, 'Back').click()
  await page.getByRole('button', { name: /Scanning with AI/ }).click()
  await expect(page.getByText('0 of 2 pages ready')).toBeVisible()
})
test('cancel stops it', async ({ page }) => {
  const log = await gemini(page, () => ({ wait: 800 }))
  const { docId, ids } = await makeScan(page, 4)
  await start(page, docId, 4)
  await expect(page.getByText('Gemini is reading it')).toHaveCount(2)
  await button(page, 'Cancel').click()
  await expect(button(page, 'Open page 1')).toBeVisible()
  await page.waitForTimeout(1500)
  expect(log.count).toBe(2)
  expect((await readDb(page, ids[0])).ai).toBeUndefined()
  await expect(page.getByText('Scanning with AI')).toHaveCount(0)
})
test('one page fails: try it again', async ({ page }) => {
  await gemini(page, (n) => (n === 1 ? { status: 404 } : {}))
  const { docId } = await makeScan(page, 2)
  await start(page, docId, 2)
  await expect(page.getByRole('alert')).toContainText('was not finished')
  await expect(page.getByRole('alert')).toContainText('not available for your key')
  await expect(page.getByText('1 of 2 pages ready')).toBeVisible()
  await button(page, 'Try again').click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
})
test('one page fails: skip it', async ({ page }) => {
  await gemini(page, (n) => (n === 1 ? { status: 404 } : {}))
  const { docId } = await makeScan(page, 2)
  await start(page, docId, 2)
  await button(page, 'Skip this page').click()
  await expect(page.getByRole('heading', { name: /Check page/ })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('was skipped')
})
test('a refused key leads to Settings', async ({ page }) => {
  await gemini(page, () => ({ status: 400, message: 'API key not valid' }))
  const { docId } = await makeScan(page, 1)
  await start(page, docId, 1)
  await button(page, 'Open Settings').click()
  await expect(page).toHaveURL(/settings/)
})
test('a single page keeps the big picture and steps', async ({ page }) => {
  await gemini(page, () => ({ wait: 1200 }))
  const { docId } = await makeScan(page, 1)
  await start(page, docId, 1)
  await expect(page.getByRole('heading', { name: 'Reading page 1' })).toBeVisible()
  await expect(page.getByText('Building the A4 page')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
})
test('opening the progress address with nothing running goes to the scan', async ({ page }) => {
  await gemini(page)
  const { docId } = await makeScan(page, 1)
  await page.goto(`/#/ai/${docId}/run`)
  await expect(button(page, 'Open page 1')).toBeVisible()
})
