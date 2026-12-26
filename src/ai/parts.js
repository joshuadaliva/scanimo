// Which things on an AI page belong in Word's own header and footer.
// ai.parts = { top, bottom, fixed }: where the header ends and the footer starts, in points. Without fixed, top is only what
// the AI said and the header is looked for here. fixed = seen or set by the user in the editor: then the line is final.
import { inkBottom, inkTop } from './fit'

const LOW = 0.36 // a header does not go further down than this part of the page
const LOWEST = 0.5 // unless the user wants it
const PEN = ['signature', 'handwriting']
// These can lie over a header without being a part of it. They keep their place on the page.
const LAID_ON = [...PEN, 'photo', 'stamp']

const extent = (i) => (i.type === 'text' ? [inkTop(i), inkBottom(i)] : i.type === 'line' ? [Math.min(i.y1, i.y2), Math.max(i.y1, i.y2)] : [i.y, i.y + i.h])
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]
// Everything that is not in a table. A frame around the whole page does not count.
const loose = ({ H, items }) => items.filter((i) => !i.table && !(i.type === 'box' && i.h > H * 0.6)).map((i) => {
  const [y0, y1] = extent(i)
  return { i, y0, y1, mid: (y0 + y1) / 2, text: i.type === 'text', size: i.size }
})
const firstTable = ({ tables = [] }) => Math.min(Infinity, ...tables.map((t) => t.ys[0]))
// Where the line under a header goes: close to it, but never on what comes next
const lineUnder = (edge, next) => edge + Math.min(8, Math.max(0.5, (next - edge) / 2))

// Gives { header, footer, top }: two sets of items, and the line under the header (0 = none). An empty set = everything stays in the page.
export function pageParts(ai) {
  const { header, top } = ai.parts?.fixed ? fixedHeader(ai) : findHeader(ai)
  return { header, top, footer: findFooter(ai) }
}

const NONE = () => ({ header: new Set(), top: 0 })
function fixedHeader(ai) {
  const { top } = ai.parts
  const header = new Set(top > 0 ? loose(ai).filter((a) => a.mid < top).map((a) => a.i) : [])
  return header.size ? { header, top } : NONE()
}

// The AI's own line can be a bit off or missing, so the page is looked at too: logos at the top, the lines beside
// them, and the empty space before the title.
function findHeader(ai) {
  const { W, H, tables = [], parts } = ai
  const all = loose(ai), said = parts?.top > 0 ? parts.top : 0
  const mine = all.filter((a) => a.i.type !== 'box' && !LAID_ON.includes(a.i.kind)).sort((a, b) => a.y0 - b.y0)
  const logos = mine.filter((a) => a.i.kind === 'logo' || (a.i.kind === 'drawing' && a.i.h > H * 0.03)).filter((a) => a.y0 < H * 0.2 && a.y1 < H * LOW)
  const own = (logos.length && besideLogos(mine, logos, said, W)) || (said && nearLine(mine, said, H))
  if (!own) return NONE()

  const rest = mine.filter((a) => !own.includes(a)), words = own.filter((a) => a.text)
  if (!words.length || words.some((a) => a.i.text.split('\n').length > 5 || a.i.text.length > 260)) return NONE() // a paragraph is no header
  if (!tables.length && !rest.some((a) => a.text)) return NONE() // the whole page
  const table = firstTable(ai), edge = Math.max(...own.map((a) => a.y1))
  if (edge > H * LOW || edge > table + 3) return NONE()
  // A colored bar or a frame with these words in it needs a table of its own.
  const inside = (b, { i, mid }) => mid > b.y && mid < b.y + b.h && i.x < b.x + b.w && i.x + i.w > b.x
  if (all.some((a) => a.i.type === 'box' && words.some((w) => inside(a.i, w)))) return NONE()
  // Only a logo may reach down beside the words of the page itself.
  const low = Math.max(...own.filter((a) => a.i.type !== 'image').map((a) => a.y1))
  const next = Math.min(table, ...rest.map((a) => a.y0))
  if (next < low - 3) return NONE()
  return { header: new Set(own.map((a) => a.i)), top: lineUnder(next < edge ? low : edge, next) }
}

function besideLogos(mine, logos, said, W) {
  const band = { ...logos[0] }
  for (const l of logos) if (l.y0 < band.y1) band.y1 = Math.max(band.y1, l.y1)
  let own = mine.filter((a) => a.mid < band.y1)
  // Words the AI kept out of the header, in bigger letters or after a space: a title next to a tall logo
  if (said) {
    const words = own.filter((a) => a.text), above = words.filter((a) => a.mid < said)
    const title = above.length && words.find((a) => a.y0 > said - 2 && (a.size > 1.15 * middle(above.map((b) => b.size)) || a.y0 - Math.max(...words.filter((b) => b.mid < a.mid).map((b) => b.y1)) > 1.2 * a.size))
    if (title) return own.filter((a) => !a.text || a.mid < title.y0)
  }
  let words = own.filter((a) => a.text)
  if (!words.length) {
    // The name under a logo in the middle
    const under = mine.find((a) => a.text)
    if (!under || under.y0 - band.y1 > 1.2 * under.size || Math.abs(under.i.x + under.i.w / 2 - logos[0].i.x - logos[0].i.w / 2) > W * 0.1) return null
    own = [...own, under]
    words = [under]
  }
  const size = middle(words.map((a) => a.size)), at = middle(words.map((a) => a.i.x + a.i.w / 2))
  // More lines of the same block under the logos, up to a line across the page
  for (const a of mine) {
    if (own.includes(a)) continue
    const edge = Math.max(...own.map((b) => b.y1)), gap = a.y0 - edge
    if (a.i.type === 'line') {
      if (Math.abs(a.i.x2 - a.i.x1) > W * 0.3 && gap < 16) own = [...own, a]
      break
    }
    const agreed = said > a.mid // the AI says so too
    if (!a.text || (said && !agreed && said > edge - 2) || a.size > size * 1.15 || gap > a.size * (agreed ? 1.6 : 0.6) || Math.abs(a.i.x + a.i.w / 2 - at) > W * 0.1) break
    own = [...own, a]
  }
  return own
}

// No logo: only the AI can tell. Its line goes to the biggest empty space close by.
function nearLine(mine, said, H) {
  let best = null
  for (const { edge, next } of spaces(mine)) {
    const off = said < edge ? edge - said : said > next ? said - next : 0
    const score = Math.min(40, next - edge) - 0.7 * off
    if (off < H * 0.035 && (!best || score > best.score)) best = { edge, score }
  }
  return best && mine.filter((a) => a.mid <= best.edge)
}
// The empty spaces across the page: { edge, next } = where the things above end and the next ones start
function spaces(list) {
  const out = []
  let edge = null
  for (const a of [...list].sort((p, q) => p.y0 - q.y0)) {
    if (edge !== null && a.y0 > edge - 1) out.push({ edge, next: Math.max(edge, a.y0) })
    edge = Math.max(edge ?? -Infinity, a.y1)
  }
  return out
}

// For the editor. All places where the line under a header can be, so that it never cuts through something.
export function headerStops(ai) {
  const table = firstTable(ai), list = loose(ai).filter((a) => a.y0 < table - 1)
  if (!list.length) return []
  const end = Math.max(...list.map((a) => a.y1))
  return [...spaces(list), { edge: end, next: Math.max(end, Math.min(table, end + 40)) }].filter((s) => s.edge < ai.H * LOWEST && s.edge < table + 3).map((s) => lineUnder(s.edge, s.next))
}
export const nearestStop = (stops, y) => stops.reduce((best, s) => (best === null || Math.abs(s - y) < Math.abs(best - y) ? s : best), null)
// Where a header that the user adds starts out: where one looks likely, else at the first real space.
export function firstStop(ai) {
  const found = findHeader(ai).top, stops = headerStops(ai)
  if (found) return found
  const list = loose(ai), open = spaces(list).find((s) => s.next - s.edge > 9)
  return stops.length ? nearestStop(stops, open ? lineUnder(open.edge, open.next) : 0) : 0
}

function findFooter(ai) {
  const { H, items, tables = [], parts } = ai, none = new Set()
  if (!(parts?.bottom < H)) return none
  const all = loose({ H, items })
  const mine = all.filter((a) => a.mid > parts.bottom && !PEN.includes(a.i.kind)), rest = all.filter((a) => !mine.includes(a))
  if (!mine.some(({ i, text }) => text || i.kind === 'logo')) return none
  if (!tables.length && !rest.some((a) => a.text)) return none // the whole page
  // A colored bar with words in it needs a table of its own, a photo is not a footer.
  if (mine.some(({ i }) => i.type === 'box' || i.kind === 'photo')) return none
  const edge = Math.min(...mine.map((a) => a.y0))
  if (edge < H * 0.72) return none
  // The name under a signature is no footer.
  if (rest.some((a) => a.i.kind === 'signature' && a.y1 > edge - 30)) return none
  // Nothing of the page itself may stand beside it.
  if (!rest.every((a) => a.y1 <= edge + 3) || !tables.every((t) => t.ys.at(-1) <= edge + 3)) return none
  return new Set(mine.map((a) => a.i))
}
