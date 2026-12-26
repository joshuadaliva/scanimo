// AI pages as a Word file: real paragraphs and tables, placed where they are on the paper.
import { newCanvas, readPhoto } from '../cv'
import { makeZip } from '../zip'
import { pageParts } from './parts'
import { FONTS, indentOf, lineWidths, loadFonts, measure, parse, plain } from './layout'

const tw = (pt) => Math.round(pt * 20) // twips
const emu = (pt) => Math.round(pt * 12700)
const esc = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const hex = (c) => c.slice(1).toUpperCase()

const run = (r, t) => {
  const f = FONTS[t.font].like
  return `<w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>${r.bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}<w:color w:val="${hex(t.color)}"/><w:sz w:val="${Math.round(t.size * 2)}"/><w:szCs w:val="${Math.round(t.size * 2)}"/>${r.underline ? '<w:u w:val="single"/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(r.t)}</w:t></w:r>`
}
const runs = (line, t) => line.map((r) => run(r, t)).join('')
const para = ({ before = 0, line, tabs = '', left = 0, first = 0, right = 0, jc = 'left', inner = '' }) =>
  `<w:p><w:pPr>${tabs && `<w:tabs>${tabs}</w:tabs>`}<w:spacing w:before="${tw(before)}" w:after="0" w:line="${Math.max(20, tw(line))}" w:lineRule="exact"/><w:ind w:left="${tw(left)}" w:right="${tw(right)}"${first ? ` w:firstLine="${tw(first)}"` : ''}/><w:jc w:val="${jc}"/></w:pPr>${inner}</w:p>`
const gap = (h, extra = '') => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(20, tw(h))}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>${extra}</w:pPr></w:p>`

// Holds the pictures and lines that float on the page.
const tiny = (floats) => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${floats}</w:p>`

const rows = (t) => t.text.split('\n').length
const top = (t) => t.base - t.size * 0.75
const bottom = (t) => t.base + (rows(t) - 1) * t.lh + t.size * 0.22
// Word puts the baseline at 80% of a line with an exact height.
const lineTop = (base, lh) => base - lh * 0.8

// Joins the printed lines of a paragraph, so Word wraps them by itself. A phone often has no Arial and uses
// a wider font: with fixed line ends, every line would then spill a word or two onto a line of its own.
// Gives paragraphs: { runs, n = printed lines, wide = room it needs, at size 1 }
const MARK = /^\s*([-–•*□■√]|\(?\w{1,3}[.)])\s?/
function paragraphs(t) {
  const lines = parse(t)
  const words = plain(t.text).split('\n')
  const widths = lineWidths(t)
  widths[0] += indentOf(t) / t.size
  // The printed width. A line that got longer by editing does not count.
  const widest = Math.min(Math.max(...widths), (t.w / t.size) * 1.04)
  const full = widths.filter((w, i) => w > widest * 0.88 && words[i].length > 30).length
  const out = []
  lines.forEach((runs, i) => {
    const p = out.at(-1)
    const last = words[i - 1]
    // The width at which this line's first word would have fit on the line before.
    const fits = i && widths[i - 1] + measure(` ${words[i].trim().split(' ')[0]}`, t.font, t.bold, t.italic)
    const joined = i && (t.align === 'left' || t.align === 'justify') && last.trim() && words[i].trim() && !MARK.test(words[i])
      && ((fits > widest && (/^\s*\p{Ll}/u.test(words[i]) || last.length > 45 || full > 1))
        // A line that got shorter by editing: the sentence still goes on.
        || (full > 1 && last.length > 30 && /[\p{L}\p{N},]$/u.test(last) && /^\s*\p{Ll}/u.test(words[i])))
    if (!joined) return out.push({ runs: [...runs], n: 1, wide: widths[i], room: Infinity })
    if (!/\p{L}-$/u.test(last)) p.runs.push({ ...p.runs.at(-1), t: ' ' })
    p.runs.push(...runs)
    p.n++
    p.wide = p.tight = widest
    p.room = Math.min(p.room, Math.max(fits, widest))
  })
  // A little extra width, but not so much that the lines would break in other places.
  return out.map((p) => ({ ...p, wide: p.n > 1 ? Math.min(p.wide * 1.06, p.wide + (p.room - p.wide) * 0.8) : p.wide }))
}

// Things that sit side by side end up in one group.
function groups(items, topOf, bottomOf) {
  const out = []
  for (const t of [...items].sort((a, b) => topOf(a) - topOf(b))) {
    const g = out.at(-1)
    if (g && topOf(t) < g.bottom - 0.35 * (t.size || 4)) { g.list.push(t); g.bottom = Math.max(g.bottom, bottomOf(t)) } else out.push({ list: [t], bottom: bottomOf(t) })
  }
  return out.map((g) => g.list)
}

// Splits a group into columns that do not touch, or gives null.
function columns(list) {
  const cols = []
  for (const t of [...list].sort((a, b) => a.x - b.x)) {
    const c = cols.at(-1)
    if (c && t.x < c.r) { c.items.push(t); c.r = Math.max(c.r, t.x + t.w) } else cols.push({ x: t.x, r: t.x + t.w, items: [t] })
  }
  return cols.length > 1 ? cols : null
}

// Real columns: an invisible table keeps each side editable. cells: { w, xml }
const beside = (area, cells) => `<w:tbl><w:tblPr><w:tblW w:w="${tw(area.w)}" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/>${NOPAD}</w:tblPr><w:tblGrid>${cells.map((c) => `<w:gridCol w:w="${tw(c.w)}"/>`).join('')}</w:tblGrid><w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${tw(c.w)}" w:type="dxa"/></w:tcPr>${c.xml}</w:tc>`).join('')}</w:tr></w:tbl>${gap(1)}`
const edgesOf = (cols, area) => [area.x, ...cols.slice(1).map((c, i) => (cols[i].r + c.x) / 2), area.x + area.w]

// Writes texts from top to bottom in an area. y = where the area's last content ended.
// area.spare = free paper to the right of it, for lines that turn out wider in another font.
function flow(items, area, y) {
  let xml = ''
  const end = area.x + area.w
  const spill = (wide) => -Math.min(area.spare || 0, wide * 0.15)
  for (const list of groups(items, top, bottom)) {
    if (list.length === 1) {
      const t = list[0]
      const at = lineTop(t.base, t.lh)
      const before = Math.max(0, at - y)
      const all = Math.max(...lineWidths(t)) * t.size
      paragraphs(t).forEach((p, i) => {
        const wide = p.wide * t.size
        let left = 0
        let right = 0
        if (t.align === 'center') {
          const c = t.x + t.w / 2
          const half = Math.min(c - area.x, end - c)
          // Too close to one side to have room: let it start at its place instead.
          if (half * 2 < all) { left = c - wide / 2 - area.x; right = spill(wide) } else { left = c - half - area.x; right = end - c - half }
        } else if (t.align === 'right') right = Math.max(0, end - (t.x + t.w))
        else {
          left = t.x - area.x
          right = p.n > 1 ? Math.max(-(area.spare || 0), end - (t.x + (t.align === 'justify' ? Math.max(p.tight * 1.004, Math.min(t.w / t.size, p.tight + (p.room - p.tight) * 0.3)) * t.size : wide))) : spill(wide)
        }
        xml += para({ before: i ? 0 : before, line: t.lh, left: Math.max(0, left), first: i ? 0 : indentOf(t), right, jc: t.align === 'justify' ? 'both' : t.align, inner: runs(p.runs, t) })
        y += p.n * t.lh
      })
      y += before
      continue
    }
    const cols = columns(list)
    if (cols && list.some((t) => rows(t) > 2)) {
      const y0 = Math.min(...list.map((t) => lineTop(t.base, t.lh)))
      xml += gap(Math.max(1, y0 - y))
      y = Math.max(y + 1, y0)
      const edges = edgesOf(cols, area)
      const cells = cols.map((c, i) => ({ w: edges[i + 1] - edges[i], ...flow(c.items, { x: edges[i], w: edges[i + 1] - edges[i] }, y) }))
      xml += beside(area, cells)
      y = Math.max(...cells.map((c) => c.y)) + 1
      continue
    }
    // Short texts side by side: one line each, placed with tabs.
    const bits = list.flatMap((t) => {
      const widths = lineWidths(t)
      return parse(t).map((l, i) => {
        const wide = widths[i] * t.size
        const x = t.align === 'center' ? t.x + (t.w - wide) / 2 : t.align === 'right' ? t.x + t.w - wide : t.x + (i ? 0 : indentOf(t))
        return { x, r: x + wide, y: t.base + i * t.lh, size: t.size, align: t.align, xml: runs(l, t) }
      })
    }).sort((a, b) => a.y - b.y)
    for (let i = 0; i < bits.length;) {
      let j = i + 1
      while (j < bits.length && bits[j].y - bits[i].y < 0.4 * Math.min(bits[i].size, bits[j].size)) j++
      const line = bits.slice(i, j).sort((a, b) => a.x - b.x)
      const lh = Math.max(...line.map((b) => b.size)) * 1.15
      const at = lineTop(line.reduce((n, b) => n + b.y, 0) / line.length, lh)
      const before = Math.max(0, at - y)
      let tabs = ''
      let inner = ''
      line.forEach((b, k) => {
        if (k && b.x > line[k - 1].r + 1) {
          const [kind, pos] = b.align === 'right' ? ['right', b.r] : b.align === 'center' ? ['center', (b.x + b.r) / 2] : ['left', b.x]
          tabs += `<w:tab w:val="${kind}" w:pos="${tw(pos - area.x)}"/>`
          inner += '<w:r><w:tab/></w:r>'
        } else if (k) inner += '<w:r><w:t xml:space="preserve"> </w:t></w:r>'
        inner += b.xml
      })
      xml += para({ before, line: lh, tabs, left: Math.max(0, line[0].x - area.x), right: spill(area.w), inner })
      y += before + lh
      i = j
    }
  }
  return { xml, y }
}

const NOPAD = '<w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>'

// Texts and colored boxes beside a table become extra columns of it, so they stay in line with its rows.
// side: { x, y, w, h, texts, fill, stroke }
function widen(t, sides) {
  const R = t.ys.length - 1
  const right = t.xs.at(-1)
  const own = new Map() // cell id -> what is in it
  const cols = []
  for (const s of [...sides].sort((a, b) => a.x - b.x)) {
    const c = cols.at(-1)
    if (c && s.x < c.r - 1) { c.list.push(s); c.r = Math.max(c.r, s.x + s.w) } else cols.push({ x: s.x, r: s.x + s.w, list: [s] })
  }
  const parts = [] // new columns: { x, r, ids: one for each row }
  const spacer = (x, r) => r - x > 1 && parts.push({ x, r, ids: t.ys.slice(1).map((_, i) => `gap${parts.length}-${i}`) })
  const add = (c, n) => {
    const ids = Array(R).fill(null).map((_, i) => `side${n}-${i}`)
    for (const s of c.list) {
      const hit = ids.map((_, i) => i).filter((i) => Math.min(s.y + s.h, t.ys[i + 1]) - Math.max(s.y, t.ys[i]) > 0.5 * Math.min(s.h, t.ys[i + 1] - t.ys[i]))
      const mid = Math.max(0, t.ys.findIndex((y, i) => s.y + s.h / 2 >= y && s.y + s.h / 2 < t.ys[i + 1]))
      const from = hit[0] ?? mid
      const id = ids[from]
      const old = ids.slice(from, (hit.at(-1) ?? mid) + 1)
      ids.forEach((x, i) => { if (old.includes(x)) ids[i] = id })
      const all = [s, ...old.map((x) => own.get(x)).filter((x, i, a) => x && a.indexOf(x) === i)]
      old.forEach((x) => own.delete(x))
      own.set(id, { texts: all.flatMap((x) => x.texts), fill: all.find((x) => x.fill)?.fill, stroke: all.some((x) => x.stroke) })
    }
    parts.push({ x: c.x, r: c.r, ids })
  }
  let at = null
  cols.forEach((c, n) => {
    if (c.x < t.xs[0]) {
      c.r = Math.min(c.r, t.xs[0])
      if (at !== null) spacer(at, c.x)
      add(c, n)
      at = c.r
    }
  })
  if (at !== null) spacer(at, t.xs[0])
  const before = parts.splice(0)
  at = right
  cols.forEach((c, n) => {
    if (c.x < t.xs[0]) return
    if (c.x - at > 1) { spacer(at, c.x); parts.at(-1).ids = parts.at(-1).ids.map((x) => `r${x}`) } else c.x = at
    add(c, n)
    at = c.r
  })
  return {
    ...t, own,
    xs: [...before.map((p) => p.x), ...t.xs, ...parts.map((p) => p.r)],
    owner: t.owner.map((row, r) => [...before.map((p) => p.ids[r]), ...row, ...parts.map((p) => p.ids[r])]),
  }
}

function table(t, texts, fills, area, color = '#000000') {
  const R = t.ys.length - 1
  const C = t.xs.length - 1
  const rule = t.border === 'none' ? 0 : 0.75 // Word adds the line to the height of the row
  // Is there a line between two cells? Cells beside the table only have one when they were a printed frame.
  const outside = (id) => id === undefined || /^(r?gap|side)/.test(id)
  const lined = (a, b, upright) => {
    if (a === b) return false
    if (t.own?.get(a)?.stroke || t.own?.get(b)?.stroke) return true
    if (outside(a) && outside(b)) return false
    if (outside(a) || outside(b)) return t.border !== 'none' && !(upright && t.border === 'rows')
    return t.border === 'all' || (!upright && t.border === 'rows')
  }
  const edge = (n, on) => `<w:${n} w:val="${on ? 'single' : 'nil'}" w:sz="6" w:space="0" w:color="${hex(color)}"/>`
  const out = t.border !== 'none'
  const upright = out && t.border !== 'rows'
  const frame = t.own ? '' : `<w:tblBorders>${edge('top', out)}${edge('left', upright)}${edge('bottom', out)}${edge('right', upright)}${edge('insideH', t.border === 'all' || t.border === 'rows')}${edge('insideV', t.border === 'all')}</w:tblBorders>`
  let xml = `<w:tbl><w:tblPr><w:tblW w:w="${tw(t.xs[C] - t.xs[0])}" w:type="dxa"/><w:tblInd w:w="${tw(t.xs[0] - area.x)}" w:type="dxa"/>${frame}<w:tblLayout w:type="fixed"/>${NOPAD}</w:tblPr><w:tblGrid>${t.xs.slice(1).map((x, i) => `<w:gridCol w:w="${tw(x - t.xs[i])}"/>`).join('')}</w:tblGrid>`
  for (let r = 0; r < R; r++) {
    xml += `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${tw(Math.max(1, t.ys[r + 1] - t.ys[r] - rule))}" w:hRule="atLeast"/></w:trPr>`
    for (let c = 0; c < C;) {
      const id = t.owner[r][c]
      let span = 1
      while (c + span < C && t.owner[r][c + span] === id) span++
      const down = r + 1 < R && t.owner[r + 1][c] === id
      const up = r > 0 && t.owner[r - 1][c] === id
      let first = r
      while (first > 0 && t.owner[first - 1][c] === id) first--
      let last = r
      while (last + 1 < R && t.owner[last + 1][c] === id) last++
      const w = t.xs[c + span] - t.xs[c]
      const fill = t.own?.get(id)?.fill || fills.find((f) => f.at === id)?.fill
      const borders = `<w:tcBorders>${edge('top', lined(id, t.owner[first - 1]?.[c]))}${edge('left', lined(id, t.owner[r][c - 1], true))}${edge('bottom', lined(id, t.owner[last + 1]?.[c]))}${edge('right', lined(id, t.owner[r][c + span], true))}</w:tcBorders>`
      let inner = ''
      if (!up) {
        const mine = texts.filter((x) => x.cellId === id)
        const height = t.ys[last + 1] - t.ys[r] - rule
        let res = flow(mine, { x: t.xs[c], w }, t.ys[r])
        // Tight rows: start a little higher so the row does not grow and push the page down.
        const over = res.y - t.ys[r] - height + 0.6
        if (over > 0 && mine.length) res = flow(mine.map((x) => ({ ...x, base: x.base - over })), { x: t.xs[c], w }, t.ys[r])
        inner = res.xml
      }
      xml += `<w:tc><w:tcPr><w:tcW w:w="${tw(w)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${up ? '<w:vMerge/>' : down ? '<w:vMerge w:val="restart"/>' : ''}${borders}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(fill)}"/>` : ''}</w:tcPr>${inner || gap(1)}</w:tc>`
      c += span
    }
    xml += '</w:tr>'
  }
  return `${xml}</w:tbl>`
}

let shapeId = 0
const anchor = (it, uri, graphic, behind) => {
  const id = ++shapeId
  return `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251658240 + id * 1024}" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(it.x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(it.y)}</wp:posOffset></wp:positionV><wp:extent cx="${emu(it.w)}" cy="${emu(it.h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="${it.name} ${id}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="${uri}">${graphic(id)}</a:graphicData></a:graphic></wp:anchor>`
}
function shape(it) {
  const isLine = it.type === 'line'
  const at = isLine
    ? { x: Math.min(it.x1, it.x2), y: Math.min(it.y1, it.y2), w: Math.abs(it.x2 - it.x1), h: Math.abs(it.y2 - it.y1), name: 'Line' }
    : { ...it, name: 'Box' }
  const paint = (c) => `<a:solidFill><a:srgbClr val="${hex(c)}"/></a:solidFill>`
  const dash = { dashed: '<a:prstDash val="dash"/>', dotted: '<a:prstDash val="sysDot"/>' }[it.style] || ''
  const stroke = isLine ? it.color : it.stroke
  const body = () => `<wps:wsp><wps:${isLine ? 'cNvCnPr' : 'cNvSpPr'}/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(at.w)}" cy="${emu(at.h)}"/></a:xfrm><a:prstGeom prst="${isLine ? 'line' : 'rect'}"><a:avLst/></a:prstGeom>${!isLine && it.fill ? paint(it.fill) : '<a:noFill/>'}<a:ln w="${emu(isLine ? it.width : 0.75)}">${stroke ? paint(stroke) + dash : '<a:noFill/>'}</a:ln></wps:spPr><wps:bodyPr/></wps:wsp>`
  return `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>${anchor(at, 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape', body, !isLine)}</w:drawing></mc:Choice></mc:AlternateContent></w:r>`
}
const picture = (it, rel, behind) => `<w:r><w:drawing>${anchor({ ...it, name: 'Picture' }, 'http://schemas.openxmlformats.org/drawingml/2006/picture', (id) => `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(it.w)}" cy="${emu(it.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`, behind)}</w:drawing></w:r>`

// White paper around a signature becomes see-through, so it can sit on a line.
async function seeThrough(blob) {
  const c = await readPhoto(blob)
  const g = c.getContext('2d', { willReadFrequently: true })
  const img = g.getImageData(0, 0, c.width, c.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const a = 1 - Math.min(d[i], d[i + 1], d[i + 2]) / 255
    if (a < 0.04) { d[i + 3] = 0; continue }
    for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, (d[i + k] - 255 * (1 - a)) / a)
    d[i + 3] = a * 255
  }
  const out = newCanvas(c.width, c.height)
  out.getContext('2d').putImageData(img, 0, 0)
  return new Promise((ok) => out.toBlob(ok, 'image/png'))
}

export async function aiDocx(pages) {
  shapeId = 0
  const media = []
  const addMedia = (blob, ext) => { media.push([`word/media/image${media.length + 1}.${ext}`, blob]); return `rIdImg${media.length}` }
  let body = ''
  // Word's own headers and footers: each is a file of its own.
  const parts = []
  const addPart = (kind, xml) => { parts.push({ kind, xml, name: `${kind}${parts.length + 1}` }); return `<w:${kind}Reference w:type="default" r:id="rIdPart${parts.length}"/>` }

  for (let n = 0; n < pages.length; n++) {
    const p = pages[n]
    let W, H, floats = '', content = '', margin, header, footer
    if (!p.ai) {
      // A page without AI goes in as a picture.
      const k = p.w > p.h ? 841.89 / p.w : 595.28 / p.w
      W = p.w * k
      H = p.h * k
      floats = picture({ x: 0, y: 0, w: W, h: H }, addMedia(p.result, 'jpg'), true)
      margin = { l: 36, r: 36, t: 36, b: 36 }
    } else {
      ;({ W, H } = p.ai)
      const own = pageParts(p.ai)
      const items = p.ai.items.filter((i) => !own.header.has(i) && !own.footer.has(i))
      await loadFonts(p.ai.items)
      const all = items.filter((t) => t.type === 'text')
      const tables = (p.ai.tables || []).map((t) => (t.border !== 'none' && !items.some((i) => i.type === 'line' && i.table === t.id) ? { ...t, border: 'none' } : t))
      const loose = []
      const inside = new Map(tables.map((t) => [t.id, []]))
      for (const t of all) {
        const cx = t.x + t.w / 2
        const cy = (top(t) + bottom(t)) / 2
        const home = tables.find((b) => cx > b.xs[0] && cx < b.xs.at(-1) && cy > b.ys[0] && cy < b.ys.at(-1))
        if (!home) { loose.push(t); continue }
        const c = home.xs.findIndex((x, i) => cx >= x && cx < home.xs[i + 1])
        const r = home.ys.findIndex((y, i) => cy >= y && cy < home.ys[i + 1])
        inside.get(home.id).push({ ...t, cellId: home.owner[r][c] })
      }

      const widest = (t) => (t.align === 'left' || t.align === 'justify' ? t.x + Math.max(...lineWidths(t)) * t.size : t.x + t.w)

      // Colored boxes are kept together with their words. A box that floats on the page would stay behind when the text moves.
      const placed = new Set() // boxes that are now part of a table
      const colored = new Map(tables.map((t) => [t.id, items.filter((i) => i.type === 'box' && i.table === t.id && i.fill)]))
      const over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
      const area0 = (t) => ({ x: t.xs[0], y: t.ys[0], w: t.xs.at(-1) - t.xs[0], h: t.ys.at(-1) - t.ys[0] })
      const boxes = items.filter((i) => i.type === 'box' && !i.table)
      const units = []
      for (const b of boxes) {
        const under = tables.find((t) => over(area0(t), b) > 0.2 * b.w * b.h)
        if (under) {
          if (!b.fill || b.stroke) continue
          under.owner.forEach((row, r) => row.forEach((id, c) => {
            const cx = (under.xs[c] + under.xs[c + 1]) / 2
            const cy = (under.ys[r] + under.ys[r + 1]) / 2
            if (cx < b.x || cx > b.x + b.w || cy < b.y || cy > b.y + b.h) return
            placed.add(b)
            if (!colored.get(under.id).some((f) => f.at === id)) colored.get(under.id).push({ at: id, fill: b.fill })
          }))
          continue
        }
        if (boxes.some((o) => o !== b && over(o, b) > 0.15 * Math.min(o.w * o.h, b.w * b.h))) continue
        const mine = loose.filter((t) => t.x > b.x - 6 && widest(t) < b.x + b.w + 6 && (top(t) + bottom(t)) / 2 > b.y && (top(t) + bottom(t)) / 2 < b.y + b.h && bottom(t) - top(t) < b.h + 8)
        if (!mine.length) continue
        mine.forEach((t) => loose.splice(loose.indexOf(t), 1))
        placed.add(b)
        units.push({ x: b.x, y: b.y, w: b.w, h: b.h, fill: b.fill, stroke: b.stroke, texts: mine })
      }
      const grow = (t) => {
        const { x, y, w, h } = area0(t)
        // Up to the next table on each side, if there is one.
        const near = tables.filter((o) => o !== t && Math.min(y + h, o.ys.at(-1)) - Math.max(y, o.ys[0]) > 2)
        const from = Math.max(0, ...near.map((o) => o.xs.at(-1)).filter((v) => v < x + 2))
        const to = Math.min(W, ...near.map((o) => o.xs[0]).filter((v) => v > x + w - 2))
        const isBeside = (s) => (s.x > x + w - 2 || s.x + s.w < x + 2) && s.x > from - 2 && s.x + s.w < to + 2 && s.y > y - 6 && s.y + s.h < y + h + 6 && s.y + s.h / 2 > y && s.y + s.h / 2 < y + h
        const sides = units.filter(isBeside)
        sides.forEach((s) => units.splice(units.indexOf(s), 1))
        for (const s of [...loose]) {
          const side = { x: s.x, y: top(s), w: Math.max(s.w, widest(s) - s.x), h: bottom(s) - top(s), texts: [s] }
          if (!isBeside(side)) continue
          loose.splice(loose.indexOf(s), 1)
          side.w = Math.max(side.w, Math.min(side.w * 1.1, Math.min(W, to) - 6 - s.x)) // room for a wider font
          sides.push(side)
        }
        if (!sides.length) return t
        const wide = widen(t, sides)
        for (const [id, c] of wide.own) inside.get(t.id).push(...c.texts.map((x) => ({ ...x, cellId: id })))
        return wide
      }
      tables.forEach((t, i) => { tables[i] = grow(t) })
      units.sort((a, b) => a.y - b.y)
      while (units.length) {
        const u = units.shift()
        const id = `box${tables.length}`
        inside.set(id, u.texts.map((x) => ({ ...x, cellId: '0,0' })))
        colored.set(id, u.fill ? [{ at: '0,0', fill: u.fill }] : [])
        tables.push(grow({ id, xs: [u.x, u.x + u.w], ys: [u.y, u.y + u.h], border: u.stroke ? 'outside' : 'none', owner: [['0,0']] }))
      }

      const apart = [...own.header, ...own.footer].filter((t) => t.type === 'text')
      const l = Math.max(8, Math.min(W / 3, ...[...loose, ...apart].map((t) => t.x), ...tables.map((t) => t.xs[0])))
      const r = Math.min(W - 6, Math.max(W * 0.6, ...[...loose, ...apart].map(widest), ...tables.map((t) => t.xs.at(-1))) + 6)
      const area = { x: l, w: r - l, spare: Math.max(0, W - r - 6) }
      const start = Math.max(1, Math.min(H / 2, ...loose.map((t) => lineTop(t.base, t.lh)), ...tables.map((t) => t.ys[0])) - 1)
      const high = (t) => t.ys.at(-1) - t.ys[0]
      const draw = (t, area) => table(t, inside.get(t.id), colored.get(t.id), area, items.find((i) => i.type === 'line' && i.table === t.id)?.color) + gap(1)

      // From top to bottom: texts between the tables, then each table. Tables side by side become columns.
      const place = (list, texts, area, y) => {
        let xml = ''
        let left = texts
        const sets = []
        for (const t of [...list].sort((a, b) => a.ys[0] - b.ys[0])) {
          const s = sets.at(-1)
          const joins = s && s.bottom - t.ys[0] > 0.3 * Math.min(high(t), s.bottom - s.top)
          if (joins) { s.list.push(t); s.bottom = Math.max(s.bottom, t.ys.at(-1)) } else sets.push({ list: [t], top: t.ys[0], bottom: t.ys.at(-1) })
        }
        for (const s of sets) {
          const above = left.filter((x) => (top(x) + bottom(x)) / 2 < s.top)
          left = left.filter((x) => !above.includes(x))
          const res = flow(above, area, y)
          const space = Math.max(1, s.top - res.y)
          xml += res.xml + gap(space)
          y = res.y + space
          const cols = columns(s.list.map((t) => ({ ...area0(t), table: t })))
          if (!cols) {
            for (const t of s.list) {
              xml += draw(t, area)
              y = Math.max(y, t.ys[0]) + high(t) + (t.border === 'none' ? 1 : 1.75) // the last line adds its own height
            }
            continue
          }
          const edges = edgesOf(cols, area)
          const cells = cols.map((c, i) => {
            const cell = { x: edges[i], w: edges[i + 1] - edges[i] }
            const mine = left.filter((x) => x.x + x.w / 2 >= cell.x && x.x + x.w / 2 < cell.x + cell.w && (top(x) + bottom(x)) / 2 < s.bottom)
            left = left.filter((x) => !mine.includes(x))
            return { w: cell.w, ...place(c.items.map((t) => t.table), mine, cell, y) }
          })
          xml += beside(area, cells)
          y = Math.max(...cells.map((c) => c.y)) + 1
        }
        const rest = flow(left, area, y)
        return { xml: xml + rest.xml, y: rest.y }
      }
      const rest = place(tables, loose, area, start + 1)
      content = rest.xml
      margin = { l, r: W - r, t: start, b: Math.max(4, Math.min(36, H - rest.y - 40)) } // room at the end, so a line more does not start a new page

      // A header starts where it is on the paper, a footer is measured from the bottom.
      const part = async (set) => {
        const words = [...set].filter((i) => i.type === 'text')
        const from = Math.max(1, Math.min(H - 20, ...words.map((t) => lineTop(t.base, t.lh)), ...(words.length ? [] : [...set].map((i) => i.y ?? i.y1))) - 1)
        const { xml, y } = flow(words, area, from + 1)
        return { from, y, xml: `${tiny(await float([...set]))}${xml || gap(1)}` }
      }
      const float = async (list) => {
        let xml = ''
        for (const it of list) if (it.type === 'image') xml += picture(it, it.kind === 'photo' ? addMedia(it.blob, 'jpg') : addMedia(await seeThrough(it.blob), 'png'), true); else if (it.type === 'line') xml += shape(it)
        return xml
      }
      if (own.header.size) {
        const h = await part(own.header)
        header = addPart('header', h.xml)
        margin.head = h.from
      }
      if (own.footer.size) {
        const f = await part(own.footer)
        if (f.from - rest.y > 14) {
          footer = addPart('footer', f.xml)
          margin.foot = Math.max(0, H - f.y - 1)
          margin.b = Math.max(margin.b, H - f.from)
        } else { // no room between them: a line more would then start a new page
          floats += await float([...own.footer])
          content += flow([...own.footer].filter((i) => i.type === 'text'), area, rest.y).xml
        }
      }

      for (const it of items) {
        if (it.type === 'image') floats += picture(it, it.kind === 'photo' ? addMedia(it.blob, 'jpg') : addMedia(await seeThrough(it.blob), 'png'), true)
        else if ((it.type === 'line' || it.type === 'box') && !(it.table && tables.length) && !placed.has(it)) floats += shape(it)
      }
    }
    const m = Object.fromEntries(Object.entries({ head: 0, foot: 0, ...margin }).map(([k, v]) => [k, tw(v)]))
    // Without one of its own, a page would repeat the one of the page before it.
    if (!header && parts.some((x) => x.kind === 'header')) header = addPart('header', gap(1))
    if (!footer && parts.some((x) => x.kind === 'footer')) footer = addPart('footer', gap(1))
    const section = `<w:sectPr>${header || ''}${footer || ''}<w:type w:val="nextPage"/><w:pgSz w:w="${tw(W)}" w:h="${tw(H)}"${W > H ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${m.t}" w:right="${m.r}" w:bottom="${m.b}" w:left="${m.l}" w:header="${m.head}" w:footer="${m.foot}" w:gutter="0"/></w:sectPr>`
    body += tiny(floats) + content
    body += n < pages.length - 1 ? gap(1, section) : gap(1) + section
  }

  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pictureRels = media.map(([f], i) => [`rIdImg${i + 1}`, `<Relationship Id="rIdImg${i + 1}" Type="${REL}/image" Target="${f.slice(5)}"/>`])
  const relsFor = (xml) => pictureRels.filter(([id]) => xml.includes(`"${id}"`)).map(([, r]) => r).join('')
  const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
  return makeZip([
    ['[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${WML}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${WML}.styles+xml"/><Override PartName="/word/settings.xml" ContentType="${WML}.settings+xml"/>${parts.map((x) => `<Override PartName="/word/${x.name}.xml" ContentType="${WML}.${x.kind}+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/_rels/document.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/settings" Target="settings.xml"/>${relsFor(body)}${parts.map((x, i) => `<Relationship Id="rIdPart${i + 1}" Type="${REL}/${x.kind}" Target="${x.name}.xml"/>`).join('')}</Relationships>`],
    ['word/styles.xml', `${X}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl w:val="0"/><w:spacing w:before="0" w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`],
    ['word/settings.xml', `${X}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`],
    ['word/document.xml', `${X}<w:document ${NS}><w:body>${body}</w:body></w:document>`],
    ...parts.flatMap(({ kind, name, xml }) => {
      const tag = kind === 'header' ? 'hdr' : 'ftr', rels = relsFor(xml)
      return [[`word/${name}.xml`, `${X}<w:${tag} ${NS}>${xml}</w:${tag}>`], ...(rels ? [[`word/_rels/${name}.xml.rels`, `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`]] : [])]
    }),
    ...media,
  ], `${WML}.document`)
}
