// Which version this is, what changed in it, and whether a newer one is ready.
import { useSyncExternalStore } from 'react'

// For every update: raise "version" in package.json and here, and write what changed, in short plain words.
export const RELEASE = {
  version: '3.10.0',
  notes: ['Scan with AI and Export are under the 3 dots', 'Back buttons say where they go', 'Hold a page or a scan to select it at once', 'Open your new pages from the camera at once', 'A button takes you back to the top of a long list', 'Privacy & Terms are in Settings'],
}
export const versionName = RELEASE.version.replace(/\.0$/, '')
/* global __BUILT__ */
export const builtAt = typeof __BUILT__ === 'undefined' ? 0 : __BUILT__
// In the time of this phone: "Dec 26, 9:15 AM"
export const timeText = (t) => {
  const d = new Date(t)
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ')}`
}

// The message about this version stays until it is closed.
const KEY = 'seen-version'
let open = null // null = not decided yet
let ready = false // a newer version is on this phone
const listeners = new Set()
const tell = () => listeners.forEach((f) => f())
const listen = (f) => { listeners.add(f); return () => listeners.delete(f) }
const saveSeen = () => { try { localStorage.setItem(KEY, RELEASE.version) } catch { /* private mode */ } }

// used = there are scans here, so the app is not new on this phone.
export function hasNews(used) {
  if (open !== null) return open
  let seen = null, settings = false
  try { seen = localStorage.getItem(KEY); settings = localStorage.length > 0 } catch { return false }
  open = seen ? seen !== RELEASE.version : used || settings
  if (!open) saveSeen()
  return open
}
export const useNews = (used) => useSyncExternalStore(listen, () => hasNews(used))
export function closeNews() { saveSeen(); open = false; tell() }
export function openNews() { open = true; tell() }

export const useUpdate = () => useSyncExternalStore(listen, () => ready)
export function setReady() { ready = true; tell() }

// Looks for a newer version when the app is opened again, not only when it starts.
export function watchUpdates(registerSW) {
  registerSW({
    immediate: true,
    onNeedReload: setReady, // the new version is on this phone, but this page is still the old one
    onRegisteredSW(_, reg) {
      if (!reg) return
      const look = () => { if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {}) }
      document.addEventListener('visibilitychange', look)
      setInterval(look, 30 * 60 * 1000)
    },
  })
}
