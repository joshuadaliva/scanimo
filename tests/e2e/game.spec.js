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
    await route.fulfill(a.status ? { status: a.status, json: { error: { message: 'x' } } } : { json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ texts: a.empty ? [] : a.many ? Array.from({ length: 90 }, (_, i) => ({ ...text, text: `Row ${i}`, box_2d: [100 + Math.floor(i / 3) * 28, 100 + (i % 3) * 280, 122 + Math.floor(i / 3) * 28, 350 + (i % 3) * 280] })) : [text], tables: [], lines: [], boxes: [], images: [] }) }] } }] } }).catch(() => {})
  })
  const scan = await makeScan(page, count)
  await page.goto(`/#/ai/${scan.docId}`)
  await button(page, `Scan ${count} ${count === 1 ? 'page' : 'pages'} with AI`).click()
  return { ...scan, finish: () => { ended = true; open.splice(0).forEach((ok) => ok()) } }
}
const score = async (page) => Number((await page.getByLabel(/^Score \d+$/).textContent()))
// Waits until the next sheet is there and at a place between the sides (0..100), then taps.
const tapWhen = (page, test) => page.evaluate(({ from, to }) => new Promise((ok) => {
  const look = () => {
    const m = document.querySelector('[data-moving]')
    if (!m) return ok(null)
    const top = [...document.querySelectorAll('[data-sheet]')].at(-1)
    const off = parseFloat(m.style.left) - parseFloat(top.style.left)
    if (off >= from && off <= to) { m.closest('button').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return ok(off) }
    requestAnimationFrame(look)
  }
  setTimeout(look, 200)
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
  await page.goto(`/#/doc/${docId}`); await page.getByRole('button', { name: /Scanning with AI/ }).click()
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
test('nothing moves when the page is ready, and the button cannot be pressed before', async ({ page }) => {
  const { finish } = await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await tapWhen(page, GOOD)
  await expect(button(page, 'Check page')).toBeDisabled()
  const places = () => page.evaluate(() => [document.querySelector('[data-sheet]'), [...document.querySelectorAll('button')].find((b) => b.textContent === 'Check page')].map((e) => Math.round(e.getBoundingClientRect().top)))
  await page.waitForTimeout(400)
  const before = await places()
  finish()
  await expect(button(page, 'Check page')).toBeEnabled({ timeout: 15000 })
  expect(await places()).toEqual(before)
})
test('the game never stops moving while the page is built', async ({ page }) => {
  const { finish } = await wait(page, 1, () => ({ many: true }))
  await button(page, 'Play while you wait').click()
  await expect(page.getByText('Gemini is reading page 1')).toBeVisible()
  await page.evaluate(() => { window.long = 0; let last = performance.now(); const f = (t) => { window.long = Math.max(window.long, t - last); last = t; requestAnimationFrame(f) }; requestAnimationFrame(f) })
  finish()
  await expect(page.getByText('Page 1 is ready')).toBeVisible({ timeout: 15000 })
  // Other tests run at the same time, so this only catches a real stop.
  expect(await page.evaluate(() => window.long)).toBeLessThan(250)
})

const sheets = (page) => page.locator('[data-sheet]')
test('a sheet falls and lands, the cut piece tumbles, a perfect drop glows', async ({ page }) => {
  await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await tapWhen(page, { from: 4, to: 8 })
  const moves = (at) => page.evaluate((at) => document.querySelector(at) && [...document.querySelectorAll(at)].at(-1).getAnimations().map((a) => a.animationName), at)
  expect(await moves('[data-sheet]')).toEqual(['landed']); expect(await moves('[data-off]')).toEqual(['cut-off'])
  await tapWhen(page, { from: -1.2, to: 1.2 })
  await expect(page.getByText('Perfect!')).toBeVisible()
  await expect(sheets(page).last()).toHaveClass(/perfect/); await expect(page.locator('[data-off]')).toHaveCount(0)
  await tapWhen(page, { from: -1.2, to: 1.2 })
  await expect(page.getByText('Perfect! 2 in a row')).toBeVisible()
})
test('a quick second tap does not drop the next sheet by mistake', async ({ page }) => {
  await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await tapWhen(page, GOOD)
  await page.evaluate(() => { const b = document.querySelector('[data-moving]').closest('button'); for (let i = 0; i < 3; i++) b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })) })
  expect(await score(page)).toBe(1); await expect(button(page, 'Play again')).toHaveCount(0)
})
test('a tall stack slides down and its top stays in view', async ({ page }) => {
  await wait(page, 1)
  await button(page, 'Play while you wait').click()
  for (let i = 1; i <= 11; i++) await tapWhen(page, { from: -1.4, to: 1.4 })
  await page.waitForTimeout(400)
  expect(await score(page)).toBe(11)
  await expect(page.locator('[data-moving]')).toBeInViewport({ ratio: 1 })
  expect(await sheets(page).count()).toBeLessThan(12)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/game-tall.png` })
})
test('animations turned off on the phone: the game works without them', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await tapWhen(page, { from: 4, to: 8 })
  expect(await score(page)).toBe(1)
  expect(await sheets(page).last().evaluate((e) => e.getAnimations().length)).toBe(0)
  await expect(page.locator('[data-off]')).toBeHidden()
})
test('leaving during a drop, and coming back to a new round', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message))
  const { finish } = await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await tapWhen(page, GOOD)
  await button(page, 'Back').click()
  await button(page, 'Play while you wait').click()
  expect(await score(page)).toBe(0)
  await tapWhen(page, GOOD); finish()
  await button(page, 'Check page').click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
  expect(errors).toEqual([])
})

// Listens to what the real sound engine is asked to play: [first pitch, kind, seconds until it is heard]
const listen = (page) => page.addInitScript(() => {
  window.heard = []
  const start = (Type, kind) => { const real = Type.prototype.start; Type.prototype.start = function (at) { window.heard.push([kind === 'paper' ? 0 : Math.round(this.pitch), kind, at - this.context.currentTime]); return real.call(this, at) } }
  const set = AudioParam.prototype.setValueAtTime, make = AudioContext.prototype.createOscillator
  AudioContext.prototype.createOscillator = function () { const o = make.call(this); o.frequency.setValueAtTime = (v, t) => { o.pitch = v; return set.call(o.frequency, v, t) }; return o }
  start(OscillatorNode, 'tone'); start(AudioBufferSourceNode, 'paper')
})
const heard = (page) => page.evaluate(() => { const h = window.heard; window.heard = []; return h })
test('sounds: a drop, perfect drops that go up, a miss, and a chime when the page is ready', async ({ page }) => {
  await listen(page)
  const { finish } = await wait(page, 1)
  await button(page, 'Play while you wait').click()
  expect(await heard(page)).toEqual([])
  await tapWhen(page, { from: 4, to: 8 })
  const dropped = await heard(page)
  expect(dropped.map((h) => h[1])).toEqual(['paper', 'tone'])
  expect(dropped[0][2]).toBeGreaterThan(0.05) // when it lands, not when it is tapped
  await tapWhen(page, { from: -1.2, to: 1.2 }); const one = (await heard(page)).find((h) => h[1] === 'tone')[0]
  await tapWhen(page, { from: -1.2, to: 1.2 }); const two = (await heard(page)).find((h) => h[1] === 'tone')[0]
  expect(two).toBeGreaterThan(one)
  finish()
  await expect(page.getByText('Page 1 is ready')).toBeVisible({ timeout: 15000 })
  await expect.poll(async () => (await heard(page)).map((h) => h[0])).toEqual([784, 1047])
  for (let i = 0; i < 12 && await button(page, 'Play again').count() === 0; i++) { await heard(page); await tapWhen(page, { from: 12, to: 100 }).catch(() => {}) }
  expect((await heard(page)).map((h) => h[0])).toEqual([230])
})
test('sound off: silent, remembered, and on again', async ({ page }) => {
  await listen(page)
  const { finish } = await wait(page, 1)
  await button(page, 'Play while you wait').click()
  const sound = page.getByRole('button', { name: 'Sound' })
  await expect(sound).toHaveAttribute('aria-pressed', 'true')
  await sound.click(); await expect(sound).toHaveAttribute('aria-pressed', 'false')
  await tapWhen(page, GOOD)
  await button(page, 'Back').click(); await button(page, 'Play while you wait').click()
  await expect(sound).toHaveAttribute('aria-pressed', 'false')
  await tapWhen(page, GOOD)
  finish(); await expect(page.getByText('Page 1 is ready')).toBeVisible({ timeout: 15000 })
  expect(await heard(page)).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('game-sound'))).toBe('off')
  await sound.click()
  expect((await heard(page)).length).toBeGreaterThan(0)
  await tapWhen(page, GOOD); expect((await heard(page)).length).toBeGreaterThan(0)
})
test('a phone without sound can still play', async ({ page }) => {
  await page.addInitScript(() => { window.AudioContext = class { constructor() { throw new Error('no') } } })
  await wait(page, 1)
  await button(page, 'Play while you wait').click()
  await tapWhen(page, GOOD)
  expect(await score(page)).toBe(1)
})
test('it can be played with the keyboard, and fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await wait(page, 1)
  await expect(button(page, 'Play while you wait')).toBeInViewport({ ratio: 1 })
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wait-small.png` })
  await button(page, 'Play while you wait').click()
  await expect(button(page, 'Check page')).toBeInViewport({ ratio: 1 })
  await button(page, DROP).focus()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await score(page)) + await button(page, 'Play again').count()).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})
