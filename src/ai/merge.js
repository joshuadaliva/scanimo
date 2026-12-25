// Make copies: one page, a list, one copy for each row. Made on the phone, without AI.
import { centered, replaceWords } from './fit'
import { isPersonal } from './formats'
import { plain } from './layout'

export const MAX_COPIES = 300

// Rows and columns from pasted text. Excel and Sheets put a tab between columns.
export function parseList(raw, fields = 1) {
  const text = String(raw || '').replace(/\r\n?/g, '\n')
  let rows
  if (text.includes('\t')) {
    rows = [[]]
    // A cell with a line break inside comes in quotes.
    const cell = /"((?:[^"]|"")*)"(?=\t|\n|$)|([^\t\n]*)/y
    let at = 0
    while (at <= text.length) {
      cell.lastIndex = at
      const m = cell.exec(text)
      rows.at(-1).push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2])
      at = cell.lastIndex
      if (at >= text.length) break
      if (text[at] === '\n') rows.push([])
      at++
    }
  } else {
    const lines = text.split('\n').filter((l) => l.trim())
    rows = lines.map((l) => [l])
    // Typed lists: "Ana Reyes, With Honors". Only when there is more than one thing to fill, because "Reyes, Ana" is one name.
    if (fields > 1) for (const by of ['|', ';', ',', / {2,}/]) {
      const cut = lines.map((l) => l.split(by))
      if (cut.filter((r) => r.length >= fields).length >= Math.max(1, lines.length * 0.6)) { rows = cut; break }
    }
  }
  rows = rows.map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim())).filter((r) => r.some(Boolean))
  const columns = Math.max(0, ...rows.map((r) => r.length))
  // Columns that are empty in every row only come from copying too much.
  const used = Array.from({ length: columns }, (_, i) => i).filter((i) => rows.some((r) => r[i]))
  return rows.map((r) => used.map((i) => r[i] || ''))
}

const HEAD = /^(no\.?|#|names?|full ?name|complete name|student( name)?|(first|last|middle|given) ?name|surname|pangalan|buong pangalan|awards?|gawad|section|grade( level)?|baitang|seksyon|date|petsa|position|title|school|address|tirahan|course|rank|score|amount|id( no\.?)?|lrn)$/i
export const hasHeading = (rows) => rows.length > 1 && rows[0].some((c) => HEAD.test(c)) && !rows[0].some((c) => /^\d+$/.test(c))
// The first column is only a count: 1, 2, 3
export const isCount = (rows, i) => rows.length > 1 && rows.every((r, n) => Number(r[i]) === Number(rows[0][i]) + n && /^\d+[.)]?$/.test(r[i]))

// The page to start from: no signatures or stamps, and handwriting only as a place to put words.
export function mergeBase(ai, fields = []) {
  const items = []
  const text = ai.items.filter((t) => t.type === 'text')
  for (const it of ai.items) {
    if (it.type === 'image' && it.kind === 'handwriting' && fields.some((f) => f.item === it.id)) items.push(typed(it, text))
    else if (!isPersonal(it)) items.push(it.type === 'text' ? { ...centered(it, ai.items, ai.W), unsure: [] } : it)
  }
  const { checked, ...page } = ai
  return { ...page, items }
}
export const hasSignature = (ai) => ai.items.some(isPersonal)

// Handwritten words get the look of the nearest printed words.
function typed(it, texts) {
  const mid = it.y + it.h / 2
  const near = [...texts].sort((a, b) => Math.abs(a.base - mid) - Math.abs(b.base - mid))[0]
  const size = Math.round(Math.min(48, Math.max(near?.size || 12, it.h * 0.5)) * 2) / 2
  return { id: it.id, type: 'text', text: 'Handwriting', font: near?.font || 'times', bold: false, italic: false, underline: false, align: 'center', color: '#000000', size, lh: size * 1.15, x: it.x, w: it.w, base: mid + size * 0.34, unsure: [] }
}

const isWord = (c) => !!c && /[\p{L}\p{N}]/u.test(c)
// Other places on the page with exactly these words. caps = printed there in capital letters.
export function alsoAt(items, field) {
  const want = field.sample.replace(/\s+/g, ' ').trim()
  if (want.length < 2) return []
  const find = want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')
  const out = []
  for (const t of items) {
    if (t.type !== 'text') continue
    const all = plain(t.text)
    for (const m of all.matchAll(new RegExp(find, 'giu'))) {
      const e = m.index + m[0].length
      if (isWord(all[m.index - 1]) || isWord(all[e])) continue
      if (t.id === field.item && m.index < field.e && e > field.s) continue
      const caps = m[0] !== want && m[0] === m[0].toLocaleUpperCase()
      if (m[0].replace(/\s+/g, ' ') !== want && !caps) continue
      out.push({ item: t.id, s: m.index, e, caps })
    }
  }
  return out
}

// fields: [{ item, s, e, sample, all }], values: one for each field. Gives { ai, notes }.
export function makeCopy(base, fields, values) {
  const by = new Map()
  const notes = []
  const add = (item, c) => by.set(item, [...(by.get(item) || []), c])
  fields.forEach((f, i) => {
    const value = (values[i] || '').trim()
    if (!value) notes.push(`${f.sample || 'A word'} is empty`)
    add(f.item, { s: f.s, e: f.e, value, name: f.sample })
    if (f.all) for (const p of alsoAt(base.items, f)) if (!fields.some((o) => o.item === p.item && o.s < p.e && o.e > p.s)) add(p.item, { ...p, value: p.caps ? value.toLocaleUpperCase() : value, name: f.sample })
  })
  const items = base.items.map((t) => {
    const changes = by.get(t.id)
    if (!changes) return t
    if (changes.every((c) => !c.value) && !plain(t.text).split('').some((c, i) => isWord(c) && !changes.some((x) => i >= x.s && i < x.e))) {
      return { ...t, text: '', blank: changes[0].name || 'Empty', unsure: [] } // nothing else is on this line
    }
    const { item, tight } = replaceWords(t, changes.map((c) => ({ ...c, value: c.value || '________' })), base.items, base.W, base.H)
    if (tight) notes.push(`“${changes.find((c) => c.value)?.value}” is long, so it is smaller`)
    return item
  })
  return { ai: { ...base, items, checked: true }, notes: [...new Set(notes)] }
}
