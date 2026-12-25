// Makes the paper around cut out ink white, and helps to follow a light pen.
// Works on plain pixels, like ink.js: img = { data, width, height, pageW }.
import { pieces } from './ink'

const low = (d, i) => Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])
const high = (d, i) => Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])

// The highest (or lowest) value within r pixels, first along the rows, then along the columns
function widest(src, w, h, r, top) {
  const better = top ? (a, b) => a >= b : (a, b) => a <= b
  const pass = (from, n, len, step, next) => {
    const out = new Uint8Array(from.length), queue = new Int32Array(len)
    for (let k = 0; k < n; k++) {
      const at = k * next
      let head = 0, tail = 0
      for (let i = 0; i < len + r; i++) {
        if (i < len) {
          while (tail > head && better(from[at + i * step], from[at + queue[tail - 1] * step])) tail--
          queue[tail++] = i
        }
        if (i < r) continue
        while (queue[head] < i - 2 * r) head++
        out[at + (i - r) * step] = from[at + queue[head] * step]
      }
    }
    return out
  }
  return pass(pass(src, h, w, 1, w), w, h, w, 1)
}
const closed = (src, w, h, r) => widest(widest(src, w, h, r, true), w, h, r, false)

// Wrinkles and shadows are light, gray and soft. Strokes are thin, and logos have color or a clear edge: those stay.
// faint = a pen that is almost as light as a wrinkle was used here.
export function whiten({ data: d, width: w, height: h, pageW = w }, faint = false) {
  const n = w * h, unit = Math.max(1, Math.round(pageW / 850))
  const r = Math.max(4, Math.round(pageW * 0.012))
  const lo = new Uint8Array(n), hi = new Uint8Array(n)
  for (let i = 0; i < n; i++) { lo[i] = low(d, i); hi[i] = high(d, i) }
  // What is left when everything thinner than 2r is taken away: the paper, and big solid areas
  const base = closed(lo, w, h, r), top = closed(hi, w, h, r)
  const keep = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (base[i] < 175 || top[i] - base[i] > 26) keep[i] = 1
  for (const list of pieces(w, h, (i) => !keep[i] && base[i] < 246)) {
    const depth = 255 - list.map((i) => base[i]).sort((a, b) => a - b)[Math.floor(list.length * 0.1)]
    const steps = []
    for (const i of list) {
      const x = i % w
      for (const k of [x >= 3 * unit && i - 3 * unit, x < w - 3 * unit && i + 3 * unit, i - 3 * unit * w, i + 3 * unit * w]) if (k !== false && k >= 0 && k < n && !keep[k] && base[k] >= 246) steps.push(base[k] - base[i])
    }
    // A light gray area with a clear edge all around was printed.
    if (steps.length > 20 && steps.sort((a, b) => a - b)[steps.length >> 1] > depth * 0.6) for (const i of list) keep[i] = 1
  }
  // Pale gold is as light as a wrinkle, but its color is the same all over. A wrinkle is gray, or has all colors mixed.
  const color = tinted(d, w, h, 2 * unit)
  const nearColor = near(color, w, h, 8 * unit)
  const set = (i, k) => { for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.min(255, Math.round(d[i * 4 + c] * k)) }
  for (let i = 0; i < n; i++) if (!keep[i] && !color[i]) set(i, 255 / base[i])
  const clean = (i) => { const v = low(d, i); if (v >= 200 && !color[i]) set(i, Math.min(255, 200 + (v - 200) * 1.6) / v) }
  for (let i = 0; i < n; i++) if (!keep[i] && low(d, i) > 249) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255
  for (const list of pieces(w, h, (i) => !keep[i] && low(d, i) < 253)) {
    const ink = list.some((i) => low(d, i) < (faint ? 200 : 215))
    // The pale outline of a colored logo
    if (!ink && list.some((i) => nearColor[i]) && list.length > 12 * unit * unit) continue
    // Creases are thin, but never become as dark as ink.
    if (ink || list.some((i) => color[i]) || (faint && list.length > 60 * unit * unit)) list.forEach(clean)
    else for (const i of list) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255
  }
}
// Pixels in a part that has one color, also a very light one
function tinted(d, w, h, r) {
  const W = w + 1, sums = [0, 1].map(() => new Float64Array(W * (h + 1)))
  for (let y = 0; y < h; y++) for (let k = 0; k < 2; k++) for (let x = 0, row = 0; x < w; x++) {
    const i = (y * w + x) * 4
    row += k ? d[i + 1] - (d[i] + d[i + 2]) / 2 : d[i] - d[i + 2]
    sums[k][(y + 1) * W + x + 1] = sums[k][y * W + x + 1] + row
  }
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r) * W, y1 = Math.min(h, y + r + 1) * W
    const [a, b] = sums.map((s) => (s[y1 + x1] - s[y0 + x1] - s[y1 + x0] + s[y0 + x0]) / ((x1 - x0) * ((y1 - y0) / W)))
    if (Math.hypot(a, b) > 11 && low(d, y * w + x) < 246) out[y * w + x] = 1
  }
  return out
}
const near = (map, w, h, r) => widest(map, w, h, r, true)

// How dark the pen is inside the box, away from printed words: 0 = black, 255 = nothing found.
export function penLevel({ data: d, width: w, height: h, pageW = w }, box, areas) {
  const unit = Math.max(1, Math.round(pageW / 850)), far = [2, 2 * unit, 5 * unit, 9 * unit]
  const cores = []
  for (let y = Math.max(2, Math.floor(box.y0)); y < Math.min(h - 2, box.y1); y++) for (let x = Math.max(2, Math.floor(box.x0)); x < Math.min(w - 2, box.x1); x++) {
    const i = y * w + x, v = low(d, i)
    if (v > 228 || areas.some((a) => x >= a.x0 - 2 && x <= a.x1 + 2 && y >= a.y0 - 2 && y <= a.y1 + 2)) continue
    const lighter = (dx, dy) => { const a = x + dx, b = y + dy; return a < 0 || b < 0 || a >= w || b >= h || low(d, b * w + a) > v + 12 }
    // The soft edge of a stroke has a darker side. It says nothing about the pen.
    const middle = (s) => v <= low(d, i - s) + 3 && v <= low(d, i + s) + 3
    if (v < 120 || (middle(1) && far.some((r) => lighter(r, 0) && lighter(-r, 0))) || (middle(w) && far.some((r) => lighter(0, r) && lighter(0, -r)))) cores.push(v)
  }
  return cores.length < 20 ? 255 : cores.sort((a, b) => a - b)[Math.floor(cores.length * 0.7)]
}

// A copy where a light pen is as dark as a normal one, so it can be followed. Gives null for a normal pen.
// depth: how much darker than paper the pen becomes.
export function darker(img, level, depth = 120) {
  if (level === 255 || 255 - level > 114) return null
  const gain = Math.min(3.5, depth / Math.max(1, 255 - level))
  const data = new Uint8ClampedArray(img.data)
  for (let i = 0; i < data.length; i++) if (i % 4 < 3) data[i] = 255 - (255 - data[i]) * gain
  return { ...img, data }
}
// What was wiped in the dark copy is wiped in the real picture. The rest keeps its own color.
export function sameWipe(real, before, after) {
  for (let i = 0; i < real.length; i++) if (i % 4 < 3 && before[i] < 255 && after[i] !== before[i]) real[i] = 255 - (255 - real[i]) * Math.min(1, (255 - after[i]) / (255 - before[i]))
}
