import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { makeScan, openOptions, openScan } from './helpers'

const save = async (page) => {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Save/ }).click()])
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) }
}
const pagesIn = (pdf) => Number(/\/Count (\d+)/.exec(pdf.toString('latin1'))[1])
const openMenu = async (page, n) => {
  await page.getByRole('button', { name: `Page ${n} options` }).click()
  await page.getByRole('button', { name: 'Export this page' }).click()
}

test('page menu: only that page goes in the PDF', async ({ page }) => {
  const { docId } = await makeScan(page, 3)
  await openScan(page, docId)
  await openMenu(page, 2)
  await expect(page.getByLabel('File name')).toHaveValue(/ - page 2$/)
  await expect(page.getByRole('button', { name: 'Page 2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Page 1', exact: true })).toHaveAttribute('aria-pressed', 'false')
  const { name, data } = await save(page)
  expect(name).toMatch(/page 2\.pdf$/)
  expect(data.subarray(0, 5).toString()).toBe('%PDF-')
  expect(pagesIn(data)).toBe(1)
})
test('page menu: JPG', async ({ page }) => {
  const { docId } = await makeScan(page, 2)
  await openScan(page, docId)
  await openMenu(page, 1)
  await page.getByRole('button', { name: 'JPG' }).click()
  const { name, data } = await save(page)
  expect(name).toMatch(/\.jpg$/)
  expect([data[0], data[1]]).toEqual([0xff, 0xd8])
})
test('Word needs an AI page', async ({ page }) => {
  const { docId } = await makeScan(page, 2, { ai: [2] })
  await openScan(page, docId)
  await openMenu(page, 1)
  await expect(page.getByRole('button', { name: 'Word' })).toBeDisabled()
  await page.getByRole('button', { name: 'Close' }).click()
  await openMenu(page, 2)
  await page.getByRole('button', { name: 'Word' }).click()
  const { name, data } = await save(page)
  expect(name).toMatch(/\.docx$/)
  expect(data.subarray(0, 2).toString()).toBe('PK')
})
test('more pages can still be added, and none chosen cannot be saved', async ({ page }) => {
  const { docId } = await makeScan(page, 3)
  await openScan(page, docId)
  await openMenu(page, 1)
  await page.getByRole('button', { name: 'Page 1', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Choose a page' })).toBeDisabled()
  await page.getByRole('button', { name: 'All pages (3)' }).click()
  expect(pagesIn((await save(page)).data)).toBe(3)
})
test('export from the viewer', async ({ page }) => {
  const { ids } = await makeScan(page, 2)
  await page.goto(`/#/view/${ids[1]}`)
  await page.getByRole('button', { name: 'Export' }).click()
  expect((await save(page)).name).toMatch(/page 2\.pdf$/)
})
test('the Export button of the scan still takes every page', async ({ page }) => {
  const { docId } = await makeScan(page, 2)
  await openScan(page, docId)
  await openOptions(page)
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  expect(pagesIn((await save(page)).data)).toBe(2)
})
