// Which things on an AI page belong in Word's own header and footer.
// ai.parts = { top, bottom }: where the AI saw the header end and the footer start, in points.
// It is checked again for every export, because words can be moved, added or removed in the editor.
import { inkBottom, inkTop } from './fit'

const extent = (i) => (i.type === 'text' ? [inkTop(i), inkBottom(i)] : i.type === 'line' ? [Math.min(i.y1, i.y2), Math.max(i.y1, i.y2)] : [i.y, i.y + i.h])
const PEN = ['signature', 'handwriting']

// Gives { header, footer }: sets of items. An empty set = everything stays in the page.
export function pageParts({ H, items, tables = [], parts }) {
  const none = { header: new Set(), footer: new Set() }
  if (!parts) return none
  // A frame around the whole page does not belong to either.
  const all = items.filter((i) => !i.table && !(i.type === 'box' && i.h > H * 0.6)).map((i) => { const [y0, y1] = extent(i); return { i, y0, y1, mid: (y0 + y1) / 2 } })
  const grids = tables.map((t) => [t.ys[0], t.ys.at(-1)])
  const pick = (inside, limit, foot) => {
    const mine = all.filter((a) => inside(a) && !PEN.includes(a.i.kind)), rest = all.filter((a) => !mine.includes(a))
    if (!mine.some(({ i }) => i.type === 'text' || i.kind === 'logo')) return new Set()
    if (!grids.length && !rest.some(({ i }) => i.type === 'text')) return new Set() // the whole page
    // A colored bar with words in it needs a table of its own, a photo is not a header.
    if (mine.some(({ i }) => i.type === 'box' || i.kind === 'photo')) return new Set()
    const edge = foot ? Math.min(...mine.map((a) => a.y0)) : Math.max(...mine.map((a) => a.y1))
    if (foot ? edge < limit : edge > limit) return new Set()
    // The name under a signature is no footer.
    if (foot && rest.some((a) => a.i.kind === 'signature' && a.y1 > edge - 30)) return new Set()
    // Nothing of the page itself may stand beside it.
    const clear = (y0, y1) => (foot ? y1 <= edge + 3 : y0 >= edge - 3)
    if (!rest.every((a) => clear(a.y0, a.y1)) || !grids.every(([a, b]) => clear(a, b))) return new Set()
    return new Set(mine.map((a) => a.i))
  }
  return {
    header: parts.top > 0 ? pick((a) => a.mid < parts.top, H * 0.36, false) : none.header,
    footer: parts.bottom < H ? pick((a) => a.mid > parts.bottom, H * 0.72, true) : none.footer,
  }
}
