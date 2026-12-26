import { expect, test } from '@playwright/test'
import { makeScan, openOptions, readDb } from './helpers'

const one = { box_2d: [100, 300, 160, 700], text: 'Hello from the test', font: 'times', align: 'left', color: '#000000' }
const reply = { texts: [one], tables: [], lines: [], boxes: [], images: [] }
const limit = (seconds, day) => ({ status: 429, json: { error: { message: 'quota', details: [{ violations: [{ quotaId: day ? 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' : 'GenerateRequestsPerMinute' }] }, { retryDelay: `${seconds}s` }] } } })
async function gemini(page, answer = () => reply) {
  const log = []
  await page.addInitScript(() => { localStorage.setItem('gemini-key', 'test'); localStorage.setItem('gemini-key-works', 'yes'); localStorage.setItem('gemini-models', JSON.stringify(['gemini-3.6-flash', 'gemini-3.5-flash-lite'])) })
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    log.push(/models\/([^:]+)/.exec(route.request().url())[1])
    const a = answer(log.length)
    await new Promise((ok) => setTimeout(ok, a.wait ?? 250))
    await route.fulfill(a.status ? a : { json: { candidates: [{ content: { parts: [{ text: JSON.stringify(a.reply || a) }] } }] } }).catch(() => {})
  })
  return log
}
const button = (page, name) => page.getByRole('button', { name })
const start = async (page, docId, n) => { await page.goto(`/#/ai/${docId}`); await button(page, `Scan ${n} ${n === 1 ? 'page' : 'pages'} with AI`).click() }
// Draws a page and saves it as a scan. what = the name of a drawing below.
const draw = (page, ...kinds) => page.evaluate(async (kinds) => {
  const { newCanvas } = await import('/src/cv.js'), { saveDraft } = await import('/src/draft.js'), { WHOLE } = await import('/src/cv.js'), { pagesOf } = await import('/src/db.js')
  const line = (g, y, size, color = '#222') => { g.fillStyle = color; g.font = `${size}px serif`; g.fillText('Please bring the signed form to the office', 70, y) }
  const DRAW = {
    text: (g) => { for (let i = 0; i < 9; i++) line(g, 200 + i * 50, 26) },
    line: (g) => line(g, 500, 26),
    small: (g) => { for (let i = 0; i < 9; i++) line(g, 200 + i * 30, 15) },
    faint: (g) => { for (let i = 0; i < 5; i++) line(g, 200 + i * 60, 30, '#aaa') },
    big: (g) => { g.fillStyle = '#222'; g.font = 'bold 150px sans-serif'; g.fillText('CLOSED', 100, 600) },
    side: (g) => { g.translate(900, 0); g.rotate(Math.PI / 2); DRAW.text(g) },
    tilted: (g) => { g.rotate(0.1); DRAW.text(g) },
    white: (g) => { g.fillStyle = '#123'; g.fillRect(0, 0, 900, 1270); for (let i = 0; i < 9; i++) line(g, 200 + i * 60, 32, '#fff') },
    shade: (g) => { DRAW.text(g); const s = g.createLinearGradient(0, 0, 900, 1270); s.addColorStop(0, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(0,0,0,.7)'); g.fillStyle = s; g.fillRect(0, 0, 900, 1270) },
    empty: () => {},
    // A floor with a flower pattern: many small leaves anywhere, and a few that happen to stand in a line
    floor: (g) => {
      let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647
      const leaf = (x, y, a = r() * 3, k = 8 + r() * 6) => { g.fillStyle = '#3d5a45'; g.beginPath(); g.ellipse(x, y, k, k * 0.5, a, 0, 7); g.fill() }
      for (let i = 0; i < 230; i++) leaf(30 + (i % 14) * 62 + r() * 34, 30 + Math.floor(i / 14) * 72 + r() * 40)
      for (let i = 0; i < 7; i++) leaf(100 + i * 24, 1235, 0.2, 9)
    },
    stains: (g) => { line(g, 500, 26); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 80; i++) { g.beginPath(); g.arc(r() * 900, r() * 1270, 2 + r() * 6, 0, 7); g.fill() } },
    number: (g) => { g.fillStyle = '#222'; g.font = '40px serif'; g.fillText('No. 2024-0137', 200, 500) },
    room: (g) => { // a window frame, a wall and a lamp
      g.fillStyle = '#dfe9e8'; g.fillRect(0, 0, 900, 1270); g.fillStyle = '#9dbdb9'; g.fillRect(230, 380, 700, 520); g.fillStyle = '#6f8a88'; g.fillRect(200, 340, 40, 900); g.fillRect(200, 880, 700, 34)
      g.save(); g.translate(260, 1000); g.rotate(0.5); g.fillStyle = '#fff'; g.fillRect(0, 0, 420, 40); g.restore()
    },
    wood: (g) => { g.fillStyle = '#b58a5a'; g.fillRect(0, 0, 900, 1270); for (let i = 0; i < 160; i++) { g.strokeStyle = `rgba(70,40,10,${0.1 + (i % 7) / 16})`; g.lineWidth = 1 + (i % 3); g.beginPath(); g.moveTo(0, i * 8); g.bezierCurveTo(300, i * 8 + (i % 5) * 6, 600, i * 8 - (i % 4) * 7, 900, i * 8); g.stroke() } },
    noise: (g) => { let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 60000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.4})`; g.fillRect(r() * 900, r() * 1270, 2, 2) } },
    drawing: (g) => { g.lineWidth = 5; g.beginPath(); g.arc(450, 500, 200, 0, 7); g.moveTo(300, 900); g.lineTo(700, 1000); g.stroke() },
  }
  let docId
  for (const k of kinds) {
    const c = newCanvas(900, 1270), g = c.getContext('2d')
    g.fillStyle = '#f1f0ee'; g.fillRect(0, 0, 900, 1270); DRAW[k](g)
    docId = await saveDraft({ photo: c, corners: WHOLE, rotation: 0, filter: 'original', flat: null, docId })
  }
  return { docId, ids: (await pagesOf(docId)).map((p) => p.id) }
}, kinds)

test('limit reached: finished steps stay, it counts down and goes on by itself', async ({ page }) => {
  const log = await gemini(page, (n) => (n === 1 ? limit(3) : { reply, wait: 900 }))
  const { docId, ids } = await makeScan(page, 1)
  await page.goto(`/#/ai/${docId}`)
  await page.evaluate(() => { window.seen = new Set(); setInterval(() => { const l = [...document.querySelectorAll('ol li')]; if (l.length) window.seen.add(l.map((x) => (x.querySelector('.animate-spin') ? 'now' : x.querySelector('.bg-pen') ? 'done' : 'open')).join()) }, 20) })
  await button(page, 'Scan 1 page with AI').click()
  await expect(page.getByRole('timer')).toHaveText(/short break\. Trying again in 0:0[34]/)
  await expect(page.getByRole('timer')).toHaveText(/in 0:01/, { timeout: 5000 })
  expect(log).toHaveLength(1)
  await expect(page.getByRole('timer')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
  expect(await page.evaluate(() => [...window.seen])).not.toContain('open,open,open') // the bug
  expect((await readDb(page, ids[0])).ai.items[0].text).toBe('Hello from the test')
})
test('limit reached: another model without waiting', async ({ page }) => {
  const log = await gemini(page, (n) => (n === 1 ? limit(60) : reply))
  const { docId } = await makeScan(page, 1)
  await start(page, docId, 1)
  await button(page, 'Use another model').click()
  await expect(page.getByRole('alert')).toContainText('reached this model’s limit')
  await page.getByLabel('Model').selectOption('gemini-3.5-flash-lite')
  await button(page, 'Try again').click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
  expect(log).toEqual(['gemini-3.6-flash', 'gemini-3.5-flash-lite'])
})
test('today is used up: it says so at once', async ({ page }) => {
  const log = await gemini(page, () => limit(30, true))
  const { docId } = await makeScan(page, 1)
  await start(page, docId, 1)
  await expect(page.getByRole('alert')).toContainText('used up today’s scans')
  expect(log).toHaveLength(1)
})
test('limit with several pages, and in the game', async ({ page }) => {
  await gemini(page, (n) => (n < 3 ? limit(4) : reply))
  const { docId } = await makeScan(page, 3)
  await start(page, docId, 3)
  await expect(page.getByText('Waiting for Gemini')).toHaveCount(2)
  await expect(page.getByRole('timer')).toContainText('short break')
  await button(page, 'Play while you wait').click()
  await expect(page.getByRole('status')).toHaveText(/short break, 0:0\d/)
  await expect(page.getByRole('status')).toHaveText('3 pages are ready', { timeout: 15000 })
})

test('round button: at the bottom right, over nothing important, and it changes when the page is ready', async ({ page }) => {
  await gemini(page, () => ({ reply, wait: 1500 }))
  const { docId } = await makeScan(page, 1)
  await start(page, docId, 1)
  await button(page, 'Keep using app').click()
  const round = button(page, 'Scanning with AI: 0 of 1 done')
  await expect(round).toHaveText('0/1'); await page.waitForTimeout(300)
  const b = await round.boundingBox(), size = page.viewportSize(), below = await page.getByRole('navigation').boundingBox()
  expect(size.width - b.x - b.width).toBeCloseTo(16, 0); expect(b.width).toBe(b.height)
  expect(b.y + b.height).toBeLessThan(below.y)
  await expect(page.getByText('Hold a page to select it')).toBeInViewport()
  const ready = button(page, '1 page ready. Check it')
  await expect(ready).toHaveClass(/bg-pen/)
  await page.goto('/#/'); await page.waitForTimeout(300)
  const c = await ready.boundingBox(), nav = await page.getByRole('navigation').boundingBox()
  expect(c.y + c.height).toBeLessThan(nav.y)
  await ready.click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
  await page.goto(`/#/doc/${docId}`); await expect(button(page, 'Open page 1')).toBeVisible()
  await expect(ready).toHaveCount(0)
})
test('round button: a problem is red, and leads to the reason', async ({ page }) => {
  await gemini(page, () => ({ status: 404, json: { error: { message: 'x' } }, wait: 600 }))
  const { docId } = await makeScan(page, 1)
  await start(page, docId, 1); await button(page, 'Keep using app').click()
  await button(page, '1 page could not be read. See why').click()
  await expect(page.getByRole('alert')).toContainText('not available for your key')
})
test('round button: gone while pages are selected, and the last page can be scrolled free of it', async ({ page }) => {
  await gemini(page, () => ({ reply, wait: 9000 }))
  const { docId } = await makeScan(page, 6)
  await start(page, docId, 6); await button(page, 'Keep using app').click()
  await expect(button(page, 'Page 6 options')).toBeVisible(); await page.waitForTimeout(300)
  await page.evaluate(() => scrollTo(0, 99999))
  const b = await button(page, /^Scanning with AI/).boundingBox(), last = await button(page, 'Add page').boundingBox(), dots = await button(page, 'Page 6 options').boundingBox()
  expect(Math.max(last.y + last.height, dots.y + dots.height)).toBeLessThanOrEqual(b.y)
  await button(page, 'Page 6 options').click(); await button(page, 'Select').click()
  await expect(button(page, /^Scanning with AI/)).toHaveCount(0)
})

for (const kind of ['text', 'line', 'small', 'faint', 'big', 'side', 'tilted', 'white', 'shade', 'stains', 'number', 'empty', 'room', 'wood', 'noise', 'drawing', 'floor']) {
  const yes = !['empty', 'room', 'wood', 'noise', 'drawing', 'floor'].includes(kind)
  test(`text check: ${kind} is a page ${yes ? 'with' : 'without'} text`, async ({ page }) => {
    await page.goto('/')
    const { ids } = await draw(page, kind)
    expect(await page.evaluate(async (id) => { const { db } = await import('/src/db.js'), { hasWords } = await import('/src/ai/builder.js'); return hasWords((await db.pages.get(id)).result) }, ids[0])).toBe(yes)
    // The same page as a new photo, right after it was taken
    expect(await page.evaluate(async (id) => { const { db } = await import('/src/db.js'), { findText } = await import('/src/draft.js'), { readPhoto } = await import('/src/cv.js'), p = await db.pages.get(id); return findText({ photo: await readPhoto(p.original), corners: p.corners }) }, ids[0])).toBe(yes)
  })
}
test('no text: it asks first, nothing is sent, and it can be scanned anyway', async ({ page }) => {
  const log = await gemini(page, () => ({ ...reply, texts: [], images: [{ kind: 'photo', box_2d: [0, 0, 1000, 1000] }] }))
  await page.goto('/')
  const { docId, ids } = await draw(page, 'room')
  await start(page, docId, 1)
  await expect(page.getByRole('heading', { name: 'No text found on page 1' })).toBeVisible()
  await button(page, 'Back').click(); await button(page, 'Scan 1 page with AI').click()
  await expect(button(page, 'Retake photo')).toBeVisible()
  expect(log).toHaveLength(0)
  await button(page, 'Scan it anyway').click()
  // Gemini sees no words either: no AI page is made from a picture.
  await expect(page.getByRole('alert')).toContainText('Page 1 has no text')
  expect(log).toHaveLength(1); expect((await readDb(page, ids[0])).ai).toBeUndefined()
})
test('back while the pages are still checked: nothing is started', async ({ page }) => {
  const log = await gemini(page)
  await page.route('**/src/ai/words.js*', async (r) => { await new Promise((ok) => setTimeout(ok, 2000)); await r.continue() }) // a slow phone
  const { docId } = await makeScan(page, 1)
  await page.goto(`/#/doc/${docId}`); await openOptions(page); await button(page, 'Scan with AI').click()
  await button(page, 'Scan 1 page with AI').click()
  await expect(button(page, 'Scan 1 page with AI')).toBeDisabled()
  await button(page, 'Back').click()
  await page.waitForTimeout(3500)
  await expect(button(page, 'Open page 1')).toBeVisible()
  expect(log).toHaveLength(0)
})
test('no text: retake and cancel', async ({ page }) => {
  const log = await gemini(page)
  await page.goto('/')
  const { docId, ids } = await draw(page, 'empty')
  await start(page, docId, 1); await button(page, 'Cancel').click()
  await expect(button(page, 'Open page 1')).toBeVisible()
  await start(page, docId, 1); await button(page, 'Retake photo').click()
  await expect(page).toHaveURL(new RegExp(`camera\\?doc=${docId}&page=${ids[0]}`))
  expect(log).toHaveLength(0)
})
test('no text on some of the pages: only the others are sent', async ({ page }) => {
  const log = await gemini(page)
  await page.goto('/')
  const { docId, ids } = await draw(page, 'text', 'room', 'line', 'empty')
  await start(page, docId, 4)
  await expect(page.getByRole('heading', { name: 'No text found on pages 2, 4' })).toBeVisible()
  await button(page, 'Skip these pages').click()
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
  expect(log).toHaveLength(2)
  expect(await Promise.all(ids.map(async (id) => !!(await readDb(page, id)).ai))).toEqual([true, false, true, false])
})
test('handwriting without typed words still gets its page', async ({ page }) => {
  await gemini(page, () => ({ ...reply, texts: [], images: [{ kind: 'handwriting', box_2d: [100, 50, 600, 900] }] }))
  await page.goto('/')
  const { docId } = await draw(page, 'text')
  await start(page, docId, 1)
  await expect(page.getByRole('heading', { name: 'Check page 1' })).toBeVisible()
})

// Two fingers go apart, then one finger drags. Says how far the app itself was zoomed and moved.
async function twoFingers(page) {
  const touch = await page.context().newCDPSession(page), send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  const size = page.viewportSize(), cx = size.width / 2, y = 330, at = (x) => [{ x: cx - x, y, id: 0 }, { x: cx + x, y, id: 1 }]
  await send('touchStart', at(50)); for (let i = 1; i <= 10; i++) await send('touchMove', at(50 + i * 8)); await send('touchEnd', [])
  await page.waitForTimeout(250)
  await send('touchStart', [{ x: cx + 60, y: 500, id: 0 }]); for (let i = 1; i <= 8; i++) await send('touchMove', [{ x: cx + 60 - i * 15, y: 500, id: 0 }]); await send('touchEnd', [])
  await page.waitForTimeout(250)
  return page.evaluate(() => [visualViewport.scale, visualViewport.offsetLeft, visualViewport.offsetTop])
}
test('two fingers do not zoom the app, on any screen', async ({ page }) => {
  await gemini(page, () => ({ reply, wait: 20000 }))
  const { docId, ids } = await makeScan(page, 1, { ai: [1] })
  for (const path of ['/', '/settings', `/doc/${docId}`, `/view/${ids[0]}`, `/compare/${ids[0]}`, `/edit/${ids[0]}`, `/ai/${docId}`]) {
    await page.goto(`/#${path}`); await page.waitForTimeout(500)
    expect([path, ...(await twoFingers(page))]).toEqual([path, 1, 0, 0])
  }
  await page.goto(`/#/doc/${docId}`); await button(page, 'Page 1 options').click()
  expect(await twoFingers(page)).toEqual([1, 0, 0]) // also over a menu
  await page.goto(`/#/ai/${docId}`); await page.reload(); await button(page, /page with AI/).click(); await expect(page.getByText('Gemini is reading it')).toBeVisible()
  expect(await twoFingers(page)).toEqual([1, 0, 0])
})
test('long screens still scroll with one finger', async ({ page }) => {
  await page.goto('/#/settings'); await page.waitForTimeout(400)
  const touch = await page.context().newCDPSession(page), send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', [{ x: 200, y: 500, id: 0 }]); for (let i = 1; i <= 10; i++) await send('touchMove', [{ x: 200, y: 500 - i * 25, id: 0 }]); await send('touchEnd', [])
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(80)
})
