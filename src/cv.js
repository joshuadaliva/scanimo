// Talks to public/cv-worker.js and handles canvases.
let worker
let seq = 0
const waiting = new Map()

function call(op, args = {}, transfer = []) {
  if (!worker) {
    worker = new Worker('/cv-worker.js')
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id)
      if (!w) return
      waiting.delete(data.id)
      if (data.error) w.reject(new Error(data.error))
      else w.resolve(data)
    }
    worker.onerror = (e) => {
      waiting.forEach((w) => w.reject(new Error(e.message || 'The scanner could not start.')))
      waiting.clear()
      worker.terminate()
      worker = null
    }
  }
  const id = ++seq
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    worker.postMessage({ id, op, ...args }, transfer)
  })
}

export const warmup = () => call('warmup')

export function newCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

export function shrink(source, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h))
  const c = newCanvas(w * k, h * k)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, c.width, c.height)
  return c
}

const grab = (c) => {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height)
  return { data: d.data.buffer, w: c.width, h: c.height }
}
const put = (img) => {
  const c = newCanvas(img.w, img.h)
  c.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0)
  return c
}

export async function detect(source, w, h, size = 420) {
  const img = grab(shrink(source, w, h, size))
  return (await call('detect', { img }, [img.data])).corners
}

export async function warp(canvas, corners) {
  const img = grab(canvas)
  return put((await call('warp', { img, corners }, [img.data])).img)
}

export async function applyFilter(canvas, name) {
  if (name === 'original') return canvas
  const img = grab(canvas)
  return put((await call('filter', { img, name }, [img.data])).img)
}

export function rotate(canvas, deg) {
  const turn = ((deg % 360) + 360) % 360
  if (!turn) return canvas
  const side = turn % 180 !== 0
  const c = newCanvas(side ? canvas.height : canvas.width, side ? canvas.width : canvas.height)
  const ctx = c.getContext('2d')
  ctx.translate(c.width / 2, c.height / 2)
  ctx.rotate((turn * Math.PI) / 180)
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
  return c
}

export const toBlob = (canvas, q = 0.88) =>
  new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not save the picture.'))), 'image/jpeg', q))

// Reads a photo file into a canvas, right side up.
export async function readPhoto(blob, max = 3000) {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return shrink(img, img.naturalWidth, img.naturalHeight, max)
  } catch {
    throw new Error('This file is not a photo the app can open. Try a JPG or PNG.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const WHOLE = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
export const GUESS = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]

// Corners must go around in order without crossing.
export function validCorners(c) {
  let area = 0
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], d = c[(i + 2) % 4]
    if ((b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x) <= 0) return false
    area += a.x * b.y - b.x * a.y
  }
  return area / 2 > 0.01
}
