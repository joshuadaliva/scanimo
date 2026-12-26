// One layout for the screen, the JPG and the PDF, so all three look the same.
// Units are points. A text item: { x, w, base, lh, size, text, font, bold, italic, underline, align, color, cell, unsure, indent }
// base = baseline of the first line, lh = distance between lines, indent = how far the first line starts to the right.

export const FONTS = {
  times: { css: 'Scan Times', file: 'tinos', name: 'Tinos', like: 'Times New Roman' },
  cambria: { css: 'Scan Cambria', file: 'caladea', name: 'Caladea', like: 'Cambria' },
  arial: { css: 'Scan Arial', file: 'arimo', name: 'Arimo', like: 'Arial' },
  calibri: { css: 'Scan Calibri', file: 'carlito', name: 'Carlito', like: 'Calibri' },
  courier: { css: 'Scan Courier', file: 'cousine', name: 'Cousine', like: 'Courier New' },
}
export const styleFile = (font, bold, italic) => `/fonts/${FONTS[font].file}-${bold ? (italic ? 'bolditalic' : 'bold') : italic ? 'italic' : 'regular'}.ttf`

const fonts = typeof document === 'undefined' ? self.fonts : document.fonts // a worker has its own
// Register the fonts once. The browser only downloads the ones a page uses.
for (const [id, f] of Object.entries(FONTS)) {
  for (const b of [false, true]) for (const i of [false, true]) {
    fonts.add(new FontFace(f.css, `url(${styleFile(id, b, i)})`, { weight: b ? '700' : '400', style: i ? 'italic' : 'normal' }))
  }
}
const cssFont = (font, bold, italic, px) => `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${px}px "${FONTS[font].css}", "Scan Arial"`

export async function loadFonts(items) {
  const need = new Set()
  for (const t of items) {
    if (t.type !== 'text') continue
    const mixed = /<[biu]>/.test(t.text)
    for (const b of mixed ? [false, true] : [t.bold]) for (const i of mixed ? [false, true] : [t.italic]) need.add(cssFont(t.font, b, i, 20))
  }
  await Promise.all([...need].map((f) => fonts.load(f, 'Aa')))
}

const pen = (typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')).getContext('2d')
export function measure(text, font, bold, italic) {
  pen.font = cssFont(font, bold, italic, 100)
  return pen.measureText(text).width / 100
}

// "<b>Name:</b> Ana" becomes styled pieces, line by line.
export function parse(item) {
  let bold = 0, italic = 0, underline = 0
  return item.text.split('\n').map((line) => {
    const out = []
    for (const bit of line.split(/(<\/?[biu]>)/)) {
      const tag = /^<(\/?)([biu])>$/.exec(bit)
      if (tag) {
        const on = tag[1] ? 0 : 1
        if (tag[2] === 'b') bold = on
        else if (tag[2] === 'i') italic = on
        else underline = on
      } else if (bit) out.push({ t: bit, bold: item.bold || !!bold, italic: item.italic || !!italic, underline: item.underline || !!underline })
    }
    return out
  })
}
// The other way round: { text, bold, italic, underline } from styled pieces.
// A style that every word has belongs to the whole text, the rest goes in as codes.
export function fold(lines) {
  const words = lines.flat().filter((r) => r.t.trim())
  const whole = {}
  for (const k of ['bold', 'italic', 'underline']) whole[k] = words.length > 0 && words.every((r) => r[k])
  const text = lines.map((l) => {
    const joined = []
    for (const r of l) {
      const s = { b: r.bold && !whole.bold, i: r.italic && !whole.italic, u: r.underline && !whole.underline }
      const last = joined.at(-1)
      if (last && last.b === s.b && last.i === s.i && last.u === s.u) last.t += r.t
      else joined.push({ t: r.t, ...s })
    }
    return joined.map((r) => ['u', 'i', 'b'].reduce((t, k) => (r[k] ? `<${k}>${t}</${k}>` : t), r.t)).join('')
  }).join('\n')
  return { text, ...whole }
}
export const plain = (text) => text.replace(/<\/?[biu]>/g, '')
export const lineWidths = (item) => parse(item).map((l) => l.reduce((n, r) => n + measure(r.t, item.font, r.bold, r.italic), 0))

export const indentOf = (item) => (item.align === 'left' || item.align === 'justify' ? item.indent || 0 : 0)

export function layout(item) {
  const lines = parse(item)
  const out = []
  lines.forEach((runs, i) => {
    const y = item.base + i * item.lh
    const wide = runs.reduce((n, r) => n + measure(r.t, item.font, r.bold, r.italic), 0) * item.size
    const inset = i ? 0 : indentOf(item)
    const room = item.w - inset
    const gaps = runs.reduce((n, r) => n + r.t.split(' ').length - 1, 0)
    // Stretch the spaces of a justified line, except the last one.
    const stretch = item.align === 'justify' && i < lines.length - 1 && gaps && wide > room * 0.75 ? (room - wide) / gaps : 0
    let x = item.x + inset
    if (item.align === 'center') x += (item.w - wide) / 2
    if (item.align === 'right') x += item.w - wide
    for (const r of runs) {
      const bits = stretch ? r.t.match(/[^ ]* |[^ ]+$/g) : [r.t]
      for (const t of bits) {
        const w = measure(t, item.font, r.bold, r.italic) * item.size + (t.endsWith(' ') ? stretch : 0)
        out.push({ ...r, t, x, y, w })
        x += w
      }
    }
  })
  return out
}

// Yellow marks behind words the AI was not sure about.
export function unsureMarks(item) {
  if (!item.unsure?.length) return []
  const segs = layout(item)
  const marks = []
  for (const word of item.unsure) {
    for (const s of segs) {
      const at = s.t.indexOf(word)
      if (at < 0) continue
      const x = s.x + measure(s.t.slice(0, at), item.font, s.bold, s.italic) * item.size
      marks.push({ x: x - 1.5, y: s.y - item.size * 0.82, w: measure(word, item.font, s.bold, s.italic) * item.size + 3, h: item.size * 1.12 })
      break
    }
  }
  return marks
}

// The area an item covers, for tapping and selecting.
export function bounds(item) {
  if (item.type === 'line') return { x: Math.min(item.x1, item.x2) - 3, y: Math.min(item.y1, item.y2) - 3, w: Math.abs(item.x2 - item.x1) + 6, h: Math.abs(item.y2 - item.y1) + 6 }
  if (item.type !== 'text') return { x: item.x, y: item.y, w: item.w, h: item.h }
  const segs = layout(item)
  const x = segs.length ? Math.min(...segs.map((s) => s.x)) : item.x
  const r = segs.length ? Math.max(...segs.map((s) => s.x + s.w)) : item.x + 40
  const n = item.text.split('\n').length
  return { x: x - 3, y: item.base - item.size * 0.88, w: r - x + 6, h: (n - 1) * item.lh + item.size * 1.16 }
}

// For search: the text, and the words that are part of a logo's picture.
export const allText = (items) => items.filter((t) => t.type === 'text' || t.words).map((t) => (t.words || plain(t.text)).replace(/\s+/g, ' ')).join('\n')
