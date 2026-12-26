import { expect, test } from '@playwright/test'
import { openOptions, readDb } from './helpers'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const checking = (page) => button(page, 'Checking')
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
// A big empty paper, and a page with words under it. The edges are found on the big one.
const twoPapers = async (page) => page.locator('input[type=file]').first().setInputFiles({ name: 'two.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await page.evaluate(() => {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 1800; c.height = 2400
  g.fillStyle = '#33302e'; g.fillRect(0, 0, 1800, 2400); g.fillStyle = '#f3f1ec'; g.fillRect(180, 120, 1440, 1130); g.fillStyle = '#eceae6'; g.fillRect(300, 1390, 1200, 900)
  g.fillStyle = '#1b1b1b'; g.font = '46px serif'; for (let i = 0; i < 11; i++) g.fillText('These are the words of the page to be scanned today', 370, 1490 + i * 70)
  return c.toDataURL('image/jpeg', 0.92).split(',')[1]
}), 'base64') })
const pagesSaved = (page) => page.evaluate(async () => (await import('/src/db.js')).db.pages.count())
const close = {
  X: (page) => sheet(page).getByRole('button', { name: 'Close' }).click(),
  'a tap outside': (page) => page.mouse.click(180, 60),
  'the Back button of the phone': (page) => page.keyboard.press('Escape'), // the same close request
}
for (const [name, shut] of Object.entries(close)) test(`${name} only closes the message: Next asks again, every time`, async ({ page }) => {
  await page.goto('/'); await upload(page, 'wall'); await expect(sheet(page)).toBeVisible()
  for (let i = 0; i < 3; i++) {
    await shut(page); await expect(sheet(page)).toHaveCount(0); await page.waitForTimeout(300); await expect(sheet(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Adjust corners' })).toBeVisible()
    await button(page, 'Next').click(); await expect(sheet(page)).toBeVisible()
  }
  await expect(page).toHaveURL(/crop/); expect(await pagesSaved(page)).toBe(0)
})
test('Keep it after Next saves the page right away, once, and Scan with AI does not ask again', async ({ page }) => {
  const log = await gemini(page)
  await page.goto('/'); await upload(page, 'wall'); await close.X(page)
  await button(page, 'Next').click(); await sheet(page).getByRole('button', { name: 'Keep it' }).click()
  await expect(page).toHaveURL(/view/); expect(await pagesSaved(page)).toBe(1)
  const { docId, textOk } = await readDb(page, pageId(page)); expect(textOk).toBe('kept')
  await page.goto(`/#/ai/${docId}`); await button(page, 'Scan 1 page with AI').click()
  await expect.poll(() => log.length).toBe(1)
})
test('scan again from the message after Next', async ({ page }) => {
  await page.goto('/'); await upload(page, 'wall'); await close.X(page)
  await button(page, 'Next').click(); await sheet(page).getByRole('button', { name: 'Scan again' }).click()
  await expect(page).toHaveURL(/camera/); expect(await pagesSaved(page)).toBe(0)
})
test('X, then the corners on the page with words: Next finds them and goes on', async ({ page }) => {
  await page.goto('/'); await twoPapers(page); await expect(sheet(page)).toBeVisible(); await close.X(page)
  await button(page, 'Whole photo').click(); await button(page, 'Next').click()
  await expect(page).toHaveURL(/view/); await expect(sheet(page)).toHaveCount(0)
  expect((await readDb(page, pageId(page))).textOk).toBe('found')
})
test('X, then the corners somewhere else without words: Next still asks', async ({ page }) => {
  await page.goto('/'); await twoPapers(page); await expect(sheet(page)).toBeVisible(); await close.X(page)
  const a = await page.getByRole('button', { name: /^Top left corner/ }).boundingBox()
  await page.mouse.move(a.x + 22, a.y + 22); await page.mouse.down(); await page.mouse.move(a.x + 72, a.y + 62, { steps: 4 }); await page.mouse.up()
  await button(page, 'Next').click(); await expect(sheet(page)).toBeVisible(); expect(await pagesSaved(page)).toBe(0)
})
test.describe('Next checks the new corners slowly', () => {
  // The first answer is quick, the ones after it take a while.
  const start = async (page, ms) => {
    await page.addInitScript((ms) => {
      const W = Worker; window.Worker = class extends W { postMessage(m, ...r) { if (window.lazy && m.op === 'warp') setTimeout(() => super.postMessage(m, ...r), ms); else super.postMessage(m, ...r) } }
    }, ms)
    await page.goto('/'); await twoPapers(page); await expect(sheet(page)).toBeVisible(); await close.X(page)
    await page.evaluate(() => { window.lazy = true })
    await button(page, 'Whole photo').click(); await button(page, 'Next').click(); await expect(checking(page)).toBeDisabled()
  }
  test('it says Checking, and corners moved meanwhile are not lost', async ({ page }) => {
    await start(page, 1500)
    await button(page, 'Find edges').click()
    await expect(button(page, 'Next')).toBeEnabled({ timeout: 8000 }); await expect(page).toHaveURL(/crop/); expect(await pagesSaved(page)).toBe(0)
    await button(page, 'Next').click(); await expect(sheet(page)).toBeVisible({ timeout: 8000 }) // the empty paper again
  })
  test('leaving meanwhile saves nothing', async ({ page }) => {
    const errors = []; page.on('pageerror', (e) => errors.push(e.message))
    await start(page, 1500); await button(page, 'Back to Home').click(); await page.waitForTimeout(3000)
    await expect(page).not.toHaveURL(/crop|view/); expect(await pagesSaved(page)).toBe(0); expect(errors).toEqual([])
  })
  test('it takes too long: the page is saved, and not marked as checked', async ({ page }) => {
    await start(page, 6500); await expect(page).toHaveURL(/view/, { timeout: 25000 })
    expect((await readDb(page, pageId(page))).textOk).toBeUndefined()
  })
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
test('while it checks, Next is locked, and there is no other message', async ({ page }) => {
  await slowCheck(page, 2000)
  await page.goto('/'); await upload(page, 'wall')
  await expect(checking(page)).toBeDisabled(); await expect(button(page, 'Next')).toHaveCount(0)
  await expect(page.locator('.sweep')).toBeVisible(); await expect(page.getByRole('alert')).toHaveCount(0)
  await checking(page).click({ force: true }); await page.waitForTimeout(300); await expect(page).toHaveURL(/crop/)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/checking.png` })
  await expect(sheet(page)).toBeVisible(); await expect(page.locator('.sweep')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0) // not two messages at once
  await sheet(page).getByRole('button', { name: 'Keep it' }).click()
  await expect(button(page, 'Next')).toBeEnabled(); await expect(page.getByRole('alert')).toContainText('No paper edges found')
})
test('while it checks, corners can be moved, and they stay where they were put', async ({ page }) => {
  await slowCheck(page, 2500)
  await page.goto('/'); await upload(page, 'words')
  await expect(checking(page)).toBeVisible()
  const corner = page.getByRole('button', { name: /^Top left corner/ }), a = await corner.boundingBox()
  await page.mouse.move(a.x + 22, a.y + 22); await page.mouse.down(); await page.mouse.move(a.x + 52, a.y + 62, { steps: 4 }); await page.mouse.up()
  await expect(checking(page)).toBeVisible()
  await button(page, 'Next').click({ timeout: 15000 }); await expect(page).toHaveURL(/view/)
  const p = await readDb(page, pageId(page)); expect(p.textOk).toBe('found'); expect(p.corners[0].x).toBeGreaterThan(0.15)
})
test('scan again works while it checks', async ({ page }) => {
  await slowCheck(page, 2500)
  await page.goto('/'); await upload(page, 'words')
  await expect(checking(page)).toBeVisible(); await button(page, 'Scan again').click()
  await expect(page).toHaveURL(/camera/); await page.waitForTimeout(3000); await expect(page.getByRole('dialog')).toHaveCount(0)
})
test('a very slow phone: Next opens after a while, and Scan with AI still checks the page', async ({ page }) => {
  await gemini(page); await slowCheck(page, 12000)
  await page.goto('/'); await upload(page, 'wall')
  await expect(checking(page)).toBeVisible()
  await button(page, 'Next').click({ timeout: 9000 })
  await expect(page).toHaveURL(/view/)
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
  await button(page, 'Back to Home').click(); await page.waitForTimeout(2500)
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
  await openOptions(page); await button(page, 'Scan with AI').click(); await button(page, 'Scan 2 pages with AI').click()
  await expect(page.getByRole('heading', { name: 'No text found on page 2' })).toBeVisible(); expect(log).toHaveLength(0)
  await page.goto(`/#/doc/${docId}`)
  await button(page, 'Open page 2. No text').click()
  const ask = page.getByRole('dialog', { name: 'No text on page 2' }); await expect(ask).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notext-ask.png` })
  await ask.getByRole('button', { name: 'Keep it' }).click()
  await expect(button(page, 'Open page 2')).toBeVisible()
  await openOptions(page); await button(page, 'Scan with AI').click(); await button(page, 'Scan 2 pages with AI').click()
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
  await expect(page.getByRole('heading', { name: 'Adjust corners' })).toBeVisible(); await expect(button(page, 'Next')).toBeEnabled({ timeout: 500 }); await page.waitForTimeout(1500)
  await expect(sheet(page)).toHaveCount(0)
})
test('a small paper far away, and a big one: the text is found on both', async ({ page }) => {
  await page.goto('/')
  const found = (size) => page.evaluate(async (size) => {
    const { newCanvas } = await import('/src/cv.js'), { findText } = await import('/src/draft.js')
    const c = newCanvas(2250, 3000), g = c.getContext('2d'); g.fillStyle = '#3b3a38'; g.fillRect(0, 0, 2250, 3000)
    const w = 2250 * size, h = 3000 * size, x = (2250 - w) / 2, y = (3000 - h) / 2
    g.fillStyle = '#eeedef'; g.fillRect(x, y, w, h); g.fillStyle = '#1a1a1a'; g.font = `${w / 26}px serif`
    for (let i = 0; i < 14; i++) g.fillText('Some printed words that are on this paper', x + w * 0.1, y + h * (0.12 + i * 0.05))
    return findText({ photo: c, corners: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: a / 2250, y: b / 3000 })) })
  }, size)
  for (const size of [0.35, 0.6, 0.98]) expect(await found(size), String(size)).toBe(true)
})
test('the photo and its frame are in their place from the first moment', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    window.seen = []
    const look = () => {
      const f = document.querySelector('polygon'), c = document.querySelector('canvas')
      if (f && c) seen.push([Math.round(f.getBoundingClientRect().x), Math.round(f.getBoundingClientRect().y), c.width].join())
      requestAnimationFrame(look)
    }
    look()
  })
  const slow = await page.context().newCDPSession(page); await slow.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await upload(page, 'words')
  await expect(button(page, 'Next')).toBeEnabled({ timeout: 15000 }); await page.waitForTimeout(500)
  expect(new Set(await page.evaluate(() => seen)).size).toBe(1)
})
