// Finds a whole signature when the AI's box around it is too small, and tells a dark pen from black print.
// Works on plain pixels, like ink.js.
import { pieces } from './ink'

const DARK = 170 // darker than this is ink

const at = (list, part) => list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))]
const fill = (map, w, h, a, v, pad = 0) => {
  for (let y = Math.max(0, Math.floor(a.y0 - pad)); y < Math.min(h, a.y1 + pad); y++) map.fill(v, y * w + Math.max(0, Math.floor(a.x0 - pad)), y * w + Math.max(0, Math.min(w, Math.ceil(a.x1 + pad))))
}
function grow(map, w, h, r) {
  // One direction at a time is much faster than looking at a whole square.
  const row = new Uint8Array(w * h), out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (map[y * w + x]) row.fill(1, y * w + Math.max(0, x - r), y * w + Math.min(w, x + r + 1))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (row[y * w + x]) for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) out[k * w + x] = 1
  return out
}

// How much each pixel has the color of the pen, 0 = like print. null when pen and print look the same.
function tint(d, w, h, ink, inBox, words, other, areas) {
  const n = w * h
  const color = (i) => [d[i * 4 + 2] - d[i * 4], d[i * 4 + 1] - (d[i * 4] + d[i * 4 + 2]) / 2]
  const pen = [], print = []
  for (let i = 0; i < n; i++) {
    if (!ink[i]) continue
    if (inBox[i] && !words[i]) pen.push(i)
    else if (!inBox[i] && words[i] === 1 && !other[i]) print.push(i)
  }
  if (pen.length < 60) return null
  const known = print.length >= 150
  const mid = (list, k) => at(list.map((i) => color(i)[k]), 0.5)
  const [pu, pv] = [mid(pen, 0), mid(pen, 1)]
  const [qu, qv] = known ? [mid(print, 0), mid(print, 1)] : [0, 0]
  const D = Math.hypot(pu - qu, pv - qv)
  if (D < 12) return null
  const own = new Float32Array(n)
  for (let i = 0; i < n; i++) if (ink[i]) { const [u, v] = color(i); own[i] = ((u - qu) * (pu - qu) + (v - qv) * (pv - qv)) / D }
  // Photos have color noise: look at the pixels around too.
  const s = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    if (!ink[i]) continue
    const x = i % w
    let sum = 0, c = 0
    for (let y = Math.max(0, i - x - w); y <= Math.min(n - w, i - x + w); y += w) for (let k = Math.max(0, x - 1); k <= Math.min(w - 1, x + 1); k++) if (ink[y + k]) { sum += own[y + k]; c++ }
    s[i] = sum / c
  }
  // Every printed text apart: the pen may also run over one of them.
  const spread = known ? areas.filter((a) => a.h).map((a) => print.filter((i) => { const x = i % w, y = (i - x) / w; return x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1 })).filter((l) => l.length > 80).map((l) => at(l.map((i) => s[i]), 0.95)) : []
  const most = spread.length ? Math.max(3, spread.sort((a, b) => a - b)[(spread.length - 1) >> 1]) : 8
  if (most > 0.45 * D || at(pen.map((i) => s[i]), 0.2) < most) return null
  return { s, low: Math.max(most + 1.5, 0.3 * D), high: Math.max(most + 1.5, 0.4 * D) }
}

// img: a part of the page that is bigger than the box. areas: printed words and lines, as in cleanInk.
// others: boxes of the other pictures, which show their own ink.
// Erases other ink around the box and gives { x0, y0, x1, y1, sure }: the part to cut out, and which pixels have the pen's color
// (null when color does not help).
export function tracePen({ data: d, width: w, height: h, pageW = w }, box, areas, others = []) {
  const n = w * h
  const unit = Math.max(1, Math.round(pageW / 850)) // about 1 pixel of a small scan
  const ink = new Uint8Array(n)
  for (let i = 0; i < n; i++) ink[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < DARK ? 1 : 0
  const inBox = new Uint8Array(n), other = new Uint8Array(n), words = new Uint8Array(n) // words: 1 = letters, 2 = a drawn line, 3 = a table line
  fill(inBox, w, h, box, 1)
  for (const o of others) fill(other, w, h, o, 1)
  for (const a of areas) if (a.frame) fill(words, w, h, a, 3)
  for (const a of areas) if (!a.h && !a.frame) fill(words, w, h, a, 2)
  for (const a of areas) if (a.h) fill(words, w, h, a, 1, a.h * 0.06)
  const free = (i) => ink[i] && (inBox[i] || !other[i])
  const atEdge = (i) => { const x = i % w; return x === 0 || x === w - 1 || i < w || i >= n - w }

  const pen = new Uint8Array(n)
  const color = areas.some((a) => a.h) ? tint(d, w, h, ink, inBox, words, other, areas) : null
  let sure = null
  let reach = 0 // room for a stroke that goes on inside the words
  if (color) {
    const { s, low, high } = color
    const like = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (free(i) && s[i] > (words[i] ? high : low)) like[i] = 1
    // Small gaps, where the pen crosses a letter, do not end a stroke.
    const near = grow(like, w, h, 2 * unit)
    for (const list of pieces(w, h, (i) => near[i])) {
      const mine = list.filter((i) => like[i])
      if (!mine.some((i) => inBox[i])) continue
      const out = mine.some((i) => !inBox[i] && atEdge(i)) // no end in sight: not a stroke of this pen
      for (const i of mine) if (inBox[i] || !out) pen[i] = 1
    }
    // Crumbs of color on the rim of printed letters
    for (const list of pieces(w, h, (i) => pen[i])) if (list.length < 14 * unit * unit && list.filter((i) => words[i]).length > list.length * 0.6) for (const i of list) pen[i] = 0
    sure = pen.slice()
    // The darkest parts of a stroke have little color, so outside the words the whole stroke counts.
    for (const list of pieces(w, h, (i) => free(i) && !words[i])) {
      const whole = list.filter((i) => pen[i]).length > list.length * 0.25 && !list.some((i) => !inBox[i] && atEdge(i))
      for (const i of list) if (inBox[i] || whole) pen[i] = 1
    }
  } else {
    // Same color as print: take everything that hangs together with the pen. cleanInk finds out which of it is print.
    const heights = areas.map((a) => a.h).filter(Boolean)
    const line = heights.length ? at(heights, 0.5) : 24
    const away = (i) => { const x = i % w, y = (i - x) / w; return areas.every((a) => Math.hypot(Math.max(a.x0 - x, 0, x - a.x1), Math.max(a.y0 - y, 0, y - a.y1)) > line * 0.5) }
    for (let i = 0; i < n; i++) if (ink[i] && inBox[i]) pen[i] = 1
    for (const all of pieces(w, h, free)) {
      if (!all.some((i) => inBox[i] && !words[i] && away(i)) || all.every((i) => inBox[i])) continue
      const part = new Uint8Array(n)
      for (const i of all) if (!words[i]) part[i] = 1
      for (const list of pieces(w, h, (i) => part[i])) if (!list.some(atEdge)) for (const i of list) pen[i] = 1
    }
    reach = line * 1.2
  }

  // The part to cut out
  const r = { x0: Math.max(0, box.x0), y0: Math.max(0, box.y0), x1: Math.min(w, box.x1), y1: Math.min(h, box.y1) }
  const pad = 3 * unit
  for (let i = 0; i < n; i++) {
    if (!pen[i]) continue
    const x = i % w, y = (i - x) / w
    const more = reach && !words[i] && [x > 0 && i - 1, x < w - 1 && i + 1, i - w, i + w].some((k) => words[k] === 1 && ink[k]) ? reach : pad
    if (inBox[i] && more === pad) continue
    r.x0 = Math.min(r.x0, x - more); r.x1 = Math.max(r.x1, x + more); r.y0 = Math.min(r.y0, y - more); r.y1 = Math.max(r.y1, y + more)
  }
  const cut = { x0: Math.max(0, Math.floor(r.x0)), y0: Math.max(0, Math.floor(r.y0)), x1: Math.min(w, Math.ceil(r.x1)), y1: Math.min(h, Math.ceil(r.y1)), sure }

  // Other ink around the box goes white. Print is left for cleanInk.
  const rim = grow(pen, w, h, unit + 1)
  for (let i = 0; i < n; i++) if (!inBox[i] && (!words[i] || words[i] === 3) && !pen[i] && (ink[i] || !rim[i])) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255
  return cut
}
