// Turns Gemini's answer into a page at the chosen paper size.
import { applyFilter, newCanvas, readPhoto, toBlob } from '../cv'
import { PAPERS } from '../prefs'
import { FONTS, lineWidths, loadFonts, measure, plain } from './layout'
import { AiError } from './gemini'
import { areaColor, linesIn, paperColor, readInk, splitLike, vivid, wordColors } from './color'
import { cleanInk, cleanLogo } from './ink'
import { measureIndent } from './indent'
import { logoWords } from './logo'
import { darker, paperTint, penLevel, sameWipe, whiten } from './paper'
import { tracePen } from './pen'
import { splitRows } from './split'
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
const isGray = (c) => { const rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...rgb) - Math.min(...rgb) < 28 }
const notWhite = (c) => {
  const v = hex(c, null)
  return v && [1, 3, 5].some((i) => parseInt(v.slice(i, i + 2), 16) < 246) ? v : null
}
const SWAP = { '☐': '□', '☑': '■', '☒': '■', '✓': '√', '✔': '√', '\u00a0': ' ', '\t': '    ', '●': '•' }
// Gemini sometimes writes a line break as the two characters \n instead of a real one.
const clean = (s) => String(s ?? '').replace(/(?:\\r)?\\n/g, '\n').replace(/\r/g, '').replace(/[☐☑☒✓✔\u00a0\t●]/g, (c) => SWAP[c]).split('\n').map((l) => l.trimEnd()).join('\n').replace(/^\n+|\n+$/g, '')

export async function buildPage(reply, page, { paper, matchFonts, keepImages, model }) {
  if (!reply || !Array.isArray(reply.texts)) throw new AiError('Gemini’s answer was not usable. Try again, or try another model.', 'busy')
  reply = { ...reply, texts: splitRows(reply) }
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
  const drawn = new Map() // line in the answer -> its rule
  const made = new Map() // text in the answer -> its item
  const inPicture = new Set() // texts that stay in the picture of a signature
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
    const rule = {
      id: id(), type: 'line', width: l.thick ? 1.75 : 0.75, color: ink(l.color), style: l.style || 'solid',
      ...(flat ? { x1: r.x, y1: cy, x2: r.x + r.w, y2: cy } : { x1: cx, y1: r.y, x2: cx, y2: r.y + r.h }),
    }
    rules.push(rule)
    drawn.set(l, rule)
  }

  // Text: the size comes from how wide the words really are on the paper, not from a guess.
  const texts = []
  const logos = keepImages ? logoWords(reply, page) : new Map()
  const inLogo = new Set([...logos.values()].flatMap((l) => l.texts))
  for (const t of reply.texts) {
    if (inLogo.has(t)) continue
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
    made.set(t, texts.at(-1))
  }
  // A photo of something that is not a paper comes back as one picture. Handwriting, logos and signatures are worth a page.
  if (!texts.length && !reply.images?.some((m) => !['photo', 'drawing'].includes(m.kind))) throw new AiError('No text was found on this page.', 'empty')
  if (!texts.length) keepImages = true // only pictures: without them the page would be empty
  await loadFonts(texts)

  let photo
  const scanned = () => (photo ||= readPhoto(page.result))
  const sizeOf = (t, indent = 0) => {
    const lines = t.text.split('\n').length
    const byWidth = Math.min(...lineWidths(t).map((w, i) => (w ? (t.box.w - (i ? 0 : indent)) / w : Infinity)))
    const byHeight = t.box.h / (0.9 + (lines - 1) * 1.15)
    const chars = Math.max(...plain(t.text).split('\n').map((l) => l.length))
    // Very short text ("1.", "No") is too narrow to trust its width alone.
    let s = chars >= 5 ? byWidth : Math.min(byWidth, byHeight * 1.25)
    s = Math.min(s, byHeight * 1.5)
    if (lines === 1) s = Math.max(s, chars >= 5 ? Math.min(byHeight * 0.6, byWidth * 1.3) : byHeight * 0.6)
    return Math.min(120, Math.max(4, s))
  }
  const seen = await scanned()
  // The part of the scan behind a place on the new page. inset = how much of each side is left out.
  const look = (r, inset = 0) => {
    const k = seen.width / map.w, v = seen.height / map.h
    const x = Math.max(0, Math.round((r.x - map.x + r.w * inset) * k)), y = Math.max(0, Math.round((r.y - map.y + r.h * inset) * v))
    const w = Math.min(seen.width - x, Math.round(r.w * (1 - 2 * inset) * k)), h = Math.min(seen.height - y, Math.round(r.h * (1 - 2 * inset) * v))
    return w < 4 || h < 4 ? null : { img: seen.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h), x, y, k, v }
  }
  for (const t of texts) splitTall(t, look)
  matchColors({ texts, under, grids, tables, reply, rect, look, scan: seen, id })

  const inGrid = ({ box }) => grids.some((g) => (g.border === 'all' || g.border === 'rows') && g.cells.some((c) => box.x + box.w / 2 > c.x && box.x + box.w / 2 < c.r && box.y + box.h / 2 > c.y && box.y + box.h / 2 < c.b))
  for (const t of texts) {
    t.size = sizeOf(t)
    const lines = t.text.split('\n').length
    if (lines > 1 && (t.align === 'left' || t.align === 'justify') && !inGrid(t)) {
      const indent = indentIn(await scanned(), t, lines, map)
      if (indent) {
        t.indent = indent
        t.text = t.text.replace(/^((?:<[biu]>)*)\s+/, '$1') // the space is measured, not typed
        t.size = sizeOf(t, indent)
      }
    }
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
    const scan = await scanned()
    const whitePaper = page.filter === 'original' ? await applyFilter(scan, 'magic') : scan
    // Printed words and lines, in pixels of a cut that starts at x, y. They are rebuilt as real text already.
    const printed = (c, x, y) => [...reply.texts, ...(reply.lines || [])].filter((t) => t.box_2d?.length === 4).map((t) => {
      const [a, b, d, e] = t.box_2d
      const pad = t.text === undefined ? 5 : 1
      const [y0, y1, x0, x1] = [Math.min(a, d) - pad, Math.max(a, d) + pad, Math.min(b, e) - pad, Math.max(b, e) + pad].map((v, i) => (v / 1000) * (i < 2 ? c.height : c.width))
      const area = { x0: x0 - x, x1: x1 - x, y0: y0 - y, y1: y1 - y, h: t.text === undefined ? 0 : (y1 - y0) / clean(t.text).split('\n').length }
      // The line under underlined words is often left out of their box.
      return t.underline || /<u>/.test(t.text) ? [area, { ...area, y0: area.y1 - area.h * 0.1, y1: area.y1 + area.h * 0.3, h: 0 }] : [area]
    }).flat()
    // Table lines and frames, so a pen that touches one is not followed along it
    const edge = (c, x, y) => [
      ...rules.filter((l) => l.table),
      ...under.filter((b) => b.stroke).flatMap(({ x, y, w, h }) => [[x, y, x + w, y], [x, y + h, x + w, y + h], [x, y, x, y + h], [x + w, y, x + w, y + h]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 }))),
    ].map((l) => ({
      x0: ((l.x1 - map.x) / map.w - 0.004) * c.width - x, x1: ((l.x2 - map.x) / map.w + 0.004) * c.width - x,
      y0: ((l.y1 - map.y) / map.h - 0.004) * c.height - y, y1: ((l.y2 - map.y) / map.h + 0.004) * c.height - y, h: 0, frame: true,
    }))
    // Words next to a logo are typed again, so they must not show in its picture too. Words that are part of the logo stay.
    const trimCut = (c, x, y, b, page) => {
      const [y0, y1, x0, x1] = [Math.min(b[0], b[2]), Math.max(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[1], b[3])]
      const beside = reply.texts.filter((t) => {
        const a = t.box_2d
        if (a?.length !== 4 || inLogo.has(t) || inPicture.has(t)) return false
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
    // A signature that cannot be taken off the name safely: both stay together in one picture, so nothing gets lost
    // and the name is not there twice. Gives the part of the page that holds them.
    const withName = (pen, page) => {
      const areaOf = (b) => ({ x0: (Math.min(b[1], b[3]) / 1000) * page.width, x1: (Math.max(b[1], b[3]) / 1000) * page.width, y0: (Math.min(b[0], b[2]) / 1000) * page.height, y1: (Math.max(b[0], b[2]) / 1000) * page.height })
      const over = (a, b, k) => Math.min(a[`${k}1`], b[`${k}1`]) - Math.max(a[`${k}0`], b[`${k}0`])
      const all = reply.texts.filter((t) => t.box_2d?.length === 4 && !inLogo.has(t)).map((t) => ({ t, a: areaOf(t.box_2d), text: plain(clean(t.text)) }))
      const r = { ...pen }, mine = []
      for (let more = true; more;) {
        const next = all.filter((o) => !mine.includes(o) && over(o.a, r, 'x') > 0 && over(o.a, r, 'y') > 0.25 * (o.a.y1 - o.a.y0))
        // Only a name with its title. A paragraph or a table must stay editable.
        if (next.some((o) => o.text.length > 80 || o.text.split('\n').length > 3 || inTable.has(made.get(o.t)))) return null
        for (const { a } of next) { r.x0 = Math.min(r.x0, a.x0); r.x1 = Math.max(r.x1, a.x1); r.y0 = Math.min(r.y0, a.y0); r.y1 = Math.max(r.y1, a.y1) }
        mine.push(...next)
        more = next.length > 0
      }
      if (!mine.length || mine.length > 5) return null
      const pad = page.width * 0.005
      const x = Math.max(0, Math.floor(r.x0 - pad)), y = Math.max(0, Math.floor(r.y0 - pad))
      const w = Math.min(page.width, Math.ceil(r.x1 + pad)) - x, h = Math.min(page.height, Math.ceil(r.y1 + pad)) - y
      mine.sort((a, b) => a.a.y0 - b.a.y0).forEach((o) => inPicture.add(o.t))
      for (const [l, rule] of drawn) { const a = areaOf(l.box_2d); if (a.x0 > x - pad && a.x1 < x + w + pad && a.y0 > y && a.y1 < y + h) rules.splice(rules.indexOf(rule), rules.includes(rule) ? 1 : 0) }
      return { x, y, w, h, words: mine.map((o) => o.text.replace(/\s+/g, ' ')).join(' ') }
    }
    for (const m of reply.images) {
      const b = logos.get(m)?.box || m.box_2d
      if (!Array.isArray(b) || b.length < 4) continue
      const pad = 6
      const at = [Math.min(b[0], b[2]) - pad, Math.min(b[1], b[3]) - pad, Math.max(b[0], b[2]) + pad, Math.max(b[1], b[3]) + pad].map((v) => Math.min(1000, Math.max(0, v)))
      const r = rect(at)
      const sw = ((at[3] - at[1]) / 1000) * scan.width
      const sh = ((at[2] - at[0]) / 1000) * scan.height
      if (sw < 8 || sh < 8) continue
      if (m.kind === 'signature' || m.kind === 'handwriting') {
        const others = reply.images.filter((o) => o !== m && o.box_2d?.length === 4).map((o) => o.box_2d)
        let { cut, x, y, lost } = cutPen(whitePaper, { x: (at[1] / 1000) * scan.width, y: (at[0] / 1000) * scan.height, w: sw, h: sh }, (x, y) => [...printed(scan, x, y), ...edge(scan, x, y)], others, m.kind)
        let words
        const both = m.kind === 'signature' && lost && withName({ x0: x, y0: y, x1: x + cut.width, y1: y + cut.height }, scan)
        if (both) {
          ({ x, y, words } = both)
          cut = newCanvas(both.w, both.h)
          cut.getContext('2d', { willReadFrequently: true }).drawImage(whitePaper, -x, -y)
          cleanPaper(cut, scan, true)
          trimCut(cut, x, y, [(y / scan.height) * 1000, (x / scan.width) * 1000, ((y + both.h) / scan.height) * 1000, ((x + both.w) / scan.width) * 1000], scan)
        }
        pictures.push({ id: id(), type: 'image', kind: m.kind, ...(words && { words }), x: map.x + (x / scan.width) * map.w, y: map.y + (y / scan.height) * map.h, w: (cut.width / scan.width) * map.w, h: (cut.height / scan.height) * map.h, blob: await toBlob(cut, 0.92) })
        continue
      }
      const cut = newCanvas(sw, sh)
      cut.getContext('2d').drawImage(m.kind === 'photo' ? scan : whitePaper, (at[1] / 1000) * scan.width, (at[0] / 1000) * scan.height, sw, sh, 0, 0, cut.width, cut.height)
      if (m.kind === 'stamp') cleanCut(cut, printed(scan, (at[1] / 1000) * scan.width, (at[0] / 1000) * scan.height), m.kind, scan)
      if (m.kind === 'logo') cleanPaper(cut, scan, false, tintAround(whitePaper, { x: (at[1] / 1000) * scan.width, y: (at[0] / 1000) * scan.height, w: sw, h: sh }))
      if (['logo', 'drawing'].includes(m.kind)) trimCut(cut, (at[1] / 1000) * scan.width, (at[0] / 1000) * scan.height, b, scan)
      const words = logos.get(m)?.texts.map((t) => plain(clean(t.text)).replace(/\s+/g, ' ')).join(' ')
      pictures.push({ id: id(), type: 'image', kind: m.kind, ...r, blob: await toBlob(cut, 0.92), ...(words && { words }) })
    }
  }

  const parts = { top: Number(reply.header_end) > 0 ? py(reply.header_end) : 0, bottom: Number(reply.footer_start) > 0 && Number(reply.footer_start) < 1000 ? py(reply.footer_start) : H }
  return { paper, W, H, map, model, checked: false, parts, tables, items: [...under, ...pictures, ...rules, ...texts.filter((t) => ![...inPicture].some((s) => made.get(s) === t))] }
}

function cleanCut(canvas, areas, kind, page) {
  const g = canvas.getContext('2d', { willReadFrequently: true })
  const { data, width, height } = g.getImageData(0, 0, canvas.width, canvas.height)
  const here = areas.filter((a) => a.x1 > 0 && a.y1 > 0 && a.x0 < width && a.y0 < height)
  if (cleanInk({ data, width, height, pageW: page.width, pageH: page.height }, here, kind) !== 'none') g.putImageData(new ImageData(data, width, height), 0, 0)
}

// One line of words in a box that is too high for it: the AI put printed lines together. The scan shows how many there are.
function splitTall(t, look) {
  if (/\n/.test(t.text)) return
  const words = t.text.trim().split(/\s+/)
  const wide = lineWidths(t)[0]
  if (!wide || t.box.h < 1.5 * Math.min((t.box.w / wide) * 0.9, 40)) return
  const at = look(t.box)
  if (!at) return
  const lines = linesIn(at.img)
  if (lines.length > 1 && lines.length < 5 && words.length >= lines.length && words.length <= 24) t.text = splitLike(words, lines, (s) => measure(plain(s), t.font, t.bold, t.italic)).join('\n')
  // The box was as high as its cell, the words are not.
  else if (lines.length === 1 && lines[0].y1 - lines[0].y0 > 5) { const l = lines[0]; t.box = { x: t.box.x + l.x0 / at.k, w: (l.x1 - l.x0 + 1) / at.k, y: t.box.y + l.y0 / at.v, h: (l.y1 - l.y0 + 1) / at.v } }
}

// Takes the colors of words and cells from the scan. The AI only guesses them.
function matchColors({ texts, under, grids, tables, reply, rect, look, scan, id }) {
  const pens = (reply.images || []).filter((m) => ['signature', 'handwriting', 'stamp'].includes(m.kind)).map((m) => rect(m.box_2d)).filter(Boolean)
  const read = texts.map((t) => {
    if (t.color === '#ffffff') return { parts: null }
    const at = look(t.box)
    if (!at) return { parts: null }
    const px = (r) => ({ x0: (r.x - t.box.x) * at.k, x1: (r.x + r.w - t.box.x) * at.k, y0: (r.y - t.box.y) * at.v, y1: (r.y + r.h - t.box.y) * at.v })
    return { parts: readInk(at.img, pens.map(px).filter((a) => a.x1 > 0 && a.y1 > 0 && a.x0 < at.img.width && a.y0 < at.img.height)) }
  })
  wordColors(read).forEach((c, i) => {
    if (c) texts[i].color = c
    else if (c === '' && !isGray(texts[i].color)) texts[i].color = '#000000'
  })

  const small = newCanvas(Math.min(400, scan.width), Math.min(560, scan.height))
  const g = small.getContext('2d', { willReadFrequently: true })
  g.drawImage(scan, 0, 0, small.width, small.height)
  const paper = paperColor(g.getImageData(0, 0, small.width, small.height))
  for (let i = under.length - 1; i >= 0; i--) {
    const b = under[i], at = b.fill && look(b, 0.1)
    if (!at) continue
    const real = areaColor(at.img, paper)
    if (real) b.fill = real.color
    else if (!isGray(b.fill)) { b.fill = null; if (!b.stroke) under.splice(i, 1) }
  }
  // Colored cells that the AI did not mention
  const pictures = (reply.images || []).map((m) => rect(m.box_2d)).filter(Boolean)
  grids.forEach((grid, n) => {
    for (const c of grid.cells) {
      const r = { x: c.x, y: c.y, w: c.r - c.x, h: c.b - c.y }, mx = c.x + r.w / 2, my = c.y + r.h / 2
      if (r.w < 8 || r.h < 6 || under.some((b) => b.fill && mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h)) continue
      if (pictures.some((p) => p.x < c.r && p.x + p.w > c.x && p.y < c.b && p.y + p.h > c.y)) continue
      const at = look(r, 0.12), real = at && areaColor(at.img, paper)
      if (real?.clear) under.push({ id: id(), type: 'box', ...r, fill: real.color, stroke: null, table: tables[n].id, at: `${c.row},${c.col}` })
    }
  })
}

// The color a photo left on the empty paper around a logo
function tintAround(page, box) {
  const m = Math.max(12, page.width * 0.03)
  const x = Math.max(0, Math.floor(box.x - m)), y = Math.max(0, Math.floor(box.y - m))
  const w = Math.min(page.width, Math.ceil(box.x + box.w + m)) - x, h = Math.min(page.height, Math.ceil(box.y + box.h + m)) - y
  const { data } = page.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h)
  return paperTint({ data, width: w, height: h, pageW: page.width }, (a, b) => a + x > box.x && a + x < box.x + box.w && b + y > box.y && b + y < box.y + box.h)
}

// tint: this is a logo, and what paperTint found around it. Its colors get a bit stronger.
function cleanPaper(canvas, page, faint, tint) {
  const g = canvas.getContext('2d', { willReadFrequently: true })
  const img = g.getImageData(0, 0, canvas.width, canvas.height)
  whiten({ data: img.data, width: img.width, height: img.height, pageW: page.width }, faint, tint)
  if (tint !== undefined) vivid(img)
  g.putImageData(img, 0, 0)
}

// How far the first line of a paragraph starts to the right, in points.
function indentIn(scan, t, lines, map) {
  const k = scan.width / map.w, v = scan.height / map.h
  const size = Math.min(t.size, t.box.h / (0.9 + (lines - 1) * 0.95))
  const step = (t.box.h - 0.88 * size) / (lines - 1)
  const x = Math.max(0, Math.round((t.box.x - map.x - size * 0.6) * k)), y = Math.max(0, Math.round((t.box.y - map.y) * v))
  const w = Math.min(scan.width - x, Math.round((t.box.w * 0.5 + size) * k)), h = Math.min(scan.height - y, Math.round(t.box.h * v))
  if (w < 8 || h < 8) return 0
  const img = scan.getContext('2d').getImageData(x, y, w, h)
  const rows = Array.from({ length: lines }, (_, i) => ({ y0: i * step * v, y1: (i * step + size * 0.68) * v }))
  return Math.round((measureIndent(img, rows, size * k) / k) * 10) / 10
}

// Cuts out a signature or handwriting, also the part that is outside the AI's box. box: in pixels of the page.
// lost: a part of the pen could not be told apart from the words it runs over.
function cutPen(page, box, printed, others, kind) {
  const m = Math.min(0.12 * page.width, Math.max(0.04 * page.width, 0.8 * Math.max(box.w, box.h)))
  const X = Math.max(0, Math.floor(box.x - m)), Y = Math.max(0, Math.floor(box.y - m))
  const W = Math.min(page.width, Math.ceil(box.x + box.w + m)) - X, H = Math.min(page.height, Math.ceil(box.y + box.h + m)) - Y
  const all = newCanvas(W, H), g = all.getContext('2d', { willReadFrequently: true })
  g.drawImage(page, -X, -Y)
  const size = { width: W, height: H, pageW: page.width, pageH: page.height }
  const real = { data: g.getImageData(0, 0, W, H).data, ...size }
  const inner = { x0: box.x - X, y0: box.y - Y, x1: box.x - X + box.w, y1: box.y - Y + box.h }
  const areas = printed(X, Y).filter((a) => a.x1 > 0 && a.y1 > 0 && a.x0 < W && a.y0 < H)
  whiten(real, penLevel(real, inner, areas) > 185)
  const blocked = others.map((b) => ({ x0: (Math.min(b[1], b[3]) / 1000) * page.width - X, x1: (Math.max(b[1], b[3]) / 1000) * page.width - X, y0: (Math.min(b[0], b[2]) / 1000) * page.height - Y, y1: (Math.max(b[0], b[2]) / 1000) * page.height - Y }))
  const follow = (work) => {
    const before = work.data.slice(), report = {}
    const r = tracePen(work, inner, areas, blocked)
    const w = r.x1 - r.x0, h = r.y1 - r.y0
    const part = (from, n) => { const out = new from.constructor(w * h * n); for (let y = 0; y < h; y++) out.set(from.subarray(((y + r.y0) * W + r.x0) * n, ((y + r.y0) * W + r.x1) * n), y * w * n); return out }
    const data = part(work.data, 4), done = part(real.data, 4)
    const here = areas.filter((a) => !a.frame).map((a) => ({ ...a, x0: a.x0 - r.x0, x1: a.x1 - r.x0, y0: a.y0 - r.y0, y1: a.y1 - r.y0 })).filter((a) => a.x1 > 0 && a.y1 > 0 && a.x0 < w && a.y0 < h)
    cleanInk({ ...size, data, width: w, height: h }, here, kind, r.sure && part(r.sure, 1), report)
    sameWipe(done, part(before, 4), data)
    return { r, w, h, done, lost: !!report.lost }
  }
  // A light pen is followed on a darker copy, any other pen on the scan as it was.
  const level = penLevel(real, inner, areas)
  let best
  for (const depth of [120, 150, 180]) {
    const dark = darker(real, level, depth)
    const got = follow(dark || { data: g.getImageData(0, 0, W, H).data, ...size })
    if (!best || !got.lost) best = got
    if (!dark || !got.lost) break
  }
  const { r, w, h, done, lost } = best
  const cut = newCanvas(w, h)
  cut.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(done, w, h), 0, 0)
  return { cut, x: X + r.x0, y: Y + r.y0, lost }
}
