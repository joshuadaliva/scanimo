// Puts new words where old ones were: breaks lines, finds how much room there is, makes long words fit.
import { fold, layout, measure, parse, plain } from './layout'

export const rows = (t) => t.text.split('\n').length
export const topOf = (t) => t.base - t.size * 0.75
export const bottomOf = (t) => t.base + (rows(t) - 1) * t.lh + t.size * 0.22
const wide = (runs, font) => runs.reduce((n, r) => n + measure(r.t, font, r.bold, r.italic), 0)
export const textWidth = (t) => Math.max(0, ...parse(t).map((l) => wide(l, t.font))) * t.size

// Typed words that look like the app's own style codes stay plain words.
export const literal = (s) => String(s ?? '').replace(/<(\/?[biu])>/g, '< $1>')

const same = (a, b) => a && a.bold === b.bold && a.italic === b.italic && a.underline === b.underline
const push = (line, r) => { const last = line.at(-1); if (same(last, r)) last.t += r.t; else line.push({ ...r }) }

// Breaks one long line of styled pieces so that every line fits in w (at size 1).
function breakLine(runs, font, w) {
  const words = [] // each word is a list of pieces, because a style can change inside it
  let open = false
  for (const r of runs) for (const bit of r.t.split(/( +)/)) {
    if (!bit) continue
    if (bit[0] === ' ') { open = false; words.push([{ ...r, t: bit }]); continue }
    if (open) words.at(-1).push({ ...r, t: bit }); else words.push([{ ...r, t: bit }])
    open = true
  }
  const lines = [[]]
  let used = 0
  let space = null
  for (const word of words) {
    if (word[0].t[0] === ' ') { space = word[0]; continue }
    const len = wide(word, font)
    const gap = space && used ? wide([space], font) : 0
    if (used && used + gap + len > w) { lines.push([]); used = 0 } else if (gap) { push(lines.at(-1), space); used += gap }
    space = null
    if (len <= w) { word.forEach((r) => push(lines.at(-1), r)); used += len; continue }
    // Longer than a whole line, such as a web address: cut it.
    for (const r of word) for (const c of r.t) {
      const one = measure(c, font, r.bold, r.italic)
      if (used && used + one > w) { lines.push([]); used = 0 }
      push(lines.at(-1), { ...r, t: c })
      used += one
    }
  }
  return lines
}
// The item with its text broken to fit in w points. Its own line breaks stay.
export function wrapped(t, w) {
  const lines = parse(t).flatMap((l) => (l.length ? breakLine(l, t.font, Math.max(1, w / t.size)) : [[]]))
  return { ...t, ...fold(lines) }
}

// Left and right limits of the words on a page: its own margins, inside any big frame.
export function margins(items, W, H) {
  const texts = items.filter((t) => t.type === 'text' && t.text)
  const edge = (t) => { const w = textWidth(t); return t.align === 'center' ? [t.x + (t.w - w) / 2, t.x + (t.w + w) / 2] : t.align === 'right' ? [t.x + t.w - w, t.x + t.w] : [t.x, t.x + w] }
  const at = texts.map(edge)
  let side = Math.min(72, ...at.map((e) => e[0]), ...at.map((e) => W - e[1]))
  for (const b of items) if (b.type === 'box' && b.w > W * 0.6 && b.h > H * 0.5) side = Math.max(side, Math.min(b.x, W - b.x - b.w) + 10)
  side = Math.max(20, side)
  return { l: side, r: W - side }
}

// How far a text may go: { x, w }. A paragraph keeps its own width.
export function roomOf(t, items, W, H) {
  if (t.cell) return { x: t.cell.x, w: t.cell.w }
  let { l, r } = margins(items, W, H)
  const x0 = t.align === 'center' ? t.x + t.w / 2 : t.align === 'right' ? t.x + t.w : t.x
  const mid = (topOf(t) + bottomOf(t)) / 2
  for (const b of items) {
    if (b.type !== 'box' || b.w < 30 || !(b.x < x0 + 2 && b.x + b.w > x0 - 2 && b.y < mid && b.y + b.h > mid)) continue
    l = Math.max(l, b.x + 4)
    r = Math.min(r, b.x + b.w - 4)
  }
  for (const o of items) {
    if (o.type !== 'text' || o === t || o.id === t.id || !o.text) continue
    if (Math.min(bottomOf(o), bottomOf(t)) - Math.max(topOf(o), topOf(t)) < 0.3 * Math.min(o.size, t.size)) continue
    const w = textWidth(o)
    const ox = o.align === 'center' ? o.x + (o.w - w) / 2 : o.align === 'right' ? o.x + o.w - w : o.x
    if (ox >= x0) r = Math.min(r, ox - 8)
    else if (ox + w <= x0) l = Math.max(l, ox + w + 8)
  }
  const own = Math.max(t.w, textWidth(t))
  if (t.align === 'center') {
    const half = Math.max(own / 2, Math.min(x0 - l, r - x0))
    const w = rows(t) > 2 ? own : half * 2
    return { x: x0 - w / 2, w }
  }
  if (t.align === 'right') { const w = rows(t) > 2 ? own : Math.max(own, x0 - l); return { x: x0 - w, w } }
  return { x: t.x, w: rows(t) > 1 ? own : Math.max(own, r - t.x) }
}

// A short line in the middle of the page is meant to be centered, even when the AI called it "left".
export function centered(t, items, W) {
  if (t.type !== 'text' || t.align !== 'left' || t.cell || rows(t) > 1) return t
  const w = textWidth(t)
  const c = t.x + w / 2
  const beside = items.some((o) => o.type === 'text' && o.id !== t.id && o.align === 'left' && Math.abs(o.x - t.x) < 4)
  const rule = items.find((o) => o.type === 'line' && Math.abs(o.y1 - o.y2) < 2 && o.y1 > t.base - 2 && o.y1 < t.base + t.size * 1.2 && Math.abs((o.x1 + o.x2) / 2 - c) < 8 && Math.abs(o.x2 - o.x1) > w)
  if (rule) return { ...t, align: 'center', x: Math.min(rule.x1, rule.x2), w: Math.abs(rule.x2 - rule.x1) }
  return Math.abs(c - W / 2) < 8 && !beside ? { ...t, align: 'center', x: c - w / 2, w } : t
}

// ---- Changing some words inside a text, for Make copies ----

// Which line breaks only happened because the line was full? Those may move when a word gets longer.
function softBreaks(t) {
  const lines = parse(t)
  const full = Math.max(t.w, textWidth(t)) / t.size
  return lines.slice(0, -1).map((l, i) => {
    const next = lines[i + 1].map((r) => r.t).join('').trim().split(' ')[0]
    if (!next || !l.length) return false
    return wide(l, t.font) + measure(` ${next}`, t.font, t.bold, t.italic) > full * 0.97 && !/^([-–•*□■√]|\(?\w{1,3}[.)])$/.test(next)
  })
}

// changes: [{ s, e, value }], places in the plain text. Gives the new item. tight = it had to become much smaller.
export function replaceWords(t, changes, items, W, H) {
  const soft = softBreaks(t)
  let chars = []
  parse(t).forEach((l, i) => {
    if (i) chars.push({ c: '\n', soft: soft[i - 1], ...style(chars.at(-1) || t) })
    for (const r of l) for (const c of r.t) for (const u of c.split('')) chars.push({ c: u, ...style(r) })
  })
  let lost = false // a line break was inside the old words
  for (const { s, e, value } of [...changes].sort((a, b) => b.s - a.s)) {
    const look = style(chars[s] || t)
    lost ||= chars.slice(s, e).some((c) => c.c === '\n')
    chars.splice(s, e - s, ...value.replace(/\s+/g, ' ').trim().split('').map((c) => ({ c, ...look })))
  }
  const lines = (list, joined) => {
    const out = [[]]
    for (const c of list) {
      if (c.c === '\n' && !(joined && c.soft)) out.push([])
      else push(out.at(-1), { t: c.c === '\n' ? ' ' : c.c, ...style(c) })
    }
    return out
  }
  const before = rows(t)
  const put = (l) => ({ ...t, ...fold(l), unsure: [] })
  let next = put(lines(chars))
  const room = before > 1 ? { x: t.x, w: Math.max(t.w, textWidth(t)) * 1.01 } : roomOf(t, items, W, H)
  const place = (n) => {
    if (n.align === 'center') { const c = t.x + t.w / 2; return { ...n, x: c - room.w / 2, w: room.w } }
    if (n.align === 'right') return { ...n, x: t.x + t.w - room.w, w: room.w }
    return n
  }
  if (textWidth(next) <= room.w && !lost) return { item: place(next), tight: false }
  if (before > 1) {
    const joined = put(lines(chars, true))
    for (let k = 1; k > 0.5; k -= 0.03) {
      const size = Math.round(t.size * k * 4) / 4
      const n = wrapped({ ...joined, size }, room.w)
      if (rows(n) <= before) return { item: place(n), tight: k < 0.72 }
      next = n
    }
    return { item: place(next), tight: true }
  }
  const k = room.w / textWidth(next)
  const size = Math.max(5, Math.floor(t.size * k * 4) / 4)
  if (t.size * k >= 5) return { item: place({ ...next, size }), tight: k < 0.72 }
  return { item: place({ ...wrapped({ ...next, size }, room.w), lh: size * 1.15 }), tight: true } // too long for any size
}
const style = ({ bold, italic, underline }) => ({ bold: !!bold, italic: !!italic, underline: !!underline })

// Where every word is on the page, for tapping: { s, e, x, y, w, h }. s and e are places in the plain text.
export function wordBoxes(t) {
  const lines = plain(t.text).split('\n')
  const start = []
  lines.reduce((n, l, i) => { start[i] = n; return n + l.length + 1 }, 0)
  const segs = layout(t).map((s) => ({ ...s, line: Math.round((s.y - t.base) / (t.lh || 1)) }))
  const out = []
  lines.forEach((line, i) => {
    let at = 0
    const mine = segs.filter((s) => (lines.length === 1 ? true : s.line === i)).map((s) => { const r = { ...s, from: at }; at += s.t.length; return r })
    const xAt = (n) => {
      const s = mine.find((q) => n >= q.from && n <= q.from + q.t.length)
      return s ? s.x + measure(s.t.slice(0, n - s.from), t.font, s.bold, s.italic) * t.size : t.x
    }
    for (const m of line.matchAll(/\S+/g)) {
      const lead = /^[^\p{L}\p{N}]*/u.exec(m[0])[0].length
      const tail = /[^\p{L}\p{N}.]*$/u.exec(m[0])[0].length
      const s = m.index + (lead < m[0].length ? lead : 0)
      const e = m.index + m[0].length - (lead < m[0].length ? tail : 0)
      const x = xAt(s)
      out.push({ s: start[i] + s, e: start[i] + e, x, y: t.base + i * t.lh - t.size * 0.82, w: xAt(e) - x, h: t.size * 1.12 })
    }
  })
  return out
}
// The boxes of a part of the text, one for each line it is on.
export function rangeBoxes(t, s, e) {
  const out = []
  for (const b of wordBoxes(t)) {
    if (b.e <= s || b.s >= e) continue
    const last = out.at(-1)
    if (last && Math.abs(last.y - b.y) < 1) last.w = b.x + b.w - last.x
    else out.push({ ...b })
  }
  return out
}
