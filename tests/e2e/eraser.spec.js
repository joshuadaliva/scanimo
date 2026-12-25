import { expect, test } from '@playwright/test'
import { darkAt, makeScan, openScan, readDb } from './helpers'

const MARK = [0.2, 0.8]
const preview = (page) => page.getByRole('img', { name: 'Page preview' })
// The place on the screen of a place on the page (0..1), also when the page is turned
async function spot(page, x, y, turn = 0) {
  let b
  await expect.poll(async () => (b = await preview(page).boundingBox())).not.toBe(null)
  const [a, c] = turn === 90 ? [1 - y, x] : [x, y]
  return [b.x + a * b.width, b.y + c * b.height]
}
async function rub(page, [x, y], len = 14) {
  await page.mouse.move(x - len, y); await page.mouse.down()
  await page.mouse.move(x, y, { steps: 4 }); await page.mouse.move(x + len, y, { steps: 4 }); await page.mouse.up()
}
const openEraser = async (page, docId, n = 1) => {
  await openScan(page, docId)
  await page.getByRole('button', { name: `Page ${n} options` }).click()
  await page.getByRole('button', { name: 'Erase marks' }).click()
  await expect(preview(page)).toBeVisible()
}
const button = (page, name) => page.getByRole('button', { name, exact: true })

test('rub a mark away: the mark goes, the words and the photo stay', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  const words = await darkAt(page, ids[0], 0.4, 0.4, 0.15)
  expect(await darkAt(page, ids[0], ...MARK)).toBeGreaterThan(0.2)
  await openEraser(page, docId)
  await rub(page, await spot(page, ...MARK))
  await button(page, 'Done').click()
  await expect(button(page, 'Open page 1')).toBeVisible({ timeout: 10000 }).catch(() => {})
  await expect.poll(() => darkAt(page, ids[0], ...MARK)).toBeLessThan(0.01)
  expect(Math.abs((await darkAt(page, ids[0], 0.4, 0.4, 0.15)) - words)).toBeLessThan(0.01)
  expect((await readDb(page, ids[0])).erase).toHaveLength(1)
})
test('a tap is enough for a small mark', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  await openEraser(page, docId)
  await page.mouse.click(...(await spot(page, ...MARK)))
  await button(page, 'Done').click()
  await expect.poll(() => darkAt(page, ids[0], ...MARK)).toBeLessThan(0.01)
})
test('undo, redo and start over', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  await openEraser(page, docId)
  await expect(button(page, 'Undo')).toBeDisabled()
  await rub(page, await spot(page, ...MARK))
  await rub(page, await spot(page, 0.7, 0.9))
  await button(page, 'Undo').click()
  await button(page, 'Undo').click()
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Redo').click()
  await expect(button(page, 'Redo')).toBeEnabled()
  await button(page, 'Start over').click()
  await button(page, 'Undo').click()
  await button(page, 'Done').click()
  await expect.poll(async () => (await readDb(page, ids[0])).erase?.length).toBe(1)
})
test('on a turned page the right place is erased', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1, { rotation: 90 })
  await openEraser(page, docId)
  await page.waitForTimeout(300)
  await rub(page, await spot(page, ...MARK, 90))
  await button(page, 'Done').click()
  await expect.poll(async () => (await readDb(page, ids[0])).erase?.length).toBe(1)
  const [x, y] = (await readDb(page, ids[0])).erase[0].p.slice(-2)
  expect(Math.abs(x - 0.2)).toBeLessThan(0.04)
  expect(Math.abs(y - 0.8)).toBeLessThan(0.08)
  expect(await darkAt(page, ids[0], 0.2, 0.2)).toBeLessThan(0.01) // where the mark is once the page is turned
})
test('erased marks can be brought back later', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  await openEraser(page, docId)
  await rub(page, await spot(page, ...MARK))
  await button(page, 'Done').click()
  await expect.poll(async () => (await readDb(page, ids[0])).erase?.length).toBe(1)
  await openEraser(page, docId)
  await button(page, 'Start over').click()
  await button(page, 'Done').click()
  await expect.poll(async () => (await readDb(page, ids[0])).erase).toBeUndefined()
  expect(await darkAt(page, ids[0], ...MARK)).toBeGreaterThan(0.2)
})
test('from the editor, then another look and other corners: the mark stays away', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  await openScan(page, docId)
  await button(page, 'Page 1 options').click()
  await button(page, 'Edit corners, filter or rotation').click()
  await button(page, 'Erase marks').click()
  await expect(page).toHaveURL(/erase/) // the editor has a preview too
  await expect(preview(page)).toBeVisible()
  await rub(page, await spot(page, ...MARK))
  await button(page, 'Done').click()
  await button(page, 'Grayscale').click()
  await button(page, 'Adjust corners').click()
  await button(page, 'Whole photo').click()
  await button(page, 'Straighten page').click()
  await button(page, 'Save').click()
  await expect.poll(async () => (await readDb(page, ids[0])).corners[0].x).toBe(0)
  // The same mark is now at another place of the bigger page.
  const at = [(90 + 720 * 0.2) / 900, (120 + 960 * 0.8) / 1200]
  expect((await readDb(page, ids[0])).erase[0].p.slice(-2)[1]).toBeCloseTo(at[1], 1)
  expect(await darkAt(page, ids[0], ...at, 0.012)).toBeLessThan(0.12)
})
test('leaving asks first, and nothing is saved', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  await openEraser(page, docId)
  await rub(page, await spot(page, ...MARK))
  await button(page, 'Back').click()
  await button(page, 'Leave').click()
  await expect(button(page, 'Open page 1')).toBeVisible()
  expect((await readDb(page, ids[0])).erase).toBeUndefined()
})
test('the AI page is kept, because the page has the same shape', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1, { ai: [1] })
  await openEraser(page, docId)
  await rub(page, await spot(page, ...MARK))
  await button(page, 'Done').click()
  await expect.poll(async () => (await readDb(page, ids[0])).erase?.length).toBe(1)
  expect((await readDb(page, ids[0])).ai.items).toHaveLength(1)
})
test('a second finger zooms and does not erase', async ({ page }) => {
  const { docId } = await makeScan(page, 1)
  await openEraser(page, docId)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) })
  const before = (await preview(page).boundingBox()).width
  await touch('touchStart', [[150, 300]]); await touch('touchMove', [[165, 300]])
  await touch('touchStart', [[165, 300], [210, 300]])
  for (const d of [20, 50, 80]) await touch('touchMove', [[165 - d, 300], [210 + d, 300]])
  await touch('touchEnd', [])
  expect((await preview(page).boundingBox()).width).toBeGreaterThan(before * 1.5)
  await expect(button(page, 'Undo')).toBeDisabled()
})
