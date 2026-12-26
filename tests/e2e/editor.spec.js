import { expect, test } from '@playwright/test'
import { darkAt, makeScan, openScan, readDb } from './helpers'

const preview = (page) => page.getByRole('img', { name: 'Page preview' })
const edit = async (page, docId) => {
  await openScan(page, docId)
  await page.getByRole('button', { name: 'Page 1 options' }).click()
  await page.getByRole('button', { name: 'Edit corners, filter or rotation' }).click()
}

test('the page shows before the scanner engine is even loaded', async ({ page, context }) => {
  const { docId } = await makeScan(page, 1)
  await context.route('**/opencv.js', () => {}) // never arrives
  await page.reload()
  await edit(page, docId)
  await expect(preview(page)).toBeVisible({ timeout: 3000 })
  await expect(page.getByRole('button', { name: 'Done' })).toBeEnabled()
})
test('all four looks fill in, and switching saves the right one', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  await edit(page, docId)
  await expect(page.getByRole('group', { name: 'Filters' }).locator('canvas')).toHaveCount(4)
  await page.getByRole('button', { name: 'B&W' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: 'Open page 1' })).toBeVisible()
  expect((await readDb(page, ids[0])).filter).toBe('bw')
})
test('saving at once, before anything is ready, still saves the full page', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  const before = await readDb(page, ids[0])
  await page.reload()
  await edit(page, docId)
  await page.getByRole('button', { name: 'Rotate right' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: 'Open page 1' })).toBeVisible()
  const after = await readDb(page, ids[0])
  expect(after.rotation).toBe(90)
  expect([after.w, after.h]).toEqual([before.h, before.w])
})
test('a turned page opens the right way up', async ({ page }) => {
  const { docId } = await makeScan(page, 1, { rotation: 90 })
  await edit(page, docId)
  await expect(preview(page)).toBeVisible()
  const size = () => preview(page).evaluate((c) => c.width / c.height)
  expect(await size()).toBeLessThan(1) // the canvas itself is upright and CSS turns it
  await page.waitForTimeout(2500)
  expect(await size()).toBeLessThan(1)
})
test('corners can still be changed, and the AI warning still comes', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1, { ai: [1] })
  await edit(page, docId)
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  await page.getByRole('button', { name: 'Whole photo' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(preview(page)).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Save and remove' }).click()
  await expect(page.getByRole('button', { name: 'Open page 1' })).toBeVisible()
  const p = await readDb(page, ids[0])
  expect(p.ai).toBeUndefined()
  expect(p.corners[0]).toEqual({ x: 0, y: 0 })
})
test('a damaged saved picture is made again from the photo', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  await page.evaluate(async (id) => { const { db } = await import('/src/db.js'); await db.pages.update(id, { result: new Blob(['broken']) }) }, ids[0])
  await edit(page, docId)
  await expect(preview(page)).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: 'Open page 1' })).toBeVisible()
  expect(await darkAt(page, ids[0], 0.5, 0.95)).toBeLessThan(0.05)
})
test('a photo that cannot be read says so', async ({ page }) => {
  const { docId, ids } = await makeScan(page, 1)
  await page.evaluate(async (id) => { const { db } = await import('/src/db.js'); await db.pages.update(id, { original: new Blob(['broken']) }) }, ids[0])
  await edit(page, docId)
  await expect(page.getByRole('alert')).toContainText('not a photo')
  await expect(page.getByRole('button', { name: 'Done' })).toBeDisabled()
})
test('a new photo opens with its options, and Save goes to the scan', async ({ page }) => {
  await makeScan(page, 1)
  const jpg = await page.evaluate(async () => {
    const { db } = await import('/src/db.js')
    return [...new Uint8Array(await (await db.pages.toCollection().first()).original.arrayBuffer())]
  })
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg) })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await expect(button('Scan again')).toBeVisible()
  await button('Next').click()
  for (const name of ['Edit', 'Erase', 'AI', 'Export']) await expect(button(name)).toBeVisible()
  await button('Edit').click()
  await button('Grayscale').click()
  await button('Done').click()
  await button('Save').click() // still there after an edit
  await expect(page).toHaveURL(/doc/)
  await button('Open page 1').click()
  await expect(button('Export')).toBeVisible()
  await expect(button('Save')).toHaveCount(0) // only right after a scan
  expect((await readDb(page, Number(page.url().split('/').pop()))).filter).toBe('gray')
})
