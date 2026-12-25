// Runs the real public/cv-worker.js in Node, with the same OpenCV the app uses.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

let ready
export function loadWorker() {
  ready ||= (async () => {
    const cv = createRequire(import.meta.url)('@techstark/opencv-js')
    if (!cv.Mat) await new Promise((done) => { cv.onRuntimeInitialized = done; cv.then?.(() => done()) })
    const src = readFileSync(new URL('../../public/cv-worker.js', import.meta.url), 'utf8')
    const ops = new Function('self', 'importScripts', `${src}\nreturn ops`)({}, () => {})
    // Not returned alone: OpenCV has a then(), and await would call it.
    return { run: (op, args) => ops[op](cv, args) }
  })()
  return ready
}
// Same random numbers each time
export function dice(seed = 7) {
  let s = seed
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
}
