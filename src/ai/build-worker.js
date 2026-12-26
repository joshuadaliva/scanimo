// Prepares and builds AI pages away from the screen, so nothing on it stops moving.
import { callThrough } from '../cv'
import { buildPage } from './build'
import { preparePage } from './prepare'
import { hasWords } from './words'

const work = { build: buildPage, prepare: preparePage, words: hasWords }
const asked = new Map()
let last = 0
callThrough((op, args, transfer) => new Promise((ok, no) => {
  asked.set(++last, { ok, no })
  postMessage({ ask: last, op, args }, transfer)
}))

onmessage = async ({ data }) => {
  if (data.answer) {
    const a = asked.get(data.answer)
    asked.delete(data.answer)
    return data.error ? a.no(new Error(data.error)) : a.ok(data.result)
  }
  try {
    postMessage({ id: data.id, result: await work[data.name](...data.args) })
  } catch (e) {
    postMessage({ id: data.id, error: e.message || 'x', kind: e.kind })
  }
}
