// Runs the heavy work of an AI page in the background. A phone that cannot do that does it the old way.
import { call } from '../cv'
import { AiError } from './gemini'

let worker // null = not possible here
const open = new Map()
let last = 0

const here = async (name, args) => {
  if (name === 'build') return (await import('./build')).buildPage(...args)
  if (name === 'words') return (await import('./words')).hasWords(...args)
  return (await import('./prepare')).preparePage(...args)
}

function start() {
  if (worker !== undefined) return
  worker = null
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || !OffscreenCanvas.prototype.convertToBlob) return
  try { worker = new Worker(new URL('./build-worker.js', import.meta.url), { type: 'module' }) } catch { return }
  worker.onmessage = ({ data }) => {
    // It needs the scanner engine, which has a worker of its own already.
    if (data.ask) {
      const to = worker
      const answer = (more, transfer) => to.postMessage({ answer: data.ask, ...more }, transfer)
      return void call(data.op, data.args, data.args.img ? [data.args.img.data] : []).then(({ id, ...result }) => answer({ result }, result.img ? [result.img.data] : []), (e) => answer({ error: e.message || 'x' }))
    }
    const w = open.get(data.id)
    if (!w) return
    open.delete(data.id)
    if (data.error === undefined) w.ok(data.result)
    else if (data.kind) w.no(new AiError(data.error, data.kind))
    else w.again() // not a problem of the page itself, so try it here
  }
  // It could not start, or the phone stopped it.
  worker.onerror = (e) => {
    e.preventDefault?.()
    worker.terminate()
    worker = null
    const all = [...open.values()]
    open.clear()
    all.forEach((w) => w.again())
  }
}

function run(name, ...args) {
  start()
  if (!worker) return here(name, args)
  return new Promise((ok, no) => {
    const id = ++last
    open.set(id, { ok, no, again: () => here(name, args).then(ok, no) })
    worker.postMessage({ id, name, args })
  })
}

export const warmBuilder = () => start() // so it is there when it is needed
export const preparePage = (result) => run('prepare', result)
// Is there any text on this page? When that cannot be found out, it counts as yes.
export const hasWords = (result) => run('words', result).catch(() => true)
// Only what the builder needs goes over: a page also holds its photo and more.
export const buildPage = (reply, { w, h, filter, result }, opts) => run('build', reply, { w, h, filter, result }, opts)
