// The eraser: covers marks with the color of the paper around them. No AI, everything stays on the phone.
// A stroke is { r, p: [x, y, x, y, ...] }. x and y are 0..1 of the page before it is turned, r is 0..1 of its width.
import { newCanvas } from './cv'

const size = (s, w, h) => {
  const p = []
  for (let i = 0; i < s.p.length; i += 2) p.push([s.p[i] * w, s.p[i + 1] * h])
  return { r: Math.max(1, s.r * w), p }
}
const bandOf = (r) => Math.max(8, r * 0.35)

// Strokes that touch are filled together. Otherwise the first one would copy the dirt that is still next to it.
export function groups(strokes, w, h) {
  const list = strokes.map((s) => size(s, w, h))
  const boxes = list.map(({ r, p }) => {
    const x = p.map((q) => q[0]), y = p.map((q) => q[1]), m = r + bandOf(r)
    return [Math.min(...x) - m, Math.min(...y) - m, Math.max(...x) + m, Math.max(...y) + m]
  })
  const owner = list.map((_, i) => i)
  const top = (i) => { while (owner[i] !== i) i = owner[i]; return i }
  const meet = (a, b) => a.p.some((q, i) => b.p.some((t, j) => between(q, a.p[i + 1] || q, t, b.p[j + 1] || t) <= a.r + b.r + bandOf(Math.max(a.r, b.r))))
  for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
    const a = boxes[i], b = boxes[j]
    if (top(i) === top(j) || a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3]) continue
    if (meet(list[i], list[j])) owner[top(i)] = top(j)
  }
  const out = new Map()
  list.forEach((s, i) => { const k = top(i); out.set(k, [...(out.get(k) || []), s]) })
  return [...out.values()]
}
// Shortest way between two short lines, close enough for this: their ends and whether they cross
function between(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0
  const to = (p, q, r) => {
    const l = (r[0] - q[0]) ** 2 + (r[1] - q[1]) ** 2
    const t = l ? Math.min(1, Math.max(0, ((p[0] - q[0]) * (r[0] - q[0]) + (p[1] - q[1]) * (r[1] - q[1])) / l)) : 0
    return Math.hypot(p[0] - q[0] - t * (r[0] - q[0]), p[1] - q[1] - t * (r[1] - q[1]))
  }
  return Math.min(to(a, c, d), to(b, c, d), to(c, a, b), to(d, a, b))
}

// img = { data, width, height }, changed in place. strokes = one group, in pixels: { r, p: [[x, y], ...] }.
export function fill({ data: d, width: w, height: h }, strokes) {
  const mask = new Float32Array(w * h)
  const around = new Uint8Array(w * h)
  for (const { r, p } of strokes) {
    const far = r + bandOf(r)
    const dot = (cx, cy) => {
      for (let y = Math.max(0, Math.ceil(cy - far)); y <= Math.min(h - 1, cy + far); y++) for (let x = Math.max(0, Math.ceil(cx - far)); x <= Math.min(w - 1, cx + far); x++) {
        const o = Math.hypot(x - cx, y - cy)
        if (o > far) continue
        const i = y * w + x
        around[i] = 1
        const v = Math.min(1, (r + 0.75 - o) / 1.5) // a soft edge of 1.5 pixels
        if (v > mask[i]) mask[i] = v
      }
    }
    p.forEach(([x, y], i) => {
      const [x0, y0] = p[i - 1] || [x, y]
      const n = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / Math.max(1, r / 3)))
      for (let k = i ? 1 : n; k <= n; k++) dot(x0 + ((x - x0) * k) / n, y0 + ((y - y0) * k) / n)
    })
  }
  const light = (i) => d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11
  let ring = []
  const todo = []
  for (let i = 0; i < w * h; i++) {
    if (mask[i] > 0) todo.push(i)
    else if (around[i]) ring.push(i)
  }
  if (!todo.length) return
  // Only the paper around it counts, not the words that are close by.
  const lights = ring.map(light).sort((a, b) => a - b)
  const paper = lights[Math.floor(lights.length * 0.8)]
  ring = ring.filter((i) => light(i) >= paper * 0.88)
  const every = Math.max(1, ring.length / 240)
  const from = []
  for (let k = 0; k < ring.length; k += every) {
    const i = ring[Math.floor(k)]
    from.push([i % w, Math.floor(i / w), d[i * 4], d[i * 4 + 1], d[i * 4 + 2]])
  }
  if (!from.length) from.push([0, 0, 255, 255, 255]) // the whole page was rubbed out

  // The color at a few places, smoothly in between, so an uneven photo gets no flat patch.
  const step = Math.max(1, Math.round(Math.sqrt(todo.length / 6000)))
  const cols = Math.ceil(w / step) + 1
  const known = new Map()
  const color = (gx, gy) => {
    const key = gy * cols + gx
    let c = known.get(key)
    if (!c) {
      let sum = 0
      c = [0, 0, 0]
      for (const [x, y, r, g, b] of from) {
        const k = 1 / ((x - gx * step) ** 2 + (y - gy * step) ** 2 + 16)
        sum += k; c[0] += r * k; c[1] += g * k; c[2] += b * k
      }
      c = c.map((v) => v / sum)
      known.set(key, c)
    }
    return c
  }
  for (const i of todo) {
    const x = (i % w) / step, y = Math.floor(i / w) / step
    const gx = Math.floor(x), gy = Math.floor(y), fx = x - gx, fy = y - gy
    const a = color(gx, gy), b = fx ? color(gx + 1, gy) : a, c = fy ? color(gx, gy + 1) : a, e = fx && fy ? color(gx + 1, gy + 1) : fx ? b : c
    for (let k = 0; k < 3; k++) {
      const v = (a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (c[k] * (1 - fx) + e[k] * fx) * fy
      d[i * 4 + k] = d[i * 4 + k] * (1 - mask[i]) + v * mask[i]
    }
  }
}

// A copy of the canvas without the marks. The canvas itself is not changed.
export function erased(canvas, strokes) {
  if (!canvas || !strokes?.length) return canvas
  const { width: w, height: h } = canvas
  const out = newCanvas(w, h)
  const g = out.getContext('2d', { willReadFrequently: true })
  g.drawImage(canvas, 0, 0)
  for (const group of groups(strokes, w, h)) {
    const m = Math.max(...group.map((s) => s.r + bandOf(s.r))) + 2
    const all = group.flatMap((s) => s.p)
    const lo = [0, 1].map((k) => Math.max(0, Math.floor(all.reduce((n, q) => Math.min(n, q[k]), Infinity) - m)))
    const hi = [0, 1].map((k) => Math.min(k ? h : w, Math.ceil(all.reduce((n, q) => Math.max(n, q[k]), -Infinity) + m)))
    if (hi[0] <= lo[0] || hi[1] <= lo[1]) continue
    const img = g.getImageData(lo[0], lo[1], hi[0] - lo[0], hi[1] - lo[1])
    fill(img, group.map((s) => ({ r: s.r, p: s.p.map(([x, y]) => [x - lo[0], y - lo[1]]) })))
    g.putImageData(img, lo[0], lo[1])
  }
  return out
}

// A place on the turned page, back to the page before it was turned. turn = 0, 90, 180, 270 ...
export function unturn(x, y, turn) {
  const t = ((turn % 360) + 360) % 360
  return t === 90 ? [y, 1 - x] : t === 180 ? [1 - x, 1 - y] : t === 270 ? [1 - y, x] : [x, y]
}

// From 0..1 of the flat page to 0..1 of the photo it was cut from, and back.
function views([a, b, c, d]) {
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y
  const x1 = b.x - c.x, y1 = b.y - c.y, x2 = d.x - c.x, y2 = d.y - c.y
  const den = x1 * y2 - x2 * y1
  const g = (sx * y2 - x2 * sy) / den, k = (x1 * sy - sx * y1) / den
  const m = [b.x - a.x + g * b.x, d.x - a.x + k * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + k * d.y, a.y, g, k, 1]
  const n = [
    m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
  ]
  const by = (q) => (x, y) => { const z = q[6] * x + q[7] * y + q[8]; return [(q[0] * x + q[1] * y + q[2]) / z, (q[3] * x + q[4] * y + q[5]) / z] }
  return { out: by(m), back: by(n) }
}

// Keeps the erased places on the same marks after the corners were changed.
export function moveStrokes(strokes, was, now) {
  if (!strokes?.length || JSON.stringify(was) === JSON.stringify(now)) return strokes
  const old = views(was), next = views(now)
  const to = (x, y) => next.back(...old.out(x, y))
  return strokes.map((s) => {
    const p = []
    for (let i = 0; i < s.p.length; i += 2) p.push(...to(s.p[i], s.p[i + 1]))
    const [x0] = to(s.p[0] - s.r, s.p[1]), [x1] = to(s.p[0] + s.r, s.p[1])
    return { r: Math.abs(x1 - x0) / 2, p }
  })
}
