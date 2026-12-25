import { beforeEach, expect, test, vi } from 'vitest'
import pack from '../../package.json'

let store, app
const open = async () => { vi.resetModules(); app = await import('../../src/updates') } // the app starts again
beforeEach(async () => {
  store = new Map()
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), get length() { return store.size } })
  await open()
})

test('the version and its notes belong together', () => {
  expect(app.RELEASE.version).toBe(pack.version)
  expect(app.versionName).not.toMatch(/\.0$/)
  expect(app.RELEASE.notes.length).toBeGreaterThan(0)
  for (const n of app.RELEASE.notes) expect(n.length).toBeLessThan(50)
})
test('first install: no message, now and the next time', async () => {
  expect(app.hasNews(false)).toBe(false)
  await open()
  expect(app.hasNews(true)).toBe(false)
})
test('just updated, from a version that did not remember anything yet', async () => {
  expect(app.hasNews(true)).toBe(true)
  await open()
  expect(app.hasNews(true)).toBe(true) // stays until it is closed
})
test('someone without scans but with settings had the app before', () => {
  store.set('gemini-model', 'x')
  expect(app.hasNews(false)).toBe(true)
})
test('just updated from an older version, also without scans', () => {
  store.set('seen-version', '3.3.0')
  expect(app.hasNews(false)).toBe(true)
})
test('closed: gone, also after a restart, and it comes back for the next version', async () => {
  app.hasNews(true); app.closeNews()
  expect(app.hasNews(true)).toBe(false)
  await open()
  expect(app.hasNews(true)).toBe(false)
  store.set('seen-version', '3.3.0'); await open()
  expect(app.hasNews(true)).toBe(true)
})
test('opened again from Settings', () => {
  app.hasNews(true); app.closeNews(); app.openNews()
  expect(app.hasNews(true)).toBe(true)
})
test('storage is blocked: no message that can never be closed', async () => {
  vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked') } })
  await open()
  expect(app.hasNews(true)).toBe(false)
  expect(() => app.closeNews()).not.toThrow()
})
test('date and time are short', () => {
  expect(app.timeText(new Date(2026, 11, 26, 9, 15).getTime())).toBe('Dec 26, 9:15 AM')
  expect(app.timeText(new Date(2027, 0, 2, 20, 5).getTime())).toBe('Jan 2, 8:05 PM')
})
test('looks for a newer version when the app is opened again and there is internet', () => {
  let shown, options
  const update = vi.fn(async () => {})
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: (_, f) => { shown = f } })
  vi.stubGlobal('navigator', { onLine: true })
  vi.useFakeTimers()
  app.watchUpdates((o) => { options = o })
  options.onRegisteredSW('', undefined) // no service worker here
  options.onRegisteredSW('', { update })
  shown(); expect(update).toHaveBeenCalledTimes(1)
  document.visibilityState = 'hidden'; shown(); expect(update).toHaveBeenCalledTimes(1)
  document.visibilityState = 'visible'; navigator.onLine = false; shown(); expect(update).toHaveBeenCalledTimes(1)
  vi.useRealTimers()
})
