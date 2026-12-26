import { expect, test } from '@playwright/test'
import { makeScan, readDb } from './helpers'

const text = { box_2d: [100, 300, 160, 700], text: 'Hello from the test', font: 'times', bold: false, italic: false, underline: false, align: 'left', color: '#000000', unsure: [] }
const button = (page, name) => page.getByRole('button', { name, exact: true })
const DROP = 'Drop the sheet'
// Starts an AI scan that waits for finish(). answer(n) can change the nth answer.
async function wait(page, count, answer = () => ({})) {
  const open = []
  let n = 0, ended = false
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'test'); localStorage.setItem('gemini-key-works', 'yes') })
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const a = answer(++n)
    if (!ended) await new Promise((ok) => open.push(ok))
    await route.fulfill(a.status ? { status: a.status, json: { error: { message: 'x' } } } : { json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ texts: a.empty ? [] : [text], tables: [], lines: [], boxes: [], images: [] }) }] } }] } }).catch(() => {})
  })
  const scan = await makeScan(page, count)
  await page.goto(`/#/ai/${scan.docId}`)
  await button(page, `Scan ${count} ${count === 1 ? 'page' : 'pages'} with AI`).click()
  return { ...scan, finish: () => { ended = true; open.splice(0).forEach((ok) => ok()) } }
}
const score = async (page) => Number((await page.getByLabel(/^Score \d+$/).textContent()))
// Waits until the sheet is at a place between the sides (0..100), then taps.
const tapWhen = (page, test) => page.evaluate(({ from, to }) => new Promise((ok) => {
  const look = () => {
    const m = document.querySelector('[data-moving]'), top = [...document.querySelectorAll('[data-sheet]')].at(-1)
    const off = parseFloat(m.style.left) - parseFloat(top.style.left)
    if (off >= from && off <= to) { m.closest('button').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return ok(off) }
    requestAnimationFrame(look)
  }
  look()
}), test)
const GOOD = { from: -5, to: 5 }

test('play while one page is read: points, the page gets ready, and the user decides when to go', async ({ page }) => {
  const { ids, finish } = await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await expect(page.getByRole('heading', { name: 'Paper Stack' })).toBeVisible()
  await expect(page.getByText('Gemini is reading page 1')).toBeVisible()
  for (let i = 1; i <= 3; i++) { await tapWhen(page, GOOD); expect(await score(page)).toBe(i) }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/game.png` })
  finish()
  await expect(page.getByText('Page 1 is ready')).toBeVisible({ timeout: 15000 })
  expect((await readDb(page, ids[0])).ai.items[0].text).toBe('Hello from the test')
  await tapWhen(page, GOOD) // the game goes on
  expect(await score(page)).toBe(4)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/game-ready.png` })
  await button(page, 'Check page').click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
})
test('a miss ends the round, the best score stays, and it can be played again', async ({ page }) => {
  const { docId } = await wait(page, 1)
  await button(page, 'Play while you wait').click()
  for (let i = 0; i < 2; i++) await tapWhen(page, GOOD)
  // Make the stack narrow, then miss it.
  for (let i = 0; i < 12 && await button(page, 'Play again').count() === 0; i++) await tapWhen(page, { from: 12, to: 100 }).catch(() => {})
  await expect(page.getByText('New best score!')).toBeVisible()
  const first = await score(page)
  expect(first).toBeGreaterThan(1)
  await expect(page.getByText(`Best ${first}`)).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/game-over.png` })
  await expect(button(page, DROP)).toBeDisabled()
  await button(page, 'Play again').click()
  expect(await score(page)).toBe(0)
  await page.goto(`/#/doc/${docId}`); await page.getByRole('link', { name: /Scanning with AI/ }).click()
  await button(page, 'Play while you wait').click()
  await tapWhen(page, GOOD)
  await expect(page.getByText(new RegExp(`Best ${first}|Perfect!`))).toBeVisible()
})
test('back leads to the progress, and the scan was not disturbed', async ({ page }) => {
  const { finish } = await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await button(page, 'Back').click()
  await expect(page.getByRole('heading', { name: 'Reading page 1' })).toBeVisible()
  finish()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible({ timeout: 15000 })
})
test('several pages: the count goes up during the game', async ({ page }) => {
  const { finish } = await wait(page, 3)
  await expect(page.getByText('0 of 3 pages ready')).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wait-many.png` })
  await button(page, 'Play while you wait').click()
  await expect(page.getByText('0 of 3 pages ready')).toBeVisible()
  finish()
  await expect(page.getByText('3 pages are ready')).toBeVisible({ timeout: 15000 })
  await button(page, 'Check pages').click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
})
test('a page fails during the game: it says so and shows why', async ({ page }) => {
  const { finish } = await wait(page, 1, () => ({ status: 404 }))
  await button(page, 'Play while you wait').click()
  finish()
  await expect(page.getByText('Page 1 was not finished')).toBeVisible({ timeout: 15000 })
  await button(page, 'See why').click()
  await expect(page.getByRole('alert')).toContainText('not available for your key')
  await expect(button(page, 'Play while you wait')).toHaveCount(0)
})
test('no text on the page: the game says so and leads back to the scan', async ({ page }) => {
  const { finish } = await wait(page, 1, () => ({ empty: true }))
  await button(page, 'Play while you wait').click()
  finish()
  await expect(page.getByText('No text was found')).toBeVisible({ timeout: 15000 })
  await button(page, 'Go back').click()
  await expect(button(page, 'Open page 1')).toBeVisible()
})
test('a tap meant for the game does not press the new button', async ({ page }) => {
  const { finish } = await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await page.evaluate(() => { window.early = null; new MutationObserver(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Check page'); if (b && window.early === null) window.early = b.disabled }).observe(document.body, { childList: true, subtree: true }) })
  finish()
  await expect(button(page, 'Check page')).toBeEnabled({ timeout: 15000 })
  expect(await page.evaluate(() => window.early)).toBe(true)
})
test('it can be played with the keyboard, and fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await wait(page, 1)
  await expect(button(page, 'Play while you wait')).toBeInViewport({ ratio: 1 })
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wait-small.png` })
  await button(page, 'Play while you wait').click()
  await button(page, DROP).focus()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await score(page)) + await button(page, 'Play again').count()).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})
