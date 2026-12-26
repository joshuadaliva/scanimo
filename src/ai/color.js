// Reads the real colors from the scan: of words, of colored cells, and how many lines a text was printed on.
// Works on plain pixels: img = { data, width, height }.

const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0 }
// The middle of the brightest part (0..1) of a list of numbers. Typed numbers sort many times faster than a plain list.
const middleOfTop = (list, part) => { const s = list.slice().sort(), n = Math.ceil(s.length * part); return n ? s[s.length - n + (n >> 1)] : 0 }
// The middle value of one color channel. pixels: where each pixel starts in d.
const channel = (d, pixels, c) => {
  const count = new Uint32Array(256)
  for (let k = 0; k < pixels.length; k++) count[d[pixels[k] + c]]++
  for (let v = 0, n = 0, half = pixels.length >> 1; v < 256; v++) if ((n += count[v]) > half) return v
  return 0
}
// Up to about “most” pixels of an area, spread evenly, and the brightest part of them.
function brightest({ data: d, width: w, height: h }, most, part) {
  const step = Math.max(1, Math.floor((w * h) / most)), n = Math.ceil((w * h) / step)
  const all = new Uint32Array(n), light = new Float64Array(n)
  for (let k = 0; k < n; k++) { const i = (all[k] = k * step * 4); light[k] = lum(d[i], d[i + 1], d[i + 2]) }
  const take = Math.ceil(n * part), edge = n ? light.slice().sort()[n - take] : 0
  let above = 0
  for (let k = 0; k < n; k++) if (light[k] > edge) above++
  const top = new Uint32Array(take)
  for (let k = 0, at = 0, same = take - above; k < n; k++) if (light[k] > edge || (light[k] === edge && same-- > 0)) top[at++] = all[k]
  return { all, top }
}
const limit = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const toHex = (rgb) => `#${rgb.map((v) => Math.round(limit(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`
const size = (v) => Math.hypot(...v)

// The ink of one text, in parts from left to right. Each part gives v = how its color differs from gray (three numbers
// that add up to 0; less red taken away = more red), ink = how much of it there is, light = 0 for black, near 1 for very pale.
// skip = areas that belong to a pen. Gives null when there is too little to see.
export function readInk({ data: d, width: w, height: h }, skip = []) {
  if (w < 6 || h < 6) return null
  const wide = Math.max(24, Math.round(h * 2.5)), count = Math.max(1, Math.round(w / wide)), grow = Math.max(1, Math.round(h * 0.06))
  const parts = []
  for (let k = 0; k < count; k++) {
    const x0 = Math.round((k * w) / count), x1 = Math.round(((k + 1) * w) / count), n = (x1 - x0) * h
    const light = new Float32Array(n), off = new Uint8Array(n)
    for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4, at = y * (x1 - x0) + x - x0
      light[at] = lum(d[i], d[i + 1], d[i + 2])
      if (skip.length && skip.some((a) => x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1)) off[at] = 1
    }
    let left = new Uint32Array(n), some = 0
    for (let i = 0; i < n; i++) if (!off[i]) left[some++] = i
    left = left.subarray(0, some)
    if (some < n * 0.3) continue
    // The paper right here: a shadow or a colored cell is not part of the ink.
    const edge = middleOfTop(Float32Array.from(left, (i) => light[i]), 0.45)
    const around = left.filter((i) => Math.abs(light[i] - edge) < 10).map((i) => (Math.floor(i / (x1 - x0)) * w + x0 + (i % (x1 - x0))) * 4)
    const paper = [0, 1, 2].map((c) => channel(d, around, c))
    const base = lum(...paper)
    if (base < 110) return null // light words on a dark area
    const inky = new Uint8Array(n)
    for (const i of left) if (light[i] < base * 0.8) inky[i] = 1
    const W = x1 - x0
    // Table lines and underlines at the edge of the box
    const lines = []
    for (let y = 0; y < h; y++) { let on = 0; for (let x = 0; x < W; x++) on += inky[y * W + x]; if (on > W * 0.85) lines.push(y) }
    for (const y of lines) { inky.fill(0, y * W, y * W + W); off.fill(1, Math.max(0, y - 1) * W, Math.min(h, y + 2) * W) }
    const seen = new Uint8Array(n)
    // JPG spreads the color of thin strokes over their surroundings, so those count too.
    for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) if (inky[y * W + x]) for (let b = Math.max(0, y - grow); b <= Math.min(h - 1, y + grow); b++) for (let a = Math.max(0, x - grow); a <= Math.min(W - 1, x + grow); a++) seen[b * W + a] = 1
    const sum = [0, 0, 0], dark = []
    for (const i of left) {
      if (!seen[i] || off[i]) continue
      const p = (Math.floor(i / W) * w + x0 + (i % W)) * 4
      for (let c = 0; c < 3; c++) sum[c] += 1 - d[p + c] / paper[c]
      if (inky[i]) dark.push(light[i] / base)
    }
    // A yellow cell has almost no blue left that ink could take away, so blue says nothing there: guess it from the other two.
    const weak = [0, 1, 2].filter((c) => paper[c] < 0.45 * Math.max(...paper))
    if (weak.length === 1) { const [p, q] = [0, 1, 2].filter((c) => c !== weak[0]).map((c) => sum[c]); sum[weak[0]] = weak[0] === 2 && p > q * 1.08 ? q * 0.8 : Math.max(p, q) }
    const all = (sum[0] + sum[1] + sum[2]) / 3
    if (dark.length < 12 || all < 6) continue
    dark.sort((a, b) => a - b)
    parts.push({ v: sum.map((s) => s / all - 1), ink: all, light: dark[Math.floor(dark.length * 0.2)] })
  }
  return parts.length ? parts : null
}

// A clear color with this hue. A photo washes colors out: a faded red becomes a clear red again.
function clearColor(v, light) {
  const c = v.map((a) => -a), lo = Math.min(...c), hi = Math.max(...c)
  const l = limit(0.2 + 0.42 * light, 0.25, 0.48), s = 0.8, C = (1 - Math.abs(2 * l - 1)) * s
  return c.map((a) => 255 * (l - C / 2 + (C * (a - lo)) / (hi - lo)))
}
const alike = (a, b) => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (size(a) * size(b) || 1)

// texts: [{ parts (from readInk), said: the AI's color }] for all words of a page. Gives a hex color for each,
// '' for black or gray, and null when the scan cannot tell.
export function wordColors(texts) {
  const own = texts.map(({ parts }) => {
    if (!parts) return null
    const ink = parts.reduce((n, p) => n + p.ink, 0)
    return { ink, light: median(parts.map((p) => p.light)), v: [0, 1, 2].map((c) => parts.reduce((n, p) => n + p.v[c] * p.ink, 0) / ink) }
  })
  const known = own.filter(Boolean)
  if (!known.length) return texts.map(() => null)
  // Black ink in a photo has a slight color too. It is the same for all words, so it does not count.
  // A tinted photo can make it quite blue. Words that were really printed in a color have more of it, or are lighter.
  const few = known.length < 3, low = few && known.reduce((a, b) => (size(b.v) < size(a.v) ? b : a))
  let cast = few ? low.v : [0, 1, 2].map((c) => median(known.map((o) => o.v[c])))
  const dark = (few ? low.light : median(known.map((o) => o.light))) < 0.45
  if (size(cast) > (dark ? 0.2 : 0.07)) cast = [0, 0, 0]
  const less = (v) => v.map((a, c) => a - cast[c])
  const noise = median(known.map((o) => size(less(o.v))))
  const least = limit(4 * noise, 0.048, 0.09)
  const black = median(known.map((o) => o.light))
  const found = own.map((o, i) => {
    if (!o) return null
    // Less color than the rest of the page: on a page in dark blue, that is a black heading and not a brown one.
    if (size(cast) && size(o.v) < size(cast) && alike(less(o.v), cast) < -0.8) return ''
    const parts = texts[i].parts.map((p) => ({ ...p, v: less(p.v) }))
    // Most of the words must have this color, not one part of them.
    const main = parts.filter((p) => size(p.v) > least * 0.7)
    if (main.reduce((n, p) => n + p.ink, 0) < 0.6 * o.ink) return ''
    const v = [0, 1, 2].map((c) => main.reduce((n, p) => n + p.v[c] * p.ink, 0))
    const same = main.filter((p) => alike(p.v, v) > 0.6).reduce((n, p) => n + p.ink, 0)
    const much = size(less(o.v))
    if (much < least || same < 0.6 * o.ink) return ''
    // Only a hint of color: then it must also be lighter than the black words.
    if (much < 0.09 && known.length > 2 && o.light < black + 0.1) return ''
    return { v: v.map((a) => a / o.ink), light: o.light, ink: o.ink }
  })
  // Words that were printed in one color get one color.
  const groups = []
  for (const f of found.filter((x) => x).sort((a, b) => b.ink - a.ink)) {
    const g = groups.find((g) => alike(g.v, f.v) > 0.9 && Math.abs(g.light - f.light) < 0.2)
    if (!g) { groups.push({ v: f.v, light: f.light, list: [f] }); continue }
    g.list.push(f)
    const all = g.list.reduce((n, x) => n + x.ink, 0)
    g.v = [0, 1, 2].map((c) => g.list.reduce((n, x) => n + x.v[c] * x.ink, 0) / all)
    g.light = g.list.reduce((n, x) => n + x.light * x.ink, 0) / all
  }
  const hexOf = new Map(groups.flatMap((g) => { const c = toHex(clearColor(g.v, g.light)); return g.list.map((f) => [f, c]) }))
  return found.map((f) => (f ? hexOf.get(f) : f))
}

// The color of an area behind its words. paper = [r, g, b] of the white paper. Gives { color, clear }:
// clear = without doubt a colored area. Gives null when it is as white as the paper.
export function areaColor(img, paper = [255, 255, 255]) {
  const d = img.data, { all, top } = brightest(img, 6000, 0.55)
  if (all.length < 12) return null
  const raw = [0, 1, 2].map((c) => channel(d, top, c))
  const rgb = raw.map((v, c) => Math.min(1, v / Math.max(60, paper[c])))
  const hi = Math.max(...rgb), lo = Math.min(...rgb), s = hi ? (hi - lo) / hi : 0
  if (s < 0.09 && hi > 0.95) return null
  const same = all.filter((i) => Math.abs(d[i] - raw[0]) < 38 && Math.abs(d[i + 1] - raw[1]) < 38 && Math.abs(d[i + 2] - raw[2]) < 38).length / all.length
  if (s < 0.09) return { color: toHex(Array(3).fill(((hi + lo) / 2) * 255)), clear: false }
  // A photo makes colors a bit darker and duller than they are.
  const v = Math.min(1, hi * 1.06), t = Math.min(1, s * 1.15)
  return { color: toHex(rgb.map((c) => 255 * v * (1 - (t * (hi - c)) / (hi - lo)))), clear: s > 0.13 && same > 0.5 }
}
// The white of the paper: what most of the page looks like, without its darkest parts
export function paperColor(img) {
  const { top } = brightest(img, 20000, 0.6)
  return [0, 1, 2].map((c) => channel(img.data, top, c))
}

// Makes the colors of a logo a bit stronger. Black, gray and white stay as they are.
export function vivid({ data: d }, k = 1.3) {
  for (let i = 0; i < d.length; i += 4) {
    const spread = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])
    const f = 1 + (k - 1) * limit((spread - 14) / 30, 0, 1)
    if (f === 1) continue
    const l = lum(d[i], d[i + 1], d[i + 2])
    for (let c = 0; c < 3; c++) d[i + c] = limit(l + (d[i + c] - l) * f, 0, 255)
  }
}

// The printed lines inside the box of a text, from top to bottom: [{ y0, y1, x0, x1 }]
export function linesIn({ data: d, width: w, height: h }) {
  const light = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) light[i] = lum(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])
  const paper = middleOfTop(light, 0.5)
  const on = (x, y) => light[y * w + x] < paper * 0.72
  const rows = Array.from({ length: h }, (_, y) => { let n = 0; for (let x = 0; x < w; x++) n += on(x, y); return n > w * 0.9 ? 0 : n })
  const least = Math.max(1, median(rows.filter(Boolean)) * 0.12)
  let bands = []
  for (let y = 0; y < h; y++) if (rows[y] > least) { const b = bands.at(-1); if (b && y - b.y1 <= Math.max(1, h * 0.03)) b.y1 = y; else bands.push({ y0: y, y1: y }) }
  const tall = Math.max(0, ...bands.map((b) => b.y1 - b.y0 + 1))
  bands = bands.filter((b) => b.y1 - b.y0 + 1 > tall * 0.45)
  for (const b of bands) {
    let x0 = w, x1 = 0
    for (let y = b.y0; y <= b.y1; y++) for (let x = 0; x < w; x++) if (on(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x) }
    Object.assign(b, { x0, x1 })
  }
  return bands
}
// Splits words over n lines so that their widths fit the printed lines best. widthOf(text) in any unit. Gives a list of lines.
export function splitLike(words, lines, widthOf) {
  const n = lines.length
  const total = lines.reduce((s, l) => s + l.x1 - l.x0, 0)
  let best = null
  const go = (from, out) => {
    if (out.length === n - 1) {
      const all = [...out, words.slice(from).join(' ')], wide = all.map(widthOf), sum = wide.reduce((a, b) => a + b, 0)
      const off = all.reduce((s, _, i) => s + Math.abs(wide[i] / sum - (lines[i].x1 - lines[i].x0) / total), 0)
      if (!best || off < best.off) best = { off, all }
      return
    }
    for (let to = from + 1; to <= words.length - (n - out.length - 1); to++) go(to, [...out, words.slice(from, to).join(' ')])
  }
  if (n < 1 || words.length < n) return null
  go(0, [])
  return best.all
}
