// Reads pages with Gemini in the background, so the rest of the app can be used meanwhile.
// It lives outside the screens. It stops when the app is closed; pages that are finished are already saved.
import { useSyncExternalStore } from 'react'
import { db, saveAi } from '../db'
import { readPhoto, shrink, straighten, toBlob } from '../cv'
import { readPage } from './gemini'
import { buildPage } from './build'
import { allText } from './layout'

const AT_ONCE = 2
// These hit every page the same way, so the others wait instead of failing too.
const STOPS = ['key', 'limit', 'network']

let state = { items: [], stopped: false }
let lanes = AT_ONCE
const running = new Map() // item key -> { stop, alone }
let rest = 0 // after a limit, no new page before this time
const REST = 8000
const listeners = new Set()
const emit = (next) => { state = { ...state, ...next }; listeners.forEach((f) => f()) }

// status: wait, prep, read, build (working), done, empty (no text), skipped, failed
const set = (item, more) => {
  if (!state.items.some((i) => i.key === item.key)) return
  emit({ items: state.items.map((i) => (i.key === item.key ? { ...i, ...more } : i)) })
}
const drop = (item) => emit({ items: state.items.filter((i) => i.key !== item.key) })

export const getJob = () => state
export const useJob = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, getJob)
const OPEN = ['wait', 'prep', 'read', 'build']
export function summary({ items, stopped }) {
  const of = (...s) => items.filter((i) => s.includes(i.status))
  const failed = of('failed')
  const open = of(...OPEN)
  return {
    total: items.length, done: of('done'), failed, open,
    active: open.length > 0 && !stopped,
    finished: items.length > 0 && !open.length && !failed.length,
  }
}

let last = 0
// pages: [{ id, n }]. n = its number in the scan. opts: { paper, model, matchFonts, keepImages }
export function addPages(docId, pages, opts) {
  const s = summary(state)
  // Anything still open is kept, and the new pages go behind it.
  const old = s.open.length || s.failed.length ? state.items.filter((i) => i.status !== 'failed' || !pages.some((p) => p.id === i.id)) : []
  const fresh = pages.filter((p) => !old.some((i) => i.id === p.id && OPEN.includes(i.status)))
  if (!s.open.length) lanes = AT_ONCE
  emit({ stopped: false, items: [...old, ...fresh.map((p) => ({ key: ++last, id: p.id, n: p.n, docId, opts, status: 'wait' }))] })
  pump()
}

export function cancel() {
  const all = [...running.values()]
  running.clear()
  emit({ items: [], stopped: false })
  rest = 0
  all.forEach((c) => c.stop.abort(new DOMException('Stopped', 'AbortError')))
}
export function retry(model) {
  lanes = AT_ONCE
  rest = 0
  emit({ stopped: false, items: state.items.map((i) => (i.status === 'failed' ? { ...i, status: 'wait', error: null, opts: { ...i.opts, model } } : i.status === 'wait' ? { ...i, opts: { ...i.opts, model } } : i)) })
  pump()
}
export function skipFailed() {
  emit({ stopped: false, items: state.items.map((i) => (i.status === 'failed' ? { ...i, status: 'skipped', error: null } : i)) })
  pump()
}

function pump() {
  while (!state.stopped && running.size < lanes) {
    const next = state.items.find((i) => i.status === 'wait')
    if (!next) return
    const pause = rest - Date.now()
    if (pause > 0) return void setTimeout(pump, pause)
    const stop = new AbortController()
    const alone = lanes === 1
    running.set(next.key, { stop, alone })
    set(next, { status: 'prep' })
    read(next, stop.signal).catch((e) => fail(next, e, stop.signal, alone)).finally(() => { running.delete(next.key); pump() })
  }
}

const shape = (p) => JSON.stringify([p.w, p.h, p.corners, p.rotation, p.result?.size])

async function read(item, signal) {
  const page = await db.pages.get(item.id)
  if (signal.aborted) return
  if (!page) return drop(item) // deleted meanwhile
  const photo = await readPhoto(page.result)
  // The AI reads a tilted table wrong. The saved scan itself stays as it is.
  const flat = await straighten(photo).catch(() => null)
  const scan = flat && (await toBlob(flat, 0.92))
  const jpg = await toBlob(shrink(flat || photo, photo.width, photo.height, 2200), 0.88)
  if (signal.aborted) return
  set(item, { status: 'read' })
  const reply = await readPage(jpg, item.opts.model, signal)
  if (signal.aborted) return
  set(item, { status: 'build' })
  const ai = await buildPage(reply, scan ? { ...page, result: scan } : page, item.opts)
  if (scan) ai.scan = scan // what the AI saw, to compare with
  if (signal.aborted) return
  const now = await db.pages.get(item.id)
  if (signal.aborted) return
  if (!now) return drop(item)
  // The page was edited or retaken while it was read: this answer no longer fits.
  if (shape(now) !== shape(page)) return set(item, { status: 'wait' })
  await saveAi(item.id, ai, allText(ai.items))
  set(item, { status: 'done' })
}

function fail(item, e, signal, alone) {
  if (signal.aborted) return
  if (e.kind === 'empty') return set(item, { status: 'empty' })
  // Two at once can be too much for a free key: rest a little and go on one by one before giving up.
  if (e.kind === 'limit' && !alone) {
    lanes = 1
    rest = Date.now() + REST
    return set(item, { status: 'wait' })
  }
  set(item, { status: 'failed', error: e })
  if (STOPS.includes(e.kind)) emit({ stopped: true })
}

// Closing the tab would lose the pages that are not finished yet.
if (typeof addEventListener === 'function') addEventListener('beforeunload', (e) => { if (running.size) e.preventDefault() })
