// A format is a page whose words get replaced: { name, paper, W, H, items, tables }.
// Ready-made ones are built here. The user's own come from a scanned paper.
import { PAPERS } from '../prefs'
import { centered } from './fit'
import { plain } from './layout'

const FILLER = 'The words you wrote go here, in the same order\nand in your own language. Each paragraph gets\nits own space, and long ones simply take\nmore lines.'
// label = what belongs there, need = the user is asked when it is missing, many = may repeat, gap = space before it, self = space between repeats
const TEXT = { font: 'times', size: 12, lh: 17 }
export const STARTERS = {
  letter: {
    name: 'Letter',
    parts: [
      { ...TEXT, label: 'Sender name or address', text: 'Your name and address' },
      { ...TEXT, label: 'Date', need: true, text: 'Date', gap: 22 },
      { ...TEXT, label: 'Recipient name and address', text: 'Name of the person\nPosition or address', gap: 22 },
      { ...TEXT, label: 'Greeting', text: 'Dear Ma’am or Sir,', gap: 22 },
      { ...TEXT, label: 'Message', many: true, align: 'justify', text: FILLER, gap: 14, self: 10 },
      { ...TEXT, label: 'Closing words or thanks', text: 'Sincerely,', gap: 22 },
      { ...TEXT, label: 'Name', need: true, bold: true, text: 'Your name', gap: 42 },
    ],
  },
  excuse: {
    name: 'Excuse letter',
    parts: [
      { ...TEXT, label: 'Date', need: true, align: 'right', text: 'Date' },
      { ...TEXT, label: 'Teacher or person it is for', text: 'Name of the teacher,', gap: 30 },
      { ...TEXT, label: 'Reason', many: true, align: 'justify', text: FILLER, gap: 16, self: 10 },
      { ...TEXT, label: 'Closing words or thanks', text: 'Thank you.', gap: 20 },
      { ...TEXT, label: 'Name', need: true, text: 'Your name', gap: 46 },
    ],
  },
  report: {
    name: 'Report',
    parts: [
      { ...TEXT, font: 'arial', size: 18, lh: 23, bold: true, align: 'center', label: 'Title', need: true, text: 'Title of the report' },
      { ...TEXT, font: 'arial', size: 10.5, lh: 15, align: 'center', color: '#566076', label: 'Writer, class or date', text: 'Name and date', gap: 8 },
      { ...TEXT, font: 'arial', size: 13, lh: 17, bold: true, color: '#1f3a93', label: 'Heading', many: true, text: 'First heading', gap: 24 },
      { ...TEXT, font: 'arial', size: 11, lh: 16.5, align: 'justify', label: 'Paragraph', many: true, text: FILLER, gap: 8, self: 9 },
    ],
  },
  list: {
    name: 'List',
    parts: [
      { ...TEXT, font: 'arial', size: 17, lh: 22, bold: true, label: 'Title', need: true, text: 'Title of the list' },
      { ...TEXT, font: 'arial', lh: 17, bullet: true, label: 'List item', many: true, text: '• First thing\n• Second thing\n• Third thing\n• Fourth thing', gap: 18, self: 8 },
    ],
  },
  plain: {
    name: 'Plain',
    parts: [{ ...TEXT, font: 'arial', size: 11.5, label: 'Paragraph', many: true, text: `${FILLER}\n\n${FILLER}`, self: 10 }],
  },
}

export function starter(id, paper) {
  const { w: W, h: H } = PAPERS[paper]
  const s = STARTERS[id]
  let y = 72
  const items = s.parts.map(({ gap = 0, ...p }, i) => {
    y += gap
    const t = { id: `b${i + 1}`, type: 'text', align: 'left', color: '#000000', bold: false, italic: false, underline: false, unsure: [], x: 72, w: W - 144, ...p, base: y + p.size * 0.75 }
    y = t.base + (p.text.split('\n').length - 1) * p.lh + p.size * 0.22
    return t
  })
  return { id, name: s.name, starter: true, paper, W, H, map: { x: 0, y: 0, w: W, h: H }, tables: [], items }
}

// Signatures and stamps belong to one real paper, so they are never copied to another.
export const PERSONAL = ['signature', 'stamp', 'handwriting']
export const isPersonal = (it) => it.type === 'image' && PERSONAL.includes(it.kind)

export function toFormat(ai) {
  const { checked, model, ...page } = ai
  const items = ai.items.filter((it) => !isPersonal(it) && !(it.type === 'text' && !it.text.trim()))
  let n = 0
  const ids = new Map()
  const clean = items.map((it) => {
    const id = `b${++n}`
    ids.set(it.id, id)
    const { from, blank, room, ...rest } = centered(it, items, ai.W)
    return { ...rest, id }
  })
  return { ...page, items: clean, tables: ai.tables || [] }
}

const WORDS = { times: 'Times New Roman', cambria: 'Cambria', arial: 'Arial', calibri: 'Calibri', courier: 'Courier New' }
// What the app noticed, in a few words.
export function describe(f) {
  const texts = f.items.filter((t) => t.type === 'text')
  if (!texts.length) return []
  const free = texts.filter((t) => !t.cell)
  const much = {}
  for (const t of texts) much[t.font] = (much[t.font] || 0) + plain(t.text).length
  const font = Object.entries(much).sort((a, b) => b[1] - a[1])[0][0]
  return [
    WORDS[font],
    free.some((t) => t.align === 'center' && t.bold) ? 'bold centered title' : free.some((t) => t.align === 'center') && 'centered text',
    free.some((t) => t.align === 'justify') && 'even edges',
    free.some((t) => t.align === 'right') && 'text on the right',
    f.tables.length > 0 && (f.tables.length > 1 ? `${f.tables.length} tables` : 'table'),
    f.items.some((t) => t.type === 'image' && t.kind === 'logo') && 'logo',
    PAPERS[f.paper]?.name && `${PAPERS[f.paper].name} paper`,
  ].filter(Boolean)
}
