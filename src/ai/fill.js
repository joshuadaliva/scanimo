// Puts someone's own words into a format. The AI only says which words go where: every position is worked out here.
// blocks: [{ like, status: 'words' | 'keep' | 'missing', text, label, unsure }], like = the id of a text in the format
import { bottomOf, literal, margins, roomOf, rows as lineCount, textWidth, topOf, wrapped } from './fit'
import { plain } from './layout'

const BULLET = /^\s*([-–•*□■√]|\(?\w{1,3}[.)])\s/
const isText = (t) => t.type === 'text'

// ---- Did the AI keep to the words that were written? ----

export const words = (s) => plain(s).normalize('NFKC').replace(/[’‘`´]/g, "'").split(/\s+/).map((raw) => ({ raw, key: raw.toLowerCase().replace(/^[^\p{L}\p{N}₱$%]+|[^\p{L}\p{N}%]+$/gu, '') })).filter((w) => w.key)

// source = what was written. Gives { added: one list for each block, left: words that were not used }.
export function checkWords(source, blocks, sampleOf) {
  const have = new Map()
  const all = words(source)
  for (const w of all) have.set(w.key, (have.get(w.key) || 0) + 1)
  const known = new Set(have.keys())
  const use = (k) => { if ((have.get(k) || 0) > 0) { have.set(k, have.get(k) - 1); return true } return false }
  const added = blocks.map((b) => {
    if (b.status !== 'words') return []
    // "Date: January 5": the printed label belongs to the form.
    const label = /^([^:\n]{1,40}:)/.exec(plain(sampleOf(b.like)))?.[1]
    const free = words(label && plain(b.text).toLowerCase().startsWith(label.toLowerCase()) ? label : '').length
    return words(b.text).filter((w, i) => {
      if (use(w.key)) return false
      if (i < free || known.has(w.key)) return false // used twice, but it is still the writer's own word
      return !w.key.split(/[-/']/).every((p) => !p || known.has(p))
    }).map((w) => w.raw)
  })
  for (const b of blocks) if (b.status === 'keep') words(sampleOf(b.like)).forEach((w) => use(w.key))
  // What is left over, joined into pieces that were written together
  const left = []
  let last = -2
  for (let i = all.length - 1; i >= 0; i--) {
    if (!use(all[i].key)) continue
    if (last === i + 1) left[0] = `${all[i].raw} ${left[0]}`
    else left.unshift(all[i].raw)
    last = i
  }
  return { added, left }
}

// ---- The rows of a format ----

const overlap = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
const box = (list) => ({ top: Math.min(...list.map(topOf)), bottom: Math.max(...list.map(bottomOf)) })

function columnsOf(list) {
  const span = (t) => { const w = Math.max(textWidth(t), 1); const x = t.align === 'center' ? t.x + (t.w - w) / 2 : t.align === 'right' ? t.x + t.w - w : t.x; return [x, x + w] }
  const cols = []
  for (const t of [...list].sort((a, b) => span(a)[0] - span(b)[0])) {
    const [x, r] = span(t)
    const c = cols.at(-1)
    if (c && x < c.r - 2) { c.list.push(t); c.r = Math.max(c.r, r) } else cols.push({ r, list: [t] })
  }
  return cols.map((c) => c.list.sort((a, b) => topOf(a) - topOf(b)))
}

function rowsOf(format) {
  const tables = format.tables.map((t) => ({ table: t, items: [], top: t.ys[0], bottom: t.ys.at(-1) }))
  const out = [...tables]
  const loose = []
  for (const t of format.items.filter(isText)) {
    const cx = t.x + t.w / 2
    const cy = (topOf(t) + bottomOf(t)) / 2
    const home = tables.find(({ table: b }) => cx > b.xs[0] && cx < b.xs.at(-1) && cy > b.ys[0] && cy < b.ys.at(-1))
    if (home) home.items.push(t); else loose.push(t)
  }
  let row = null
  for (const t of loose.sort((a, b) => topOf(a) - topOf(b))) {
    const me = box([t])
    const inside = row && overlap(row, me) > 0.35 * Math.min(row.bottom - row.top, me.bottom - me.top)
    if (inside) { row.items.push(t); Object.assign(row, box(row.items)) } else out.push(row = { items: [t], ...me })
  }
  for (const r of out) r.columns = r.table ? [r.items] : columnsOf(r.items)
  return out.sort((a, b) => a.top - b.top)
}

// Space between two paragraphs that look like t.
function selfGap(t, rows) {
  if (t.self !== undefined) return t.self
  const like = (o) => o && o.items.length === 1 && !o.table && o.items[0].font === t.font && Math.abs(o.items[0].size - t.size) < 0.6 && !!o.items[0].bold === !!t.bold && o.items[0].align === t.align
  const pairs = rows.flatMap((r, i) => (like(r) && like(rows[i + 1]) && (Math.abs(r.items[0].x - rows[i + 1].items[0].x) < 30) ? [{ gap: rows[i + 1].top - r.bottom, mine: r.items[0] === t || rows[i + 1].items[0] === t }] : []))
  const best = (pairs.filter((p) => p.mine)[0] || pairs[0])?.gap
  return best === undefined ? t.size * 0.7 : Math.max(0, Math.min(best, t.size * 3))
}

// ---- Filling ----

function makeText(b, like, room) {
  const { label: _, need, many, bullet, self, ...look } = like
  const base = { ...look, from: b.status, label: b.label || like.label || '', unsure: [] }
  if (b.status === 'keep') return { ...base, unsure: like.unsure || [] }
  if (b.status === 'missing') {
    const w = Math.min(130, room.w)
    const x = like.align === 'center' ? room.x + (room.w - w) / 2 : like.align === 'right' ? room.x + room.w - w : like.x
    return { ...base, text: '', blank: base.label || 'Missing', x, w, room }
  }
  let text = b.text.replace(/[ \t]+/g, ' ').trim()
  if (bullet && !BULLET.test(`${text} `)) text = `• ${text}`
  const hard = text.includes('\n')
  let t = wrapped({ ...base, text, align: like.align === 'justify' && hard ? 'left' : like.align }, room.w)
  if (lineCount(like) < 2 && lineCount(t) > 1) t.lh = Math.max(like.lh, like.size * 1.25)
  if (like.align === 'center' || like.align === 'right') Object.assign(t, room)
  else if (lineCount(t) > 1) t.w = room.w
  else t.w = Math.max(textWidth(t), Math.min(like.w, room.w))
  const shown = plain(t.text)
  t.unsure = [...new Set((b.unsure || []).flatMap((w) => (shown.includes(w) ? [w] : w.split(/\s+/))))].filter((w) => w && shown.includes(w))
  return t
}

export function fillFormat(format, blocks) {
  let best = null
  // A little too long for one page: bring things closer together before using another page.
  for (const tight of [1, 0.82, 0.65]) {
    const pages = fillOnce(format, blocks, tight)
    best ||= pages
    if (pages.length === 1) return pages
  }
  return best
}

function fillOnce(format, blocks, tight) {
  const { W, H, items } = format
  const texts = new Map(items.filter(isText).map((t) => [t.id, t]))
  const rows = rowsOf(format)
  const rowOf = new Map(rows.flatMap((r) => r.items.map((t) => [t.id, r])))
  const rooms = new Map([...texts.values()].map((t) => [t.id, roomOf(t, items, W, H)]))
  const make = (b) => makeText(b, texts.get(b.like), rooms.get(b.like))

  let list = blocks.filter((b) => texts.has(b.like))
  // Every part used once, or many times in a row: then the order of the paper is the right order.
  const seen = []
  const again = list.some((b, i) => { const was = seen.includes(b.like) && list[i - 1].like !== b.like; seen.push(b.like); return was })
  const place = (b) => rows.indexOf(rowOf.get(b.like))
  if (!again) list = list.map((b, i) => [b, i]).sort((a, b) => place(a[0]) - place(b[0]) || a[1] - b[1]).map((x) => x[0])

  // Words at the very bottom of the paper, such as an address line, stay there on every page.
  const low = rows.findIndex((r, i) => i > 0 && !r.table && r.top >= H * 0.92 && r.top - rows[i - 1].bottom > 30)
  const feet = new Set(low > 0 ? rows.slice(low) : [])
  if (list.some((b) => feet.has(rowOf.get(b.like)) && b.status !== 'keep')) feet.clear() // a name or a date, not a printed address
  const footer = list.filter((b) => feet.has(rowOf.get(b.like))).map(make)
  list = list.filter((b) => !feet.has(rowOf.get(b.like)))

  // Units: things that sit side by side stay side by side.
  const units = []
  for (const b of list) {
    const row = rowOf.get(b.like)
    const tall = row.columns.some((c) => c.length > 1)
    const same = row.table ? units.find((u) => u.row === row) : units.at(-1)?.row === row && row.items.length > 1 && (tall || !units.at(-1).list.some((x) => x.like === b.like)) ? units.at(-1) : null
    if (same) same.list.push(b); else units.push({ row, list: [b] })
  }

  const lastBottom = Math.max(0, ...rows.filter((r) => !feet.has(r)).map((r) => r.bottom))
  const limit = footer.length ? Math.min(...footer.map(topOf)) - 10 : H - Math.max(28, Math.min(64, H - lastBottom))
  const pageTop = Math.max(margins(items, W, H).l, Math.min(rows[0]?.top ?? 56, 90)) // where a next page starts
  const pages = [[]]
  const moves = new Map() // row -> where it went: { page, top, bottom, endPage }
  const tables = []
  let y = 0

  const gapBefore = (prev, u) => {
    const i = rows.indexOf(u.row)
    const p = rows.indexOf(prev.row)
    let g
    if (i === p) g = selfGap(u.row.items[0], rows)
    else if (i > p) g = Math.max(-2, ...rows.slice(p + 1, i + 1).map((r, k) => r.top - rows[p + k].bottom)) // parts between them are left out: the biggest space stays, such as the one for a signature
    else g = i > 0 ? Math.min(u.row.top - rows[i - 1].bottom, 48) : u.row.items[0].lh
    return g > 6 ? Math.max(6, g * tight) : g
  }

  units.forEach((u, n) => {
    const { row } = u
    if (!n) {
      // The first rows were left out: start where the paper starts, unless a logo is up there.
      const above = items.some((it) => !isText(it) && it.type !== 'box' && (it.y ?? it.y1) < row.top)
      y = above ? row.top : rows[0].top
    } else y += gapBefore(units[n - 1], u)
    const made = arrange(u, y)
    const put = (list, from, to) => {
      pages.at(-1).push(...list)
      const was = moves.get(row)
      if (was) { was.bottom = to; was.endPage = pages.length - 1 } else moves.set(row, { page: pages.length - 1, top: from, bottom: to, endPage: pages.length - 1 })
    }
    if (made.bottom <= limit || (!pages.at(-1).length && !splits(made))) {
      put(made.items, y, made.bottom)
      if (made.table) tables.push({ ...made.table, page: pages.length - 1 })
      y = made.bottom
      return
    }
    if (!splits(made)) {
      pages.push([])
      y = pageTop
      const next = arrange(u, y)
      put(next.items, y, next.bottom)
      if (next.table) tables.push({ ...next.table, page: pages.length - 1 })
      y = next.bottom
      return
    }
    // One long paragraph: it goes on, on the next page.
    let rest = made.items[0]
    for (;;) {
      const all = rest.text.split('\n')
      let fit = Math.floor((limit - rest.base - rest.size * 0.22) / rest.lh) + 1
      if (fit >= all.length) { put([rest], topOf(rest), bottomOf(rest)); y = bottomOf(rest); return }
      if (all.length - fit < 2) fit = all.length - 2
      if (fit < 2 && pages.at(-1).length) fit = 0 // never one line alone
      fit = Math.max(pages.at(-1).length ? 0 : 1, fit)
      if (fit > 0) {
        const { head, tail } = cutAt(rest, fit)
        put([head], topOf(head), bottomOf(head))
        rest = tail
      }
      pages.push([])
      rest = { ...rest, base: pageTop + rest.size * 0.75 }
    }
  })

  function arrange(u, at) {
    const { row } = u
    if (row.table) {
      const dy = at - row.top
      const t = row.table
      const cells = u.list.map((b) => {
        const like = texts.get(b.like)
        const r = t.ys.findIndex((v, i) => (topOf(like) + bottomOf(like)) / 2 >= v && (topOf(like) + bottomOf(like)) / 2 < t.ys[i + 1])
        const c = t.xs.findIndex((v, i) => like.x + like.w / 2 >= v && like.x + like.w / 2 < t.xs[i + 1])
        const id = t.owner[r]?.[c]
        let end = r
        while (t.owner[end + 1]?.[c] === id) end++
        let start = r
        while (t.owner[start - 1]?.[c] === id) start--
        return { b, like, id, top: t.ys[start], h: t.ys[end + 1] - t.ys[start] }
      })
      const out = []
      for (const id of new Set(cells.map((c) => c.id))) {
        // Several words for one cell go under each other. Cells keep their size, so long words get smaller.
        const mine = cells.filter((c) => c.id === id)
        const all = [...new Set(mine.map((c) => c.like.id))].map((lid) => {
          const g = mine.filter((c) => c.like.id === lid)
          const first = g.find((c) => c.b.status === 'words')
          return first ? { ...first, b: { ...first.b, text: g.filter((c) => c.b.status === 'words').map((c) => c.b.text).join('\n'), unsure: g.flatMap((c) => c.b.unsure || []) } } : g[0]
        })
        for (const c of all) {
          let t2 = make(c.b)
          const roomH = Math.max(c.like.size, all.length > 1 ? bottomOf(c.like) - topOf(c.like) + 4 : c.h - 3)
          for (let k = 0.95; bottomOf(t2) - topOf(t2) > roomH && k > 0.45; k -= 0.05) {
            const small = { ...c.like, size: Math.max(4, Math.round(c.like.size * k * 4) / 4), lh: c.like.lh * k }
            t2 = makeText(c.b, small, rooms.get(c.like.id))
          }
          const h = bottomOf(t2) - topOf(t2)
          const oldH = bottomOf(c.like) - topOf(c.like)
          // One line stays on its line. More lines are kept inside the cell.
          const start = lineCount(t2) === lineCount(c.like) ? topOf(c.like) : Math.max(c.top + 1.5, Math.min(topOf(c.like) - (h - oldH) / 2, c.top + c.h - h - 1.5))
          out.push({ ...t2, base: start + dy + t2.size * 0.75 })
        }
      }
      return { items: out, bottom: row.bottom + dy, table: { ...t, ys: t.ys.map((v) => v + dy), dy } }
    }
    const out = []
    let bottom = at
    for (const col of row.columns) {
      let shift = at - row.top // how far this column has moved
      let prev = null
      for (const like of col) {
        const mine = u.list.filter((b) => b.like === like.id)
        if (!mine.length) { if (col.length > 1 && !prev) shift -= bottomOf(like) - topOf(like); continue }
        mine.forEach((b, i) => {
          const t = make(b)
          const from = i ? bottomOf(prev) + selfGap(like, rows) * tight : topOf(like) + shift
          const placed = { ...t, base: from + t.size * 0.75 }
          out.push(placed)
          prev = placed
        })
        shift = bottomOf(prev) - bottomOf(like)
      }
      if (prev) bottom = Math.max(bottom, bottomOf(prev))
    }
    return { items: out, bottom }
  }

  // ---- Lines, boxes and pictures move with the words next to them ----
  const byTable = new Map(tables.map((t) => [t.id, t]))
  const others = items.filter((it) => !isText(it))
  const under = pages.map(() => [])
  const span = (it) => (it.type === 'line' ? [Math.min(it.y1, it.y2), Math.max(it.y1, it.y2)] : [it.y, it.y + it.h])
  const near = (v) => {
    let win = null
    for (const r of rows) {
      const d = v >= r.top && v <= r.bottom ? 0 : Math.min(Math.abs(v - r.top), Math.abs(v - r.bottom))
      if (!win || d <= win.d) win = { r, d }
    }
    return win
  }
  const at = (r, v) => {
    const m = moves.get(r)
    return Math.abs(v - r.top) <= Math.abs(v - r.bottom) ? { page: m.page, dy: m.top - r.top } : { page: m.endPage, dy: m.bottom - r.bottom }
  }
  const shifted = (it, dy) => (it.type === 'line' ? { ...it, y1: it.y1 + dy, y2: it.y2 + dy } : { ...it, y: it.y + dy })
  for (const it of others) {
    const [a, b] = span(it)
    if (it.table) {
      const t = byTable.get(it.table)
      if (t) under[t.page].push(shifted(it, t.dy))
      continue
    }
    if (b - a > H * 0.5 || (it.type !== 'line' && it.w * it.h > W * H * 0.4)) { under.forEach((p) => p.push({ ...it })); continue }
    if (it.type === 'box') {
      const inside = rows.filter((r) => (r.top + r.bottom) / 2 > a && (r.top + r.bottom) / 2 < b)
      if (inside.length) {
        const used = inside.filter((r) => moves.has(r))
        if (!used.length) continue
        const first = moves.get(used[0])
        const last = moves.get(used.at(-1))
        const y0 = a + first.top - used[0].top
        const y1 = first.page === last.endPage ? b + last.bottom - used.at(-1).bottom : limit
        under[first.page].push({ ...it, y: y0, h: Math.max(4, y1 - y0) })
        continue
      }
    }
    const mid = (a + b) / 2
    const n = near(mid)
    if (!n) { under[0].push({ ...it }); continue }
    if (feet.has(n.r)) { under.forEach((p) => p.push({ ...it })); continue }
    if (moves.has(n.r)) { const m = at(n.r, mid); under[m.page].push(shifted(it, m.dy)); continue }
    if (it.type !== 'image' && n.d < 18 && mid < (n.r.top + n.r.bottom) / 2 + 1) continue // the line of a name that is not there
    const prev = rows.slice(0, rows.indexOf(n.r)).reverse().find((r) => moves.has(r))
    if (prev) { const m = moves.get(prev); under[m.endPage].push(shifted(it, m.bottom - (it.type === 'line' && n.d < 18 ? n.r : prev).bottom)) } else under[0].push({ ...it })
  }

  return pages.map((p, i) => {
    let n = 0
    const id = () => `i${++n}`
    const all = [...under[i], ...p, ...footer].map((it) => ({ ...it, id: id() }))
    return {
      paper: format.paper, W, H, map: format.map || { x: 0, y: 0, w: W, h: H }, checked: false,
      tables: tables.filter((t) => t.page === i).map(({ page, dy, ...t }) => t),
      items: [...all.filter((t) => !isText(t)), ...all.filter(isText)],
    }
  })
}

const splits = (m) => !m.table && m.items.length === 1 && m.items[0].from === 'words' && lineCount(m.items[0]) > 3

// Cuts a text after some lines. Styles that are still on go on in the second part.
function cutAt(t, n) {
  const all = t.text.split('\n')
  const head = all.slice(0, n).join('\n')
  let open = []
  for (const [, off, tag] of head.matchAll(/<(\/?)([biu])>/g)) open = off ? open.filter((x) => x !== tag) : [...open, tag]
  const h = { ...t, more: true, text: head + [...open].reverse().map((x) => `</${x}>`).join('') }
  const r = { ...t, text: open.map((x) => `<${x}>`).join('') + all.slice(n).join('\n') }
  for (const p of [h, r]) p.unsure = (t.unsure || []).filter((w) => plain(p.text).includes(w))
  return { head: h, tail: r }
}

// The answer to "What is the date?" goes into its place.
export function fillBlank(t, value) {
  const room = t.room || { x: t.x, w: t.w }
  const { blank, room: _, ...rest } = t
  const next = wrapped({ ...rest, text: literal(value.trim()), from: 'words' }, room.w)
  return { ...next, ...(t.align === 'center' || t.align === 'right' ? room : { w: lineCount(next) > 1 ? room.w : Math.max(textWidth(next), t.w) }) }
}

// Gemini's answer, made safe to use: only known blocks, only allowed states.
export function cleanBlocks(reply, format) {
  const texts = new Map(format.items.filter(isText).map((t) => [t.id, t]))
  const kept = new Set()
  const out = []
  for (const b of Array.isArray(reply?.blocks) ? reply.blocks : []) {
    const like = texts.get(b?.like)
    if (!like) continue
    let status = ['words', 'keep', 'missing'].includes(b.status) ? b.status : 'words'
    const text = literal(String(b.text ?? '').replace(/(?:\\r)?\\n/g, '\n').replace(/\r/g, '').replace(/\u00a0|\t/g, ' ')).trim()
    if (status === 'words' && !text) status = like.need ? 'missing' : ''
    if (status === 'keep' && format.starter) status = like.need ? 'missing' : '' // the words of a ready-made template are only examples
    if (!status || (status !== 'words' && kept.has(b.like))) continue
    if (status !== 'words') kept.add(b.like)
    out.push({ like: b.like, status, text: status === 'words' ? text : '', label: String(b.label || like.label || '').trim().slice(0, 30), unsure: (Array.isArray(b.unsure) ? b.unsure : []).map(String) })
  }
  // The same part cannot be both filled and missing.
  const filled = new Set(out.filter((b) => b.status === 'words').map((b) => b.like))
  const good = out.filter((b) => b.status === 'words' || !filled.has(b.like))
  // A part that is needed is always asked for, also when the AI forgot it.
  for (const t of texts.values()) if (t.need && !good.some((b) => b.like === t.id)) good.push({ like: t.id, status: 'missing', text: '', label: t.label, unsure: [] })
  return good
}

// What the AI is told about the format: no positions, only what each text is for.
export function outline(format) {
  return format.items.filter(isText).sort((a, b) => topOf(a) - topOf(b)).map((t) => ({
    id: t.id,
    ...(format.starter ? { label: t.label, needed: !!t.need, repeat: !!t.many } : { sample: plain(t.text).slice(0, 500) }),
    look: [`${t.size}pt`, t.bold && 'bold', t.italic && 'italic', t.align, t.cell && 'in a table', topOf(t) < format.H * 0.15 && 'top of the page', topOf(t) > format.H * 0.85 && 'bottom of the page'].filter(Boolean).join(', '),
  }))
}

// Gemini's answer becomes finished pages. source = the typed text, or empty when the words came from a photo.
export function buildFilled(reply, format, source = '', unsureBefore = []) {
  const blocks = cleanBlocks(reply, format)
  if (!blocks.some((b) => b.status === 'words')) return null
  const texts = new Map(format.items.filter(isText).map((t) => [t.id, t]))
  const note = source || String(reply.note || '').replace(/(?:\\r)?\\n/g, '\n') || blocks.map((b) => b.text).join('\n')
  const { added, left } = checkWords(note, blocks, (id) => texts.get(id)?.text || '')
  const doubt = [...(source ? [] : Array.isArray(reply.note_unsure) ? reply.note_unsure.map(String) : []), ...unsureBefore].map((w) => w.trim()).filter(Boolean)
  const has = (text, w) => ` ${text.replace(/\s+/g, ' ')} `.includes(w)
  blocks.forEach((b, i) => {
    if (b.status !== 'words') return
    b.unsure = [...new Set([...(source && !unsureBefore.length ? [] : b.unsure), ...doubt.filter((w) => has(plain(b.text), w)), ...added[i], ...(b.text.includes('[?]') ? ['[?]'] : [])])]
  })
  return {
    pages: fillFormat(format, blocks), note, left, unsure: doubt,
    kept: blocks.filter((b) => b.status === 'keep').map((b) => plain(texts.get(b.like).text).replace(/\s+/g, ' ')),
  }
}
