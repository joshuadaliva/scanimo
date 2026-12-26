// Looks for lines of letters, so a photo without any words does not use up a Gemini scan. It does not read them.
import { put, readPhoto, rotate, shrink } from '../cv'

// How many letters stand together in lines. Only their size and place count. 0 when most marks stand anywhere,
// as in a pattern of leaves: a few of them always happen to stand in a line.
export function lettersIn({ data, width: W, height: H }, light = false) {
  const v = new Float32Array(W * H), sum = new Float64Array((W + 1) * (H + 1)) // sum adds up any block quickly
  const around = (x, y, r) => {
    const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), y0 = Math.max(0, y - r) * (W + 1), y1 = Math.min(H, y + r + 1) * (W + 1)
    return (sum[y1 + x1] - sum[y0 + x1] - sum[y1 + x0] + sum[y0 + x0]) / (((x1 - x0) * (y1 - y0)) / (W + 1))
  }
  for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) {
    const i = y * W + x
    v[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]
    if (light) v[i] = 255 - v[i] // white letters on a dark page
    row += v[i]
    sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row
  }
  // Ink = darker than what is around it, so a shadow is not ink. Taken over 3 x 3 dots, so camera noise is not ink either.
  const ink = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (around(x, y, 1) < around(x, y, 14) * 0.88 - 4) ink[y * W + x] = 1
  // Every piece of ink that is about as big as a letter or a joined word.
  const marks = [], todo = new Int32Array(W * H)
  for (let i = 0; i < W * H; i++) {
    if (!ink[i]) continue
    let n = 1, x0 = W, x1 = 0, y0 = H, y1 = 0
    todo[0] = i; ink[i] = 0
    for (let k = 0; k < n; k++) {
      const x = todo[k] % W, y = (todo[k] - x) / W
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      for (let b = Math.max(0, y - 1); b <= Math.min(H - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(W - 1, x + 1); a++) {
        const j = b * W + a
        if (ink[j]) { ink[j] = 0; todo[n++] = j }
      }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1
    if (h >= 5 && h <= 60 && w >= 2 && w <= h * 12 && n > 8 && n < w * h * 0.85) marks.push({ x0, x1, y0, y1, h, mid: (y0 + y1) / 2 })
  }
  // Marks next to each other, about the same height and standing on one straight line, are a line of text.
  marks.sort((a, b) => a.x0 - b.x0)
  const used = new Set()
  let letters = 0, longest = 0
  for (const first of marks) {
    if (used.has(first)) continue
    let end = first
    const row = [first]
    used.add(first)
    for (const m of marks) {
      if (used.has(m) || m.x0 < end.x0) continue
      if (m.x0 - end.x1 > first.h * 2.5) { if (m.x0 - end.x1 > 150) break; continue }
      if (Math.abs(m.mid - end.mid) < end.h * 0.6 && m.h < end.h * 2.2 && end.h < m.h * 2.2) { used.add(m); end = m; row.push(m) }
    }
    if (row.length >= 5 && end.x1 - first.x0 > first.h * 4 && onLine(row)) { letters += row.length; longest = Math.max(longest, row.length) }
  }
  return longest >= 12 || letters >= marks.length * 0.15 ? letters : 0
}
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]
function onLine(row) {
  // The slope between far apart letters, so one "g" or "p" does not matter.
  const half = row.length >> 1, slope = middle(row.slice(0, half).map((m, i) => (row[i + half].y1 - m.y1) / (row[i + half].x0 - m.x0 || 1)))
  const foot = row.map((m) => m.y1 - slope * m.x0), base = middle(foot), h = middle(row.map((m) => m.h))
  const off = middle(foot.map((f) => Math.abs(f - base))) / h
  return off < 0.1
}

// Rather one photo too many than a page with words stopped: only a page with no line of letters at all is "without words".
// page = a picture file, or its pixels: { data, w, h }
export async function hasWords(result) {
  const page = result instanceof Blob ? await readPhoto(result, 1200) : put(result)
  const letters = (max, turn = 0, light = false) => {
    const c = rotate(shrink(page, page.width, page.height, max), turn)
    return lettersIn(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height), light)
  }
  const isDark = () => {
    const c = shrink(page, page.width, page.height, 32), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    return d.reduce((n, v, i) => (i % 4 === 3 ? n : n + v), 0) / (c.width * c.height * 3) < 128
  }
  // Normal text, very big text, a page on its side, white text on a dark page. The last two see letters in pictures more easily.
  return letters(1200) > 0 || letters(380) > 0 || letters(1200, 90) >= 20 || (isDark() && letters(1200, 0, true) >= 40)
}
