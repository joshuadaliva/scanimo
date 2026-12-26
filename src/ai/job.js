// Reads pages with Gemini in the background, so the rest of the app can be used meanwhile.
// It lives outside the screens. It stops when the app is closed; pages that are finished are already saved.
import { useSyncExternalStore } from 'react'
import { db, saveAi } from '../db'
import { readPage } from './gemini'
import { buildPage, preparePage } from './builder'
import { allText } from './layout'

const AT_ONCE = 2
// These hit every page the same way, so the others wait instead of failing too.
const STOPS = ['key', 'limit', 'daily', 'network']

let state = { items: [], stopped: false, rest: 0 } // rest: after a limit, no page is sent before this time
let lanes = AT_ONCE
const running = new Map() // item key -> { stop, tried }
const prepared = new Map() // item key -> what a page that has to wait can use again
let tried = 0 // how often there was a rest since a page was finished
const REST = 8000 // when Google does not say how long
const listeners = new Set()
const emit = (next) => { state = { ...state, ...next }; listeners.forEach((f) => f()) }

// status: wait, prep, read, build (working), rest (Gemini needs a break), done, empty (no text), skipped, failed
const set = (item, more) => {
  if (!state.items.some((i) => i.key === item.key)) return
  emit({ items: state.items.map((i) => (i.key === item.key ? { ...i, ...more } : i)) })
}
const drop = (item) => { prepared.delete(item.key); emit({ items: state.items.filter((i) => i.key !== item.key) }) }

export const getJob = () => state
export const useJob = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, getJob)
const OPEN = ['wait', 'prep', 'read', 'build', 'rest']
const QUEUED = ['wait', 'rest']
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

const fresher = () => { lanes = AT_ONCE; tried = 0; emit({ rest: 0 }) }

// The pages that are being read, or are next. They cannot be changed meanwhile.
export const readingIn = (job) => { const s = summary(job); return new Set(s.active ? s.open.map((i) => i.id) : []) }
export const useReading = () => readingIn(useJob())

let last = 0
// pages: [{ id, n }]. n = its number in the scan. opts: { paper, model, matchFonts, keepImages }
export function addPages(docId, pages, opts) {
  const s = summary(state)
  // Anything still open is kept, and the new pages go behind it.
  const old = s.open.length || s.failed.length ? state.items.filter((i) => i.status !== 'failed' || !pages.some((p) => p.id === i.id)) : []
  const fresh = pages.filter((p) => !old.some((i) => i.id === p.id && OPEN.includes(i.status)))
  if (!s.open.length) fresher()
  emit({ stopped: false, items: [...old, ...fresh.map((p) => ({ key: ++last, id: p.id, n: p.n, docId, opts, status: 'wait' }))] })
  pump()
}

export function cancel() {
  const all = [...running.values()]
  running.clear()
  prepared.clear()
  fresher()
  emit({ items: [], stopped: false })
  all.forEach((c) => c.stop.abort(new DOMException('Stopped', 'AbortError')))
}
// Takes some pages out of the scan. The others go on.
export function stopPages(ids) {
  const mine = state.items.filter((i) => ids.includes(i.id))
  if (!mine.length) return
  if (mine.length === state.items.length) return cancel()
  emit({ items: state.items.filter((i) => !mine.includes(i)) })
  for (const i of mine) {
    const c = running.get(i.key)
    running.delete(i.key)
    prepared.delete(i.key)
    c?.stop.abort(new DOMException('Stopped', 'AbortError'))
  }
  pump()
}
export function retry(model) {
  fresher()
  emit({ stopped: false, items: state.items.map((i) => (i.status === 'failed' ? { ...i, status: 'wait', error: null, opts: { ...i.opts, model } } : QUEUED.includes(i.status) ? { ...i, status: 'wait', opts: { ...i.opts, model } } : i)) })
  pump()
}
// Does not wait for Gemini any longer, so another model can be picked.
export function stopResting() {
  emit({ stopped: true, rest: 0, items: state.items.map((i) => (i.status === 'rest' ? { ...i, status: 'failed' } : i)) })
}
export function skipFailed() {
  emit({ stopped: false, items: state.items.map((i) => (i.status === 'failed' ? { ...i, status: 'skipped', error: null } : i)) })
  pump()
}

function pump() {
  while (!state.stopped && running.size < lanes) {
    const next = state.items.find((i) => QUEUED.includes(i.status))
    if (!next) return
    const pause = state.rest - Date.now()
    if (pause > 0) return void setTimeout(pump, pause)
    const stop = new AbortController()
    const before = tried
    running.set(next.key, { stop })
    set(next, { status: next.status === 'rest' ? 'read' : 'prep', error: null })
    read(next, stop.signal).catch((e) => fail(next, e, stop.signal, before)).finally(() => { running.delete(next.key); pump() })
  }
}

const shape = (p) => JSON.stringify([p.w, p.h, p.corners, p.rotation, p.result?.size])

async function read(item, signal) {
  const page = await db.pages.get(item.id)
  if (signal.aborted) return
  if (!page) return drop(item) // deleted meanwhile
  let ready = prepared.get(item.key)
  if (ready?.shape !== shape(page)) {
    set(item, { status: 'prep' })
    ready = { shape: shape(page), ...(await preparePage(page.result)) }
    if (signal.aborted) return
    prepared.set(item.key, ready)
  }
  const { scan, jpg } = ready
  set(item, { status: 'read' })
  const reply = await readPage(jpg, item.opts.model, signal)
  if (signal.aborted) return
  tried = 0
  prepared.delete(item.key)
  set(item, { status: 'build' })
  const ai = await buildPage(reply, scan ? { ...page, result: scan } : page, item.opts)
  if (scan) ai.scan = scan // what the AI saw, to compare with
  ai.made = Date.now() // tells this AI page from an older one
  if (signal.aborted) return
  const now = await db.pages.get(item.id)
  if (signal.aborted) return
  if (!now) return drop(item)
  // The page was edited or retaken while it was read: this answer no longer fits.
  if (shape(now) !== shape(page)) return set(item, { status: 'wait' })
  await saveAi(item.id, ai, allText(ai.items))
  set(item, { status: 'done' })
}

function fail(item, e, signal, before) {
  if (signal.aborted) return
  if (e.kind === 'empty') return set(item, { status: 'empty' })
  // Two at once can be too much for a free key: rest and go on one by one. Another limit right after the rest: give up.
  if (e.kind === 'limit' && !before) {
    lanes = 1
    tried = 1
    emit({ rest: Math.max(state.rest, Date.now() + (e.wait === undefined ? REST : e.wait + 1000)) })
    return set(item, { status: 'rest', error: e })
  }
  prepared.delete(item.key)
  set(item, { status: 'failed', error: e })
  if (STOPS.includes(e.kind)) emit({ stopped: true })
}

// Closing the tab would lose the pages that are not finished yet.
if (typeof addEventListener === 'function') addEventListener('beforeunload', (e) => { if (running.size) e.preventDefault() })
