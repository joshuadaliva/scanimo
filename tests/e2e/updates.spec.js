import { expect, test } from '@playwright/test'
import { RELEASE } from '../../src/updates'
import { makeScan } from './helpers'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const news = (page) => page.getByRole('region', { name: 'What is new' })
const bar = (page) => page.getByText('A new version is ready')
const home = async (page) => { await page.goto('/#/'); await page.reload(); await expect(page.getByRole('heading', { name: 'My scans' })).toBeVisible() }
// As if this phone had an older version before
const older = async (page) => { await makeScan(page, 1); await page.evaluate(() => localStorage.setItem('seen-version', '3.3.0')); await home(page) }
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }

test('first install: no message, also not after the first scan', async ({ page }) => {
  await home(page)
  await expect(page.getByText('No scans yet')).toBeVisible()
  await expect(news(page)).toHaveCount(0)
  await makeScan(page, 1); await home(page)
  await expect(page.getByRole('searchbox')).toBeVisible()
  await expect(news(page)).toHaveCount(0)
  await expect(bar(page)).toHaveCount(0)
})
test('just updated: the message says what changed, and stays until it is closed', async ({ page }) => {
  await older(page)
  await expect(news(page)).toContainText('Updated')
  await expect(news(page).getByRole('heading')).toContainText(/Version \d+\.\d+/)
  await expect(news(page)).toContainText(/[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M/)
  await expect(news(page).getByRole('listitem')).toHaveCount(RELEASE.notes.length)
  await shot(page, 'news')
  await home(page)
  await expect(news(page)).toBeVisible()
  await news(page).getByRole('button', { name: 'Close' }).click()
  await expect(news(page)).toHaveCount(0)
  await home(page)
  await expect(page.getByRole('searchbox')).toBeVisible()
  await expect(news(page)).toHaveCount(0)
})
test('just updated, without any scan', async ({ page }) => {
  await page.goto('/'); await page.evaluate(() => localStorage.setItem('seen-version', '3.3.0')); await home(page)
  await expect(page.getByText('No scans yet')).toBeVisible()
  await expect(news(page)).toBeVisible()
})
test('Settings shows version, date and time, and a tap opens the message again', async ({ page }) => {
  await makeScan(page, 1); await home(page)
  await page.goto('/#/settings')
  const row = page.getByRole('button', { name: /^Version/ })
  await expect(row).toContainText(/\d+\.\d+ · [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M/)
  await row.scrollIntoViewIfNeeded(); await shot(page, 'version')
  await row.click()
  await expect(news(page)).toBeVisible()
})
test('an update is waiting: the bar comes, and Update loads the app again', async ({ page }) => {
  await older(page)
  await page.evaluate(async () => { window.old = true; (await import('/src/updates.js')).setReady() })
  await expect(bar(page)).toBeVisible()
  await expect(news(page)).toHaveCount(0) // one thing at a time
  await shot(page, 'bar')
  await button(page, 'Update').click()
  await expect.poll(() => page.evaluate(() => window.old).catch(() => true)).toBe(undefined)
  await expect(news(page)).toBeVisible()
  await expect(bar(page)).toHaveCount(0)
})
test('the bar waits while the AI is reading pages', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'test'); localStorage.setItem('gemini-key-works', 'yes') })
  let go
  const held = new Promise((ok) => { go = ok })
  await page.route('https://generativelanguage.googleapis.com/**', async (r) => { await held; await r.fulfill({ status: 404, json: { error: { message: 'x' } } }).catch(() => {}) })
  const { docId } = await makeScan(page, 1)
  await page.goto(`/#/ai/${docId}`)
  await button(page, 'Scan 1 page with AI').click()
  await expect(page.getByText('Gemini is reading it')).toBeVisible()
  await button(page, 'Back to Pages').click(); await button(page, 'Back to Home').click()
  await expect(page.getByText(/Scanning with AI/)).toBeVisible()
  await page.evaluate(async () => (await import('/src/updates.js')).setReady())
  await expect(bar(page)).toHaveCount(0)
  go()
  await expect(bar(page)).toBeVisible()
})
