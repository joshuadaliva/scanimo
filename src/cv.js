// Talks to public/cv-worker.js and handles canvases. Also used inside ai/build-worker.js, where there is no document.
const offscreen = typeof document === 'undefined'
let other // there, the app passes the work on, so the big scanner engine is loaded only once
export const callThrough = (f) => { other = f }
let worker
let seq = 0
const waiting = new Map()

export function call(op, args = {}, transfer = []) {
  if (other) return other(op, args, transfer)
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
  const c = offscreen ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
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

export const grab = (c) => {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height)
  return { data: d.data.buffer, w: c.width, h: c.height }
}
export const put = (img) => {
  const c = newCanvas(img.w, img.h)
  c.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0)
  return c
}

// { corners, sure, seen }. corners is null when there is no paper. Live is faster, for the camera.
export async function findPaper(source, w, h, live = false) {
  const img = grab(shrink(source, w, h, live ? 320 : 420))
  return call('detect', { img, look: live }, [img.data])
}
export const detect = async (source, w, h) => (await findPaper(source, w, h)).corners

// True when the page is too blurry to read well.
export async function isBlurry(source, w, h, corners) {
  const at = (k) => corners.map((p) => p[k])
  const x = Math.min(...at('x')) * w, y = Math.min(...at('y')) * h
  const cw = Math.max(...at('x')) * w - x, ch = Math.max(...at('y')) * h - y
  // Judged at one size, because a big soft photo can still be easy to read.
  const k = Math.min(1, 1500 / Math.max(cw, ch))
  const c = newCanvas(cw * k, ch * k)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, x, y, cw, ch, 0, 0, c.width, c.height)
  const img = grab(c)
  const { value } = await call('sharpness', { img }, [img.data])
  return value !== null && value < BLURRY
}
const BLURRY = 0.41

// Are these two small pictures (96 x 128) of a page the same page? 1 = exactly.
// Shadows are taken out first, and one may be moved a little, because hands are never still.
export function likeness(one, two) {
  const W = 96, H = 128, R = 4
  const ink = (v) => {
    const sum = new Float64Array((W + 1) * (H + 1)) // adds up any block quickly
    for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) { row += v[y * W + x]; sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row }
    return Float32Array.from(v, (p, i) => {
      const x = i % W, y = (i - x) / W, x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(W, x + R + 1), y1 = Math.min(H, y + R + 1)
      const around = (sum[y1 * (W + 1) + x1] - sum[y0 * (W + 1) + x1] - sum[y1 * (W + 1) + x0] + sum[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0))
      return p / Math.max(8, around) - 1
    })
  }
  const a = ink(one), b = ink(two)
  // Block by block, so two pages with the same heading but other words are still different.
  const blocks = []
  for (let top = 4; top < 124; top += 20) for (let left = 4; left < 92; left += 22) {
    let best = -1, much = 0
    for (let my = -3; my <= 3; my++) for (let mx = -3; mx <= 3; mx++) {
      let ab = 0, aa = 0, bb = 0
      for (let y = top; y < top + 20; y++) for (let x = left; x < left + 22; x++) {
        const p = a[y * W + x], q = b[(y + my) * W + x + mx]
        ab += p * q; aa += p * p; bb += q * q
      }
      much = Math.max(much, aa, bb)
      best = Math.max(best, ab / Math.sqrt(aa * bb || 1))
    }
    if (much > 1.2) blocks.push(best) // only where something is printed
  }
  if (!blocks.length) return 1
  blocks.sort((p, q) => p - q)
  const worst = blocks.slice(0, Math.max(1, Math.round(blocks.length * 0.4)))
  return worst.reduce((n, v) => n + v, 0) / worst.length
}

// real = correct the page's shape when the photo was tilted.
export async function warp(canvas, corners, real = true) {
  const img = grab(canvas)
  return put((await call('warp', { img, corners, real }, [img.data])).img)
}

// The page with its printed lines made straight, or null when they are straight already.
export async function straighten(canvas) {
  const small = grab(shrink(canvas, canvas.width, canvas.height, 1600))
  const { bend } = await call('tilt', { img: small }, [small.data])
  if (!bend) return null
  const img = grab(canvas)
  return put((await call('straighten', { img, bend }, [img.data])).img)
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
  offscreen ? canvas.convertToBlob({ type: 'image/jpeg', quality: q }) : new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not save the picture.'))), 'image/jpeg', q))

// Reads a photo file into a canvas, right side up.
export async function readPhoto(blob, max = 3000) {
  if (offscreen) {
    const img = await createImageBitmap(blob)
    try { return shrink(img, img.width, img.height, max) } finally { img.close() }
  }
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
