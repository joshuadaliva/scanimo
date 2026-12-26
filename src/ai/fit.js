// Puts words back inside their table cells.
// A paper is often photographed a little tilted. Gemini then gives slanted places for the words, but a table is drawn
// with straight lines, so the words would touch them. Units are points, the same as in layout.js.

const PAD_X = 2 // smallest space between words and a line
const PAD_Y = 1.6
const SMALLEST = 0.7 // never shrinks words more than this: then the table itself was read wrong
const down = (t) => (/[gjpqy,;()Q]/.test(t.text.replace(/<\/?[biu]>/g, '').split('\n').at(-1)) ? 0.2 : 0) * t.size
const rows = (t) => t.text.split('\n').length
export const inkTop = (t) => t.base - 0.68 * t.size
export const inkBottom = (t) => t.base + (rows(t) - 1) * t.lh + down(t)
const middle = (t) => (inkTop(t) + inkBottom(t)) / 2
const median = (list) => { const s = [...list].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const limit = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

// Finds the slant that brings things that belong in one line back in one line.
// groups: lists of { p, q, v }. p = place along the line, q = which line, v = possible heights (one for each way to align).
// Gives (p, q) => how far that place is off. A slant may change across the page, because a photo has perspective.
function slant(groups, P, Q) {
  groups = groups.filter((g) => g.length > 1)
  if (!groups.length) return () => 0
  const [pm, pl, qm, ql] = [(P[0] + P[1]) / 2, P[1] - P[0], (Q[0] + Q[1]) / 2, Q[1] - Q[0]]
  const count = groups.reduce((n, g) => n + g.length, 0)
  const cost = (a, b) => {
    let sum = 0
    for (const g of groups) {
      const off = g.map((i) => (a + (b * (i.q - qm)) / ql) * (i.p - pm))
      sum += Math.min(...g[0].v.map((_, k) => {
        const v = g.map((i, n) => i.v[k] - off[n])
        const m = median(v)
        return v.reduce((s, x) => s + Math.min(12, Math.abs(x - m)), 0)
      }))
    }
    // A straight table is the normal case: a slant has to explain more than it costs.
    return sum / count + 0.08 * (Math.abs(a) + Math.abs(b) / 2) * (pl / 2)
  }
  let best = [0, 0, cost(0, 0)]
  for (let step = 0.01, reach = 5; step > 0.0005; step /= 3, reach = 3) {
    const [a0, b0] = best
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      const a = a0 + i * step, b = b0 + j * step
      const c = cost(a, b)
      if (c < best[2] - 1e-6) best = [a, b, c]
    }
  }
  const [a, b] = best
  return (p, q) => (a + (b * limit((q - qm) / ql, -0.6, 0.6))) * (p - pm)
}

// texts: { text, size, lh, base, x, w, align, box }. tables: { xs, ys, border, cells: [{ x, y, r, b, row, col, rows }] }.
// widest(t) = width of its longest line at size 1. Changes the texts, and gives the ones that belong to a table.
export function fitTables(texts, tables, widest) {
  const placed = new Map()
  for (const table of tables) {
    if (!['all', 'rows'].includes(table.border)) continue // without printed lines there is nothing to touch
    const { xs, ys, cells } = table
    const X = [xs[0], xs.at(-1)], Y = [ys[0], ys.at(-1)]
    const cellAt = (x, y) => cells.find((c) => x > c.x && x < c.r && y > c.y && y < c.b)
    const home = (t) => cellAt(t.x + t.w / 2, middle(t))
    let mine = texts.filter((t) => !placed.has(t) && home(t))
    // A title just above the table can reach into the first row.
    const stray = (t) => {
      const c = home(t)
      const others = mine.filter((o) => o !== t && home(o) === c)
      return (c.row === 0 && t.box.y < Y[0] - t.box.h * 0.25 && others.some((o) => middle(o) > middle(t)))
        || (c.b === Y[1] && t.box.y + t.box.h > Y[1] + t.box.h * 0.25 && others.some((o) => middle(o) < middle(t)))
    }
    mine = mine.filter((t) => !stray(t))
    if (!mine.length) continue

    // 1. Take the tilt of the photo out.
    const by = (key) => Object.values(mine.reduce((o, t) => { (o[key(t)] ||= []).push(t); return o }, {}))
    const side = (t) => (t.align === 'center' ? t.x + t.w / 2 : t.align === 'right' ? t.x + t.w : t.x)
    const offY = slant(by((t) => home(t).row).map((g) => g.filter((t) => home(t).rows === 1).map((t) => ({ p: t.x + t.w / 2, q: middle(t), v: [t.base, middle(t), t.base + (rows(t) - 1) * t.lh] }))), X, Y)
    const offX = slant(by((t) => `${home(t).col} ${t.align === 'justify' ? 'left' : t.align}`).map((g) => g.map((t) => ({ p: middle(t), q: t.x + t.w / 2, v: [side(t)] }))), Y, X)
    const moves = mine.map((t) => [offX(middle(t), t.x + t.w / 2), offY(t.x + t.w / 2, middle(t)), home(t)])
    const at = new Map()
    mine.forEach((t, i) => {
      const [dx, dy, before] = moves[i]
      t.x -= dx
      t.base -= dy
      at.set(t, home(t) || before)
    })

    // 2. Every column starts at one edge, and nothing is wider than its cell.
    const wide = (t) => t.box.w > (at.get(t).r - at.get(t).x) * 1.15 // printed across several cells
    for (const col of new Set(cells.map((c) => c.col))) {
      const inCol = mine.filter((t) => at.get(t).col === col && !wide(t))
      const left = inCol.filter((t) => t.align === 'left' || t.align === 'justify')
      const right = inCol.filter((t) => t.align === 'right')
      if (left.length) {
        const gap = Math.max(PAD_X, median(left.map((t) => t.x - at.get(t).x)))
        for (const t of left) {
          const own = t.x - at.get(t).x
          t.x = at.get(t).x + (Math.abs(own - gap) < t.size * 0.6 ? gap : Math.max(PAD_X, own)) // a real indent stays
        }
      }
      if (right.length) {
        const gap = Math.max(PAD_X, median(right.map((t) => at.get(t).r - t.x - t.w)))
        for (const t of right) {
          const own = at.get(t).r - t.x - t.w
          t.x = at.get(t).r - t.w - (Math.abs(own - gap) < t.size * 0.6 ? gap : Math.max(PAD_X, own))
        }
      }
      for (const t of inCol) {
        const c = at.get(t)
        if (t.align === 'center') {
          const mid = (c.x + c.r) / 2, now = t.x + t.w / 2
          t.x = (Math.abs(now - mid) < Math.max(t.size, (c.r - c.x) * 0.08) ? mid : now) - t.w / 2
        }
        const room = t.align === 'right' ? t.x + t.w - c.x - PAD_X : t.align === 'center' ? 2 * Math.min(t.x + t.w / 2 - c.x, c.r - t.x - t.w / 2) - 2 * PAD_X : c.r - PAD_X - t.x
        const k = room / (widest(t) * t.size)
        // Much too wide: smaller letters, but never out of the cell.
        if (k < 1 && room > 0) { t.size *= k; if (k < SMALLEST) t.lh = Math.min(t.lh, t.size * 1.4) }
        if (t.align === 'justify') t.w = Math.min(t.w, c.r - PAD_X - t.x)
      }
    }

    // 3. Every row keeps its words in one line, away from the lines above and below.
    const blocks = cells.map((c) => ({ c, list: mine.filter((t) => at.get(t) === c) })).filter((b) => b.list.length)
    const top = (b) => Math.min(...b.list.map(inkTop))
    const bottom = (b) => Math.max(...b.list.map(inkBottom))
    const move = (b, d) => b.list.forEach((t) => { t.base += d })
    for (const b of blocks) {
      const room = b.c.b - b.c.y - 2 * PAD_Y
      const tall = bottom(b) - top(b)
      if (tall <= room) continue
      const t = b.list.length === 1 && b.list[0]
      const lh = t && rows(t) > 1 ? t.lh - (tall - room) / (rows(t) - 1) : 0
      if (lh >= t.size) t.lh = lh // closer lines are enough
      else if (t && rows(t) > 1) {
        const k = room / (0.68 * t.size + (rows(t) - 1) * t.size + down(t))
        if (k >= SMALLEST) { t.size *= Math.min(1, k); t.lh = t.size }
      } else if (room / tall >= SMALLEST) {
        const from = top(b)
        for (const o of b.list) { o.base = from + ((o.base - from) * room) / tall; o.size *= room / tall; o.lh *= room / tall }
      }
    }
    for (const row of new Set(blocks.map((b) => b.c.row))) {
      const line = blocks.filter((b) => b.c.row === row && b.c.rows === 1)
      if (line.length > 1) {
        const ways = [(b) => Math.min(...b.list.map((t) => t.base)), (b) => (top(b) + bottom(b)) / 2, (b) => Math.max(...b.list.map((t) => t.base + (rows(t) - 1) * t.lh))]
        const tests = ways.map((f, i) => { const m = median(line.map(f)); return { f, m, off: line.reduce((s, b) => s + Math.min(12, Math.abs(f(b) - m)), 0) / line.length + i * 0.3 } })
        const { f, m } = tests.reduce((a, b) => (b.off < a.off ? b : a))
        for (const b of line) if (Math.abs(f(b) - m) < b.list[0].size * 0.6) move(b, m - f(b))
        // The whole row moves together when one of its cells would touch a line.
        const fits = line.filter((b) => bottom(b) - top(b) <= b.c.b - b.c.y - 2 * PAD_Y + 0.01)
        const lo = Math.max(...fits.map((b) => b.c.y + PAD_Y - top(b))), hi = Math.min(...fits.map((b) => b.c.b - PAD_Y - bottom(b)))
        if (fits.length && lo <= hi) line.forEach((b) => move(b, limit(0, lo, hi)))
      }
    }
    for (const b of blocks) {
      const lo = b.c.y + PAD_Y - top(b), hi = b.c.b - PAD_Y - bottom(b)
      move(b, lo <= hi ? limit(0, lo, hi) : (lo + hi) / 2)
    }
    mine.forEach((t) => placed.set(t, at.get(t)))
  }
  return placed
}

// Words just above or below a table do not touch its first or last line.
export function clearEdges(texts, tables, inside) {
  const GAP = 2
  const free = texts.filter((t) => !inside.has(t))
  for (const { xs, ys, border } of tables) {
    if (border === 'none') continue
    for (const [y, below] of [[ys[0], false], [ys.at(-1), true]]) {
      for (const t of free) {
        if (t.x + t.w < xs[0] || t.x > xs.at(-1)) continue
        if (inkTop(t) > y + GAP || inkBottom(t) < y - GAP) continue
        // Only words that are mostly outside. A stray title can be a bit lower than the line.
        if (Math.abs(middle(t) - y) > t.size * (rows(t) * 0.9)) continue
        // Stays clear of the words on its other side, by getting a bit smaller if it has to.
        const next = texts.filter((o) => o !== t && o.x < t.x + t.w && o.x + o.w > t.x && (below ? middle(o) > middle(t) && inkTop(o) > y : middle(o) < middle(t) && inkBottom(o) < y))
        const room = next.length ? (below ? Math.min(...next.map(inkTop)) - y : y - Math.max(...next.map(inkBottom))) - GAP - 0.5 : Infinity
        const k = room / (inkBottom(t) - inkTop(t))
        if (k < 1) { const s = Math.max(SMALLEST, k); t.size *= s; t.lh *= s }
        t.base += below ? y + GAP - inkTop(t) : y - GAP - inkBottom(t)
      }
    }
  }
}
