// Turns Gemini's answer into a page at the chosen paper size.
import { applyFilter, newCanvas, readPhoto, toBlob } from '../cv'
import { PAPERS } from '../prefs'
import { FONTS, lineWidths, loadFonts, plain } from './layout'
import { AiError } from './gemini'
import { cleanInk, cleanLogo } from './ink'
import { clearEdges, fitTables } from './fit'

const hex = (c, fallback) => {
  const m = /^#?([0-9a-f]{6})$/i.exec((c || '').trim())
  return m ? `#${m[1].toLowerCase()}` : fallback
}
// Scanned black is never pure black.
const ink = (c) => {
  const v = hex(c, '#000000')
  const rgb = [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16))
  return Math.max(...rgb) < 85 && Math.max(...rgb) - Math.min(...rgb) < 28 ? '#000000' : v
}
const notWhite = (c) => {
  const v = hex(c, null)
  return v && [1, 3, 5].some((i) => parseInt(v.slice(i, i + 2), 16) < 246) ? v : null
}
const SWAP = { '☐': '□', '☑': '■', '☒': '■', '✓': '√', '✔': '√', '\u00a0': ' ', '\t': '    ', '●': '•' }
// Gemini sometimes writes a line break as the two characters \n instead of a real one.
const clean = (s) => String(s ?? '').replace(/(?:\\r)?\\n/g, '\n').replace(/\r/g, '').replace(/[☐☑☒✓✔\u00a0\t●]/g, (c) => SWAP[c]).split('\n').map((l) => l.trimEnd()).join('\n').replace(/^\n+|\n+$/g, '')

export async function buildPage(reply, page, { paper, matchFonts, keepImages, model }) {
  if (!reply || !Array.isArray(reply.texts)) throw new AiError('Gemini’s answer was not usable. Try again, or try another model.', 'busy')
  const size = PAPERS[paper]
  const wide = page.w > page.h
  const W = wide ? size.h : size.w
  const H = wide ? size.w : size.h

  // Where the scan sits on the new paper. Almost the same shape: fill it. Different shape: keep the shape, centered.
  const off = page.w / page.h / (W / H)
  let map = { x: 0, y: 0, w: W, h: H }
  if (off > 1.07 || off < 0.93) {
    const k = Math.min(W / page.w, H / page.h)
    map = { x: (W - page.w * k) / 2, y: (H - page.h * k) / 2, w: page.w * k, h: page.h * k }
  }
  const px = (v) => map.x + (Math.min(1000, Math.max(0, Number(v) || 0)) / 1000) * map.w
  const py = (v) => map.y + (Math.min(1000, Math.max(0, Number(v) || 0)) / 1000) * map.h
  const rect = (b) => {
    if (!Array.isArray(b) || b.length < 4) return null
    const [y0, x0, y1, x1] = b
    const r = { x: px(Math.min(x0, x1)), y: py(Math.min(y0, y1)) }
    return { ...r, w: px(Math.max(x0, x1)) - r.x, h: py(Math.max(y0, y1)) - r.y }
  }

  let n = 0
  const id = () => `i${++n}`
  const under = [] // colored areas
  const rules = [] // lines and frames
  const cells = []
  const grids = [] // the same tables, for placing the words
  const tables = [] // kept for Word, which gets a real table

  for (const b of reply.boxes || []) {
    const r = rect(b.box_2d)
    const fill = notWhite(b.fill)
    if (r && r.w > 4 && r.h > 4 && (b.border || fill)) under.push({ id: id(), type: 'box', ...r, fill, stroke: b.border ? '#000000' : null })
  }

  for (const t of reply.tables || []) {
    const tid = `t${tables.length + 1}`
    const xs = [...new Set(t.col_edges || [])].sort((a, b) => a - b).map(px)
    const ys = [...new Set(t.row_edges || [])].sort((a, b) => a - b).map(py)
    if (xs.length < 2 || ys.length < 2) continue
    const owner = ys.slice(1).map((_, r) => xs.slice(1).map((_, c) => `${r},${c}`))
    for (const c of t.cells || []) {
      const r1 = Math.min(ys.length - 1, c.row + Math.max(1, c.row_span || 1))
      const c1 = Math.min(xs.length - 1, c.col + Math.max(1, c.col_span || 1))
      if (!(c.row >= 0 && c.col >= 0 && c.row < r1 && c.col < c1)) continue
      for (let r = c.row; r < r1; r++) for (let k = c.col; k < c1; k++) owner[r][k] = `${c.row},${c.col}`
      const fill = notWhite(c.fill)
      if (fill) under.push({ id: id(), type: 'box', x: xs[c.col], y: ys[c.row], w: xs[c1] - xs[c.col], h: ys[r1] - ys[c.row], fill, stroke: null, table: tid, at: `${c.row},${c.col}` })
    }
    tables.push({ id: tid, xs, ys, border: ['all', 'rows', 'outside', 'none'].includes(t.border) ? t.border : 'all', owner })
    const seen = {}
    owner.forEach((row, r) => row.forEach((o, c) => {
      const b = (seen[o] ||= { x: xs[c], y: ys[r], r: xs[c + 1], b: ys[r + 1], row: r, col: c, rows: 1 })
      b.r = Math.max(b.r, xs[c + 1])
      b.b = Math.max(b.b, ys[r + 1])
      b.rows = r - b.row + 1
    }))
    cells.push(...Object.values(seen))
    grids.push({ xs, ys, border: tables.at(-1).border, cells: Object.values(seen) })

    const line = (x1, y1, x2, y2) => rules.push({ id: id(), type: 'line', x1, y1, x2, y2, width: 0.75, color: '#000000', style: 'solid', table: tid })
    const R = ys.length - 1
    const C = xs.length - 1
    // Draws an edge in pieces, skipping the parts inside merged cells.
    const run = (count, blocked, draw) => {
      let from = null
      for (let i = 0; i <= count; i++) {
        const on = i < count && !blocked(i)
        if (on && from === null) from = i
        if (!on && from !== null) { draw(from, i); from = null }
      }
    }
    if (t.border !== 'none') {
      for (let r = 0; r <= R; r++) {
        if (t.border === 'outside' && r > 0 && r < R) continue
        run(C, (c) => r > 0 && r < R && owner[r][c] === owner[r - 1][c], (a, b) => line(xs[a], ys[r], xs[b], ys[r]))
      }
      if (t.border !== 'rows') {
        for (let c = 0; c <= C; c++) {
          if (t.border === 'outside' && c > 0 && c < C) continue
          run(R, (r) => c > 0 && c < C && owner[r][c] === owner[r][c - 1], (a, b) => line(xs[c], ys[a], xs[c], ys[b]))
        }
      }
    }
  }

  for (const l of reply.lines || []) {
    const r = rect(l.box_2d)
    if (!r || Math.max(r.w, r.h) < 5) continue
    const flat = r.w >= r.h
    const cx = r.x + r.w / 2
    const cy = r.y + r.h / 2
    rules.push({
      id: id(), type: 'line', width: l.thick ? 1.75 : 0.75, color: ink(l.color), style: l.style || 'solid',
      ...(flat ? { x1: r.x, y1: cy, x2: r.x + r.w, y2: cy } : { x1: cx, y1: r.y, x2: cx, y2: r.y + r.h }),
    })
  }

  // Text: the size comes from how wide the words really are on the paper, not from a guess.
  const texts = []
  for (const t of reply.texts) {
    const r = rect(t.box_2d)
    const text = clean(t.text)
    if (!r || !plain(text).trim()) continue
    texts.push({
      id: id(), type: 'text', text, box: r,
      font: matchFonts && FONTS[t.font] ? t.font : matchFonts ? 'times' : 'arial',
      bold: !!t.bold, italic: !!t.italic, underline: !!t.underline,
      align: ['left', 'center', 'right', 'justify'].includes(t.align) ? t.align : 'left',
      color: hex(t.color, '#000000') === '#ffffff' ? '#ffffff' : ink(t.color),
      unsure: (Array.isArray(t.unsure) ? t.unsure : []).map(clean).filter((w) => w && plain(text).includes(w)),
    })
  }
  if (!texts.length && !reply.images?.length) throw new AiError('No text was found on this page.', 'empty')
  if (!texts.length) keepImages = true // only pictures: without them the page would be empty
  await loadFonts(texts)

  for (const t of texts) {
    const lines = t.text.split('\n').length
    const widest = Math.max(...lineWidths(t))
    const byWidth = widest ? t.box.w / widest : 0
    const byHeight = t.box.h / (0.9 + (lines - 1) * 1.15)
    const chars = Math.max(...plain(t.text).split('\n').map((l) => l.length))
    // Very short text ("1.", "No") is too narrow to trust its width alone.
    let s = chars >= 5 ? byWidth : Math.min(byWidth, byHeight * 1.25)
    s = Math.min(s, byHeight * 1.5)
    if (lines === 1) s = Math.max(s, byHeight * 0.6)
    t.size = Math.min(120, Math.max(4, s))
    t.len = plain(t.text).length
  }
  // Text that was printed at one size should come back as one size.
  const order = [...texts].sort((a, b) => a.size - b.size)
  for (let i = 0; i < order.length;) {
    let j = i + 1
    while (j < order.length && order[j].size / order[i].size < 1.13 && order[j].size / order[j - 1].size < 1.06) j++
    const group = order.slice(i, j)
    const half = group.reduce((k, t) => k + t.len, 0) / 2
    let sum = 0
    const mid = group.find((t) => (sum += t.len) >= half).size
    group.forEach((t) => { t.size = Math.round(mid * 2) / 2 })
    i = j
  }
  for (const t of texts) {
    const { box } = t
    const lines = t.text.split('\n').length
    const last = plain(t.text).split('\n').at(-1)
    const up = 0.68 * t.size
    const down = (/[gjpqy,;()Q]/.test(last) ? 0.2 : 0) * t.size
    t.lh = lines > 1 ? Math.min(t.size * 3, Math.max(t.size * 0.95, (box.h - up - down) / (lines - 1))) : t.size * 1.15
    const inkHeight = up + (lines - 1) * t.lh + down
    t.base = box.y + (box.h - inkHeight) / 2 + up
    t.x = box.x
    t.w = box.w
    delete t.len
  }
  const inTable = fitTables(texts, grids, (t) => Math.max(...lineWidths(t)))
  for (const t of texts) {
    const { box } = t
    const cell = inTable.get(t) || cells.find((c) => box.x + box.w / 2 > c.x && box.x + box.w / 2 < c.r && box.y + box.h / 2 > c.y && box.y + box.h / 2 < c.b)
    if (cell) t.cell = { x: cell.x + 4, w: cell.r - cell.x - 8 }
    delete t.box
  }

  // The AI's positions shake a little. Put things that were printed in line back in line.
  const snap = (list, get, set, gap) => {
    const sorted = [...list].sort((a, b) => get(a) - get(b))
    for (let i = 0; i < sorted.length;) {
      let j = i + 1
      while (j < sorted.length && get(sorted[j]) - get(sorted[i]) < gap * Math.min(sorted[i].size, sorted[j].size)) j++
      const v = sorted.slice(i, j).reduce((n, t) => n + get(t), 0) / (j - i)
      sorted.slice(i, j).forEach((t) => set(t, v))
      i = j
    }
  }
  const loose = texts.filter((t) => !inTable.has(t)) // words in tables are in line already
  snap(loose, (t) => t.base, (t, v) => { t.base = v }, 0.25)
  snap(loose.filter((t) => t.align === 'left' || t.align === 'justify'), (t) => t.x, (t, v) => { t.x = v }, 0.3)
  clearEdges(texts, grids, inTable)

  // Logos, signatures and photos are cut from the scan itself.
  const pictures = []
  if (keepImages && reply.images?.length) {
    const scan = await readPhoto(page.result)
    const whitePaper = page.filter === 'original' ? await applyFilter(scan, 'magic') : scan
    // Printed words and lines, in pixels of a cut that starts at x, y. They are rebuilt as real text already.
    const printed = (c, x, y) => [...reply.texts, ...(reply.lines || [])].filter((t) => t.box_2d?.length === 4).map((t) => {
      const [a, b, d, e] = t.box_2d
      const pad = t.text === undefined ? 5 : 1
      const [y0, y1, x0, x1] = [Math.min(a, d) - pad, Math.max(a, d) + pad, Math.min(b, e) - pad, Math.max(b, e) + pad].map((v, i) => (v / 1000) * (i < 2 ? c.height : c.width))
      return { x0: x0 - x, x1: x1 - x, y0: y0 - y, y1: y1 - y, h: t.text === undefined ? 0 : (y1 - y0) / clean(t.text).split('\n').length }
    })
    // Words next to a logo are typed again, so they must not show in its picture too. Words that are part of the logo stay.
    const trimCut = (c, x, y, b, page) => {
      const [y0, y1, x0, x1] = [Math.min(b[0], b[2]), Math.max(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[1], b[3])]
      const beside = reply.texts.filter(({ box_2d: a }) => {
        if (a?.length !== 4) return false
        const h = Math.abs(a[2] - a[0]), w = Math.abs(a[3] - a[1])
        const both = Math.max(0, Math.min(y1, Math.max(a[0], a[2])) - Math.max(y0, Math.min(a[0], a[2]))) * Math.max(0, Math.min(x1, Math.max(a[1], a[3])) - Math.max(x0, Math.min(a[1], a[3])))
        return both < 0.6 * h * w
      }).map((t) => ({ y0: ((Math.min(t.box_2d[0], t.box_2d[2]) - 3) / 1000) * page.height - y, y1: ((Math.max(t.box_2d[0], t.box_2d[2]) + 3) / 1000) * page.height - y, x0: ((Math.min(t.box_2d[1], t.box_2d[3]) - 4) / 1000) * page.width - x, x1: ((Math.max(t.box_2d[1], t.box_2d[3]) + 4) / 1000) * page.width - x }))
        .filter((a) => a.x1 > 0 && a.y1 > 0 && a.x0 < c.width && a.y0 < c.height)
      if (!beside.length) return
      const g = c.getContext('2d', { willReadFrequently: true })
      const img = g.getImageData(0, 0, c.width, c.height)
      if (cleanLogo(img, beside)) g.putImageData(img, 0, 0)
    }
    for (const m of reply.images) {
      const b = m.box_2d
      if (!Array.isArray(b) || b.length < 4) continue
      const pad = 6
      const at = [Math.min(b[0], b[2]) - pad, Math.min(b[1], b[3]) - pad, Math.max(b[0], b[2]) + pad, Math.max(b[1], b[3]) + pad].map((v) => Math.min(1000, Math.max(0, v)))
      const r = rect(at)
      const sw = ((at[3] - at[1]) / 1000) * scan.width
      const sh = ((at[2] - at[0]) / 1000) * scan.height
      if (sw < 8 || sh < 8) continue
      const cut = newCanvas(sw, sh)
      cut.getContext('2d').drawImage(m.kind === 'photo' ? scan : whitePaper, (at[1] / 1000) * scan.width, (at[0] / 1000) * scan.height, sw, sh, 0, 0, cut.width, cut.height)
      if (['signature', 'stamp', 'handwriting'].includes(m.kind)) cleanCut(cut, printed(scan, (at[1] / 1000) * scan.width, (at[0] / 1000) * scan.height), m.kind, scan)
      if (['logo', 'drawing'].includes(m.kind)) trimCut(cut, (at[1] / 1000) * scan.width, (at[0] / 1000) * scan.height, b, scan)
      pictures.push({ id: id(), type: 'image', kind: m.kind, ...r, blob: await toBlob(cut, 0.92) })
    }
  }

  return { paper, W, H, map, model, checked: false, tables, items: [...under, ...pictures, ...rules, ...texts] }
}

function cleanCut(canvas, areas, kind, page) {
  const g = canvas.getContext('2d', { willReadFrequently: true })
  const { data, width, height } = g.getImageData(0, 0, canvas.width, canvas.height)
  const here = areas.filter((a) => a.x1 > 0 && a.y1 > 0 && a.x0 < width && a.y0 < height)
  if (cleanInk({ data, width, height, pageW: page.width, pageH: page.height }, here, kind) !== 'none') g.putImageData(new ImageData(data, width, height), 0, 0)
}
