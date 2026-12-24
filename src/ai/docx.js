// AI pages as a Word file: real paragraphs and tables, placed where they are on the paper.
import { newCanvas, readPhoto } from '../cv'
import { makeZip } from '../zip'
import { FONTS, lineWidths, loadFonts, parse } from './layout'

const tw = (pt) => Math.round(pt * 20) // twips
const emu = (pt) => Math.round(pt * 12700)
const esc = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const hex = (c) => c.slice(1).toUpperCase()

const run = (r, t) => {
  const f = FONTS[t.font].like
  return `<w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>${r.bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}<w:color w:val="${hex(t.color)}"/><w:sz w:val="${Math.round(t.size * 2)}"/><w:szCs w:val="${Math.round(t.size * 2)}"/>${r.underline ? '<w:u w:val="single"/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(r.t)}</w:t></w:r>`
}
const runs = (line, t) => line.map((r) => run(r, t)).join('')
const para = ({ before = 0, line, tabs = '', left = 0, right = 0, jc = 'left', inner = '' }) =>
  `<w:p><w:pPr>${tabs && `<w:tabs>${tabs}</w:tabs>`}<w:spacing w:before="${tw(before)}" w:after="0" w:line="${Math.max(20, tw(line))}" w:lineRule="exact"/><w:ind w:left="${tw(left)}" w:right="${tw(right)}"/><w:jc w:val="${jc}"/></w:pPr>${inner}</w:p>`
const gap = (h, extra = '') => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(20, tw(h))}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>${extra}</w:pPr></w:p>`

const rows = (t) => t.text.split('\n').length
const top = (t) => t.base - t.size * 0.75
const bottom = (t) => t.base + (rows(t) - 1) * t.lh + t.size * 0.22
// Word puts the baseline at 80% of a line with an exact height.
const lineTop = (base, lh) => base - lh * 0.8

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

// Writes texts from top to bottom in an area. y = where the area's last content ended.
function flow(items, area, y) {
  let xml = ''
  const end = area.x + area.w
  for (const list of groups(items, top, bottom)) {
    if (list.length === 1) {
      const t = list[0]
      const at = lineTop(t.base, t.lh)
      const before = Math.max(0, at - y)
      const lines = parse(t).map((l) => runs(l, t))
      const wide = Math.max(...lineWidths(t)) * t.size
      let left = 0
      let right = 0
      if (t.align === 'center') {
        const c = t.x + t.w / 2
        const half = Math.min(c - area.x, end - c)
        // Too close to one side to have room: let it start at its place instead.
        if (half * 2 < wide) left = c - wide / 2 - area.x
        else { left = c - half - area.x; right = end - c - half }
      } else if (t.align === 'right') right = Math.max(0, end - (t.x + t.w))
      else {
        left = t.x - area.x
        if (t.align === 'justify') right = Math.max(0, end - (t.x + Math.max(t.w, wide * 1.004)))
      }
      xml += para({ before, line: t.lh, left: Math.max(0, left), right: Math.max(0, right), jc: t.align === 'justify' ? 'both' : t.align, inner: lines.join('<w:r><w:br/></w:r>') })
      y += before + lines.length * t.lh
      continue
    }
    const cols = columns(list)
    if (cols && list.some((t) => rows(t) > 2)) {
      // Real text columns: an invisible table keeps each side editable.
      const y0 = Math.min(...list.map((t) => lineTop(t.base, t.lh)))
      xml += gap(Math.max(1, y0 - y))
      y = Math.max(y + 1, y0)
      const edges = [area.x, ...cols.slice(1).map((c, i) => (cols[i].r + c.x) / 2), end]
      const cells = cols.map((c, i) => ({ w: edges[i + 1] - edges[i], xml: flow(c.items, { x: edges[i], w: edges[i + 1] - edges[i] }, y) }))
      xml += `<w:tbl><w:tblPr><w:tblW w:w="${tw(area.w)}" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/>${NOPAD}</w:tblPr><w:tblGrid>${cells.map((c) => `<w:gridCol w:w="${tw(c.w)}"/>`).join('')}</w:tblGrid><w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${tw(c.w)}" w:type="dxa"/></w:tcPr>${c.xml.xml}</w:tc>`).join('')}</w:tr></w:tbl>${gap(1)}`
      y = Math.max(...cells.map((c) => c.xml.y)) + 1
      continue
    }
    // Short texts side by side: one line each, placed with tabs.
    const bits = list.flatMap((t) => {
      const widths = lineWidths(t)
      return parse(t).map((l, i) => {
        const wide = widths[i] * t.size
        const x = t.align === 'center' ? t.x + (t.w - wide) / 2 : t.align === 'right' ? t.x + t.w - wide : t.x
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
      xml += para({ before, line: lh, tabs, left: Math.max(0, line[0].x - area.x), inner })
      y += before + lh
      i = j
    }
  }
  return { xml, y }
}

const NOPAD = '<w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>'

function table(t, texts, fills, area, color = '#000000') {
  const R = t.ys.length - 1
  const C = t.xs.length - 1
  const edge = (n, on) => `<w:${n} w:val="${on ? 'single' : 'nil'}" w:sz="6" w:space="0" w:color="${hex(color)}"/>`
  const out = t.border !== 'none'
  const inH = t.border === 'all' || t.border === 'rows'
  const borders = `<w:tblBorders>${edge('top', out)}${edge('left', out && t.border !== 'rows')}${edge('bottom', out)}${edge('right', out && t.border !== 'rows')}${edge('insideH', inH)}${edge('insideV', t.border === 'all')}</w:tblBorders>`
  let xml = `<w:tbl><w:tblPr><w:tblW w:w="${tw(t.xs[C] - t.xs[0])}" w:type="dxa"/><w:tblInd w:w="${tw(t.xs[0] - area.x)}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/>${NOPAD}</w:tblPr><w:tblGrid>${t.xs.slice(1).map((x, i) => `<w:gridCol w:w="${tw(x - t.xs[i])}"/>`).join('')}</w:tblGrid>`
  for (let r = 0; r < R; r++) {
    xml += `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${tw(t.ys[r + 1] - t.ys[r])}" w:hRule="atLeast"/></w:trPr>`
    for (let c = 0; c < C;) {
      const id = t.owner[r][c]
      let span = 1
      while (c + span < C && t.owner[r][c + span] === id) span++
      const down = r + 1 < R && t.owner[r + 1][c] === id
      const up = r > 0 && t.owner[r - 1][c] === id
      let last = r
      while (last + 1 < R && t.owner[last + 1][c] === id) last++
      const w = t.xs[c + span] - t.xs[c]
      const fill = fills.find((f) => f.at === id)?.fill
      let inner = ''
      if (!up) {
        const mine = texts.filter((x) => x.cellId === id)
        const height = t.ys[last + 1] - t.ys[r]
        let res = flow(mine, { x: t.xs[c], w }, t.ys[r])
        // Tight rows: start a little higher so the row does not grow and push the page down.
        const over = res.y - t.ys[r] - height + 0.6
        if (over > 0 && mine.length) res = flow(mine.map((x) => ({ ...x, base: x.base - over })), { x: t.xs[c], w }, t.ys[r])
        inner = res.xml
      }
      xml += `<w:tc><w:tcPr><w:tcW w:w="${tw(w)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${up ? '<w:vMerge/>' : down ? '<w:vMerge w:val="restart"/>' : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(fill)}"/>` : ''}</w:tcPr>${inner || gap(1)}</w:tc>`
      c += span
    }
    xml += '</w:tr>'
  }
  return `${xml}</w:tbl>`
}

let shapeId = 0
const anchor = (it, uri, graphic, behind) => {
  const id = ++shapeId
  return `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(it.x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(it.y)}</wp:posOffset></wp:positionV><wp:extent cx="${emu(it.w)}" cy="${emu(it.h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="${it.name} ${id}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="${uri}">${graphic(id)}</a:graphicData></a:graphic></wp:anchor>`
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

  for (let n = 0; n < pages.length; n++) {
    const p = pages[n]
    let W, H, floats = '', content = '', margin
    if (!p.ai) {
      // A page without AI goes in as a picture.
      const k = p.w > p.h ? 841.89 / p.w : 595.28 / p.w
      W = p.w * k
      H = p.h * k
      floats = picture({ x: 0, y: 0, w: W, h: H }, addMedia(p.result, 'jpg'), true)
      margin = { l: 36, r: 36, t: 36, b: 36 }
    } else {
      ;({ W, H } = p.ai)
      const { items } = p.ai
      await loadFonts(items)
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

      const l = Math.max(8, Math.min(W / 3, ...loose.map((t) => t.x), ...tables.map((t) => t.xs[0])))
      const widest = (t) => (t.align === 'left' || t.align === 'justify' ? t.x + Math.max(...lineWidths(t)) * t.size : t.x + t.w)
      const r = Math.min(W - 6, Math.max(W * 0.6, ...loose.map(widest), ...tables.map((t) => t.xs.at(-1))) + 6)
      const area = { x: l, w: r - l }
      const start = Math.max(1, Math.min(H / 2, ...loose.map((t) => lineTop(t.base, t.lh)), ...tables.map((t) => t.ys[0])) - 1)
      let y = start + 1

      // From top to bottom: texts between the tables, then each table.
      let left = loose
      for (const t of [...tables].sort((a, b) => a.ys[0] - b.ys[0])) {
        const above = left.filter((x) => (top(x) + bottom(x)) / 2 < t.ys[0])
        left = left.filter((x) => !above.includes(x))
        const res = flow(above, area, y)
        const space = Math.max(1, t.ys[0] - res.y)
        content += res.xml + gap(space) + table(t, inside.get(t.id), items.filter((i) => i.type === 'box' && i.table === t.id && i.fill), area, items.find((i) => i.type === 'line' && i.table === t.id)?.color) + gap(1)
        y = Math.max(res.y + space, t.ys[0]) + (t.ys.at(-1) - t.ys[0]) + 1
      }
      const rest = flow(left, area, y)
      content += rest.xml
      margin = { l, r: W - r, t: start, b: Math.max(4, Math.min(36, H - rest.y - 12)) }

      for (const it of items) {
        if (it.type === 'image') floats += picture(it, it.kind === 'photo' ? addMedia(it.blob, 'jpg') : addMedia(await seeThrough(it.blob), 'png'), true)
        else if ((it.type === 'line' || it.type === 'box') && !(it.table && tables.length)) floats += shape(it)
      }
    }
    const m = Object.fromEntries(Object.entries(margin).map(([k, v]) => [k, tw(v)]))
    const section = `<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="${tw(W)}" w:h="${tw(H)}"${W > H ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${m.t}" w:right="${m.r}" w:bottom="${m.b}" w:left="${m.l}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`
    body += `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${floats}</w:p>${content}`
    body += n < pages.length - 1 ? gap(1, section) : gap(1) + section
  }

  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
  return makeZip([
    ['[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${WML}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${WML}.styles+xml"/><Override PartName="/word/settings.xml" ContentType="${WML}.settings+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/_rels/document.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/settings" Target="settings.xml"/>${media.map(([f], i) => `<Relationship Id="rIdImg${i + 1}" Type="${REL}/image" Target="${f.slice(5)}"/>`).join('')}</Relationships>`],
    ['word/styles.xml', `${X}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl w:val="0"/><w:spacing w:before="0" w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`],
    ['word/settings.xml', `${X}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`],
    ['word/document.xml', `${X}<w:document ${NS}><w:body>${body}</w:body></w:document>`],
    ...media,
  ], `${WML}.document`)
}
