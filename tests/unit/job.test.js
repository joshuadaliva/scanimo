import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Everything around the queue is replaced, so only the queue itself is tested.
const pages = new Map()
const saved = []
const ais = []
const prepared = [] // ids
const calls = [] // { id, model, signal, ok, no }
vi.mock('../../src/db', () => ({ db: { pages: { get: async (id) => pages.get(id) } }, saveAi: async (id, ai) => { saved.push(id); ais.push(ai) } }))
vi.mock('../../src/cv', () => ({ readPhoto: async (b) => b, toBlob: async (b) => b, shrink: (b) => b, straighten: async (b) => { if (b.broken) throw new Error('no memory'); return b.tilted ? { ...b, size: 9 } : null } }))
vi.mock('../../src/ai/layout', () => ({ allText: () => '' }))
vi.mock('../../src/ai/builder', async () => ({ preparePage: ((real) => (b) => { prepared.push(b.id); return real(b) })((await vi.importActual('../../src/ai/prepare')).preparePage), buildPage: async (reply) => { if (reply === 'empty') throw Object.assign(new Error('No text'), { kind: 'empty' }); return { items: [] } } }))
vi.mock('../../src/ai/gemini', () => ({
  readPage: (jpg, model, signal) => new Promise((ok, no) => {
    calls.push({ id: jpg.id, size: jpg.size, model, ok, no })
    signal.addEventListener('abort', () => no(signal.reason))
  }),
}))
const job = await import('../../src/ai/job')
const { skipNote } = await import('../../src/ai/skipped')

const opts = { paper: 'a4', model: 'm1' }
const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }
const statuses = () => job.getJob().items.map((i) => i.status)
const error = (kind, wait) => Object.assign(new Error(kind), { kind, wait })
const start = async (...ids) => { job.addPages(1, ids.map((id) => ({ id, n: id })), opts); await tick() }
const answer = async (id, reply = {}) => { calls.findLast((c) => c.id === id).ok(reply); await tick() }
const refuse = async (id, kind, wait) => { calls.findLast((c) => c.id === id).no(error(kind, wait)); await tick() }

beforeEach(() => {
  vi.useFakeTimers()
  job.cancel(); pages.clear(); saved.length = 0; ais.length = 0; calls.length = 0
  for (let id = 1; id <= 6; id++) pages.set(id, { id, w: 10, h: 10, corners: [], rotation: 0, result: { id, size: 5 } })
})
afterEach(async () => { job.cancel(); await tick(); vi.useRealTimers() })

test('two pages at once, never three, and the next one starts when one is done', async () => {
  await start(1, 2, 3, 4)
  expect(statuses()).toEqual(['read', 'read', 'wait', 'wait'])
  await answer(2)
  expect(statuses()).toEqual(['read', 'done', 'read', 'wait'])
  await answer(1); await answer(3); await answer(4)
  expect(saved).toEqual([2, 1, 3, 4])
  expect(job.summary(job.getJob())).toMatchObject({ finished: true, active: false })
})
test('a page without text is skipped and the rest goes on', async () => {
  await start(1, 2)
  await answer(1, 'empty'); await answer(2)
  expect(statuses()).toEqual(['empty', 'done'])
  expect(skipNote(job.getJob().items)).toBe('Page 1 has no text, so it was skipped.')
})
test('one page fails: the others still finish, then it can be tried again with another model', async () => {
  await start(1, 2, 3)
  await refuse(1, 'busy'); await answer(2); await answer(3)
  expect(statuses()).toEqual(['failed', 'done', 'done'])
  expect(job.summary(job.getJob()).finished).toBe(false)
  job.retry('m2'); await tick()
  expect(calls.at(-1)).toMatchObject({ id: 1, model: 'm2' })
  await answer(1)
  expect(job.summary(job.getJob()).finished).toBe(true)
  expect(saved).toEqual([2, 3, 1])
})
test('a failed page can be skipped', async () => {
  await start(1, 2)
  await refuse(1, 'model'); await answer(2)
  job.skipFailed()
  expect(statuses()).toEqual(['skipped', 'done'])
  expect(job.summary(job.getJob()).finished).toBe(true)
})
for (const kind of ['key', 'network', 'daily']) {
  test(`${kind} problem: no more pages are sent`, async () => {
    await start(1, 2, 3, 4)
    await refuse(1, kind); await answer(2)
    expect(statuses()).toEqual(['failed', 'done', 'wait', 'wait'])
    expect(calls).toHaveLength(2)
    job.retry('m1'); await tick()
    expect(statuses()).toEqual(['read', 'done', 'read', 'wait'])
  })
}
test('limit with two at once: rests, then goes on one by one', async () => {
  await start(1, 2, 3)
  await refuse(1, 'limit'); await refuse(2, 'limit')
  expect(statuses()).toEqual(['rest', 'rest', 'wait'])
  expect(calls).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(8100)
  expect(statuses()).toEqual(['read', 'rest', 'wait'])
  await answer(1); expect(statuses()).toEqual(['done', 'read', 'wait'])
  await answer(2); await answer(3)
  expect(saved).toEqual([1, 2, 3])
})
test('limit again when alone: stops and says so', async () => {
  await start(1, 2)
  await refuse(1, 'limit'); await refuse(2, 'limit')
  await vi.advanceTimersByTimeAsync(8100)
  await refuse(1, 'limit')
  expect(statuses()).toEqual(['failed', 'rest'])
  expect(job.summary(job.getJob()).active).toBe(false)
})
test('Google says how long to wait: that time is used, and the page is not prepared again', async () => {
  await start(1)
  const before = Date.now()
  await refuse(1, 'limit', 24000)
  expect(statuses()).toEqual(['rest'])
  expect(job.getJob().rest - before).toBe(25000)
  await vi.advanceTimersByTimeAsync(24000); expect(calls).toHaveLength(1)
  prepared.length = 0
  await vi.advanceTimersByTimeAsync(1100); expect(calls).toHaveLength(2)
  expect(statuses()).toEqual(['read']); expect(prepared).toEqual([])
  await answer(1)
  expect(statuses()).toEqual(['done']); expect(saved).toEqual([1])
})
test('a page changed during the rest is prepared again', async () => {
  await start(1); await refuse(1, 'limit')
  pages.set(1, { ...pages.get(1), rotation: 90, result: { id: 1, size: 7 } })
  await vi.advanceTimersByTimeAsync(8100)
  expect(calls.at(-1).size).toBe(7)
})
test('many pages: a limit after every few pages only means another rest', async () => {
  await start(1, 2, 3, 4)
  await refuse(1, 'limit'); await refuse(2, 'limit')
  for (const id of [1, 2, 3]) { if (id === 1 || id === 3) await vi.advanceTimersByTimeAsync(8100); await answer(id); if (id === 2) await refuse(3, 'limit') }
  expect(statuses()).toEqual(['done', 'done', 'done', 'read'])
  await answer(4)
  expect(job.summary(job.getJob()).finished).toBe(true)
})
test('one page is done while the other one rests', async () => {
  await start(1, 2)
  await refuse(1, 'limit'); await answer(2)
  expect(statuses()).toEqual(['rest', 'done'])
  await vi.advanceTimersByTimeAsync(8100); await answer(1)
  expect(statuses()).toEqual(['done', 'done'])
})
test('another model instead of waiting', async () => {
  await start(1, 2, 3)
  await refuse(1, 'limit', 60000); await refuse(2, 'limit', 60000)
  job.stopResting(); await tick()
  expect(statuses()).toEqual(['failed', 'failed', 'wait'])
  expect(job.getJob().items[0].error.kind).toBe('limit')
  expect(job.summary(job.getJob()).active).toBe(false)
  await vi.advanceTimersByTimeAsync(70000); expect(calls).toHaveLength(2) // nothing is sent behind the user's back
  job.retry('m2'); await tick()
  expect(statuses()).toEqual(['read', 'read', 'wait'])
  expect(calls.slice(2).map((c) => c.model)).toEqual(['m2', 'm2'])
})
test('cancel during the rest: nothing is sent later, and a new scan does not have to wait', async () => {
  await start(1); await refuse(1, 'limit', 60000)
  job.cancel(); await start(2)
  expect(calls.map((c) => c.id)).toEqual([1, 2])
  await vi.advanceTimersByTimeAsync(70000); expect(calls).toHaveLength(2)
})
test('cancel stops everything and saves nothing more', async () => {
  await start(1, 2, 3)
  await answer(1)
  const open = calls.at(-1)
  job.cancel(); open.ok({}); await tick()
  expect(job.getJob().items).toEqual([])
  expect(saved).toEqual([1])
  expect(calls).toHaveLength(3)
})
test('a page deleted while it is read is dropped quietly', async () => {
  await start(1, 2)
  pages.delete(1); await answer(1); await answer(2)
  expect(job.getJob().items.map((i) => i.id)).toEqual([2])
  expect(saved).toEqual([2])
})
test('a page that was cropped while it is read is read again', async () => {
  await start(1)
  pages.set(1, { ...pages.get(1), w: 99 })
  await answer(1)
  expect(saved).toEqual([])
  expect(calls).toHaveLength(2)
  await answer(1)
  expect(saved).toEqual([1])
})
test('more pages can be added while it runs, the same page is not sent twice', async () => {
  await start(1, 2)
  await start(2, 3)
  expect(job.getJob().items.map((i) => i.id)).toEqual([1, 2, 3])
  expect(calls).toHaveLength(2)
})
test('a new scan after a finished one starts with a clean list', async () => {
  await start(1); await answer(1)
  await start(2)
  expect(job.getJob().items.map((i) => i.id)).toEqual([2])
})
test('note for several skipped pages', () => {
  expect(skipNote([{ n: 1, status: 'empty' }, { n: 3, status: 'empty' }, { n: 4, status: 'skipped' }, { n: 5, status: 'done' }])).toBe('Pages 1, 3 have no text, so they were skipped. Page 4 was skipped.')
  expect(skipNote([])).toBe('')
})
test('a tilted page: the AI gets the straight picture, it is kept to compare with, and the scan stays as it is', async () => {
  pages.set(1, { ...pages.get(1), result: { id: 1, size: 5, tilted: true } })
  await start(1, 2); await answer(1); await answer(2)
  expect([1, 2].map((id) => calls.find((c) => c.id === id).size)).toEqual([9, 5])
  expect(saved.map((id, i) => [id, ais[i].scan?.size]).sort()).toEqual([[1, 9], [2, undefined]])
  expect(pages.get(1).result).toEqual({ id: 1, size: 5, tilted: true })
})
test('straightening fails: the page is read as it is', async () => {
  pages.set(1, { ...pages.get(1), result: { id: 1, size: 5, broken: true } })
  await start(1); await answer(1)
  expect(statuses()).toEqual(['done'])
  expect(calls[0].size).toBe(5)
})

const reading = () => [...job.readingIn(job.getJob())]
test('pages are locked while they are read or next, and free again when they are done', async () => {
  expect(reading()).toEqual([])
  await start(1, 2, 3)
  expect(reading()).toEqual([1, 2, 3])
  await answer(1)
  expect(reading()).toEqual([2, 3])
  await answer(2); await answer(3)
  expect(reading()).toEqual([])
})
test('a break for the limit keeps the page locked, a problem frees it', async () => {
  await start(1)
  await refuse(1, 'limit', 5)
  expect(reading()).toEqual([1])
  job.cancel()
  await start(2)
  await refuse(2, 'model')
  expect(reading()).toEqual([])
})
test('stopping one page: it is not saved, the others go on', async () => {
  await start(1, 2, 3)
  job.stopPages([1]); await tick()
  expect(reading()).toEqual([2, 3])
  expect(calls.map((c) => c.id)).toEqual([1, 2, 3]) // page 3 takes its place
  await answer(1); await answer(2); await answer(3)
  expect(saved).toEqual([2, 3])
  expect(job.summary(job.getJob()).finished).toBe(true)
})
test('stopping a page that waits, all pages, or one that is not there', async () => {
  await start(1, 2, 3)
  job.stopPages([3]); await tick()
  expect(statuses()).toEqual(['read', 'read'])
  job.stopPages([99]); await tick()
  expect(statuses()).toEqual(['read', 'read'])
  job.stopPages([1, 2]); await tick()
  expect(job.getJob().items).toEqual([])
  await answer(1)
  expect(saved).toEqual([])
})
test('a stopped page can be scanned again', async () => {
  await start(1, 2)
  job.stopPages([1]); await tick()
  await start(1)
  await answer(1); await answer(2)
  expect(saved.sort()).toEqual([1, 2])
})
test('every AI page knows when it was made', async () => {
  await start(1); await answer(1)
  expect(ais.at(-1).made).toBe(Date.now())
})
