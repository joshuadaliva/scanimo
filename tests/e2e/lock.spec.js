import { expect, test } from '@playwright/test'
import { makeScan, openOptions, readDb } from './helpers'

// Gemini answers only when the test says so. Gives { log, answer }.
async function gemini(page) {
  const open = [], log = []
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'test'); localStorage.setItem('gemini-key-works', 'yes'); localStorage.setItem('gemini-models', JSON.stringify(['gemini-3.6-flash', 'gemini-3.5-flash-lite'])) })
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    log.push(/models\/([^:]+)/.exec(route.request().url())[1])
    await new Promise((ok) => open.push(ok))
    const one = { box_2d: [100, 300, 160, 700], text: 'NEW AI TEXT', font: 'times', align: 'left', color: '#000000' }
    await route.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ texts: [one], tables: [], lines: [], boxes: [], images: [] }) }] } }] } }).catch(() => {})
  })
  return { log, answer: () => open.splice(0).forEach((f) => f()) }
}
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const words = async (page, id) => (await readDb(page, id)).ai?.items.map((i) => i.text).join()
// Starts the scan and goes back to the pages.
const start = async (page, docId, url = `/#/ai/${docId}`) => {
  await page.goto(url)
  await button(page, /with AI$/).click()
  await button(page, 'Keep using app').click()
  await expect(button(page, 'Page 1 options')).toBeVisible()
}
const off = ['Export this page', 'Erase marks', 'Edit corners, filter or rotation']

for (const again of [false, true]) {
  test(`${again ? 'redo' : 'first scan'}: the page shows it is being read, and its menu is locked until it is ready`, async ({ page }) => {
    const { log, answer } = await gemini(page)
    const { docId } = await makeScan(page, 1, again ? { ai: [1] } : {})
    await start(page, docId)
    await expect(page.getByText('AI is reading it')).toBeVisible()
    await expect(page.getByText('AI text')).toHaveCount(0)
    await button(page, 'Page 1 options').click()
    await expect(page.getByText('AI is reading this page. You can change it when it is ready.')).toBeVisible()
    for (const name of off) await expect(button(page, name)).toBeDisabled()
    await expect(button(page, /^Retake/)).toBeDisabled()
    await expect(button(page, /Open AI page|Scan this page/)).toHaveCount(0)
    await expect(button(page, 'Delete page')).toBeEnabled()
    await expect.poll(() => log.length).toBe(1)
    answer()
    // It opens again by itself, also while the menu is open.
    await expect(button(page, 'Open AI page')).toBeVisible()
    for (const name of off) await expect(button(page, name)).toBeEnabled()
    await expect(page.getByText('AI is reading')).toHaveCount(0)
  })
}
test('every way to scan or open that page leads to the progress', async ({ page }) => {
  const { log } = await gemini(page)
  const { docId, ids } = await makeScan(page, 1, { ai: [1] })
  await start(page, docId)
  await openOptions(page)
  await expect(button(page, 'Scan with AI')).toHaveCount(0)
  const progress = async () => { await expect(page).toHaveURL(new RegExp(`/ai/${docId}/run$`)); await expect(button(page, 'Keep using app')).toBeVisible() }
  await button(page, 'See progress').click(); await progress()
  await page.goto(`/#/doc/${docId}`); await button(page, /^Open page 1/).click(); await progress()
  await page.goto(`/#/doc/${docId}`); await button(page, 'Page 1 options').click(); await button(page, 'See AI progress').click(); await progress()
  for (const url of [`ai/${docId}`, `ai/${docId}?page=${ids[0]}`, `ai/${docId}?pages=${ids[0]}`, `compare/${ids[0]}`, `edit/${ids[0]}`]) {
    await page.goto(`/#/doc/${docId}`); await openOptions(page); await expect(button(page, 'See progress')).toBeVisible()
    await page.goto(`/#/${url}`); await progress()
  }
  expect(log).toHaveLength(1)
})
test('the page viewer is locked too, and only on that page', async ({ page }) => {
  const { answer, log } = await gemini(page)
  const { docId, ids } = await makeScan(page, 2)
  await start(page, docId, `/#/ai/${docId}?pages=${ids[0]}`)
  await page.goto(`/#/view/${ids[0]}`)
  for (const name of ['Edit', 'Erase', 'Export']) await expect(button(page, name)).toBeDisabled()
  await expect(button(page, 'Progress')).toBeVisible()
  await page.goto(`/#/view/${ids[1]}`)
  for (const name of ['Edit', 'Erase', 'Export', 'AI']) await expect(button(page, name)).toBeEnabled()
  await page.goto(`/#/view/${ids[0]}`)
  await expect.poll(() => log.length).toBe(1)
  answer()
  await expect(button(page, 'Check AI')).toBeVisible()
  await expect(button(page, 'Edit')).toBeEnabled()
})
test('Scan with AI takes only the pages that are not on their way', async ({ page }) => {
  const { log, answer } = await gemini(page)
  const { docId, ids } = await makeScan(page, 3)
  await start(page, docId, `/#/ai/${docId}?pages=${ids[0]}`)
  await openOptions(page); await button(page, 'Scan with AI').click()
  await expect(button(page, 'Scan 2 pages with AI')).toBeVisible()
  await button(page, 'Scan 2 pages with AI').click()
  await expect.poll(async () => { answer(); return log.length }).toBe(3)
  await expect.poll(async () => { answer(); return (await Promise.all(ids.map((id) => words(page, id)))).join() }).toBe('NEW AI TEXT,NEW AI TEXT,NEW AI TEXT')
  expect(log).toHaveLength(3)
})
test('pages with an AI page are not scanned again just because another page is on its way', async ({ page }) => {
  await gemini(page)
  const { docId } = await makeScan(page, 2, { ai: [1] })
  await start(page, docId)
  await openOptions(page)
  await expect(button(page, 'See progress')).toBeVisible()
  await expect(button(page, 'Scan with AI')).toHaveCount(0)
})
test('stopping one page leaves the others, and the old AI page stays', async ({ page }) => {
  const { log, answer } = await gemini(page)
  const { docId, ids } = await makeScan(page, 2, { ai: [1, 2] })
  await start(page, docId)
  await expect.poll(() => log.length).toBe(2)
  await button(page, 'Page 1 options').click(); await button(page, 'Stop the AI scan').click()
  await expect(page.getByText('AI is reading it')).toHaveCount(1)
  answer()
  await expect.poll(() => words(page, ids[1])).toBe('NEW AI TEXT')
  expect(await words(page, ids[0])).toBe('AI PAGE 1')
})
test('deleting a page that is being read stops it', async ({ page }) => {
  const { log, answer } = await gemini(page)
  const { docId, ids } = await makeScan(page, 2)
  await start(page, docId)
  await expect.poll(() => log.length).toBe(2)
  await button(page, 'Page 1 options').click(); await button(page, 'Delete page').click(); await button(page, 'Delete').click()
  await expect(button(page, 'Scanning with AI: 0 of 1 done')).toBeVisible()
  answer()
  await expect.poll(() => words(page, ids[1])).toBe('NEW AI TEXT')
  expect(await readDb(page, ids[0])).toEqual({})
})
test('a change to an old AI page is never saved over a newer one', async ({ page }) => {
  await page.goto('/')
  const { ids } = await makeScan(page, 1, { ai: [1] })
  const got = await page.evaluate(async (id) => {
    const { db, markChecked, saveAi } = await import('/src/db.js')
    const text = async () => { const { ai } = await db.pages.get(id); return `${ai.items[0].text} ${ai.checked}` }
    const old = (await db.pages.get(id)).ai, say = (ai, t) => ({ ...ai, items: [{ ...ai.items[0], text: t }] }), out = []
    await saveAi(id, say(old, 'edit'), '', true); out.push(await text()) // made before the update: no date
    const fresh = { ...say(old, 'new'), made: 5 }
    await saveAi(id, fresh, ''); out.push(await text())
    await saveAi(id, say(old, 'late edit'), '', true); out.push(await text())
    await markChecked(id, old); out.push(await text())
    await saveAi(id, say(fresh, 'edit of new'), '', true); out.push(await text())
    await markChecked(id, say(fresh, 'edit of new')); out.push(await text())
    return out
  }, ids[0])
  expect(got).toEqual(['edit false', 'new false', 'new false', 'new false', 'edit of new false', 'edit of new true'])
})
test('after a problem the page is free again', async ({ page }) => {
  await gemini(page)
  await page.route('https://generativelanguage.googleapis.com/**', (r) => r.fulfill({ status: 404, json: { error: { message: 'x' } } }))
  const { docId } = await makeScan(page, 1)
  await page.goto(`/#/ai/${docId}`); await button(page, /with AI$/).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.goto(`/#/doc/${docId}`); await button(page, 'Page 1 options').click()
  await expect(button(page, 'Scan this page with AI')).toBeEnabled()
  for (const name of off) await expect(button(page, name)).toBeEnabled()
})
test('the model list only shows models that can read a page', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('gemini-models', JSON.stringify(['gemini-transcribe-1', 'gemini-pro-latest', 'gemini-nano-banana-3', 'gemini-3.6-flash'])); localStorage.setItem('gemini-model', 'gemini-nano-banana-3') })
  const { docId } = await makeScan(page, 1)
  await page.goto(`/#/ai/${docId}`)
  await expect(page.getByLabel('Model')).toHaveValue('gemini-3.6-flash')
  expect(await page.getByLabel('Model').locator('option').allTextContents()).toEqual(['gemini-pro-latest', 'gemini-3.6-flash'])
})
