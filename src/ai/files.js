// AI pages as PDF (real text) or JPG. Loaded only when needed.
import { newCanvas } from '../cv'
import { FONTS, layout, loadFonts, styleFile } from './layout'

const rgbOf = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
const DASH = { dashed: [5, 3], dotted: [1, 2] }

// The same logo on 40 copies goes into the file only one time.
export function onlyOnce() {
  const list = []
  return async (blob, make) => {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let hit = list.find((x) => x.bytes.length === bytes.length && x.bytes.every((v, i) => v === bytes[i]))
    if (!hit) list.push(hit = { bytes, made: await make(bytes) })
    return hit.made
  }
}

export async function aiPdf(pages) {
  const [{ BlendMode, PDFDocument, rgb }, fontkit] = await Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit')])
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit.default)
  const fonts = {}
  const missing = new Set()
  const color = (c) => rgb(...rgbOf(c))
  const seen = onlyOnce()
  const picture = (blob) => seen(blob, async (bytes) => pdf.embedJpg(bytes))

  async function getFont(font, bold, italic) {
    const url = styleFile(font, bold, italic)
    if (!fonts[url]) {
      const res = await fetch(url)
      if (!res.ok) throw new Error('A font could not be loaded.')
      const f = await pdf.embedFont(await res.arrayBuffer(), { subset: true })
      fonts[url] = { f, has: new Set(f.getCharacterSet()) }
    }
    return fonts[url]
  }

  for (const p of pages) {
    if (!p.ai) {
      const wide = p.w > p.h
      const ratio = Math.max(p.w, p.h) / Math.min(p.w, p.h)
      const L = Math.abs(ratio - Math.SQRT2) < 0.1 ? 841.89 : 595.28 * ratio
      const [w, h] = wide ? [L, 595.28] : [595.28, L]
      pdf.addPage([w, h]).drawImage(await pdf.embedJpg(await p.result.arrayBuffer()), { x: 0, y: 0, width: w, height: h })
      continue
    }
    const { W, H, items } = p.ai
    await loadFonts(items)
    const page = pdf.addPage([W, H])
    for (const it of items) {
      if (it.type === 'box') {
        page.drawRectangle({
          x: it.x, y: H - it.y - it.h, width: it.w, height: it.h,
          ...(it.fill && { color: color(it.fill) }), ...(it.stroke && { borderColor: color(it.stroke), borderWidth: 0.75 }),
        })
      } else if (it.type === 'line') {
        page.drawLine({ start: { x: it.x1, y: H - it.y1 }, end: { x: it.x2, y: H - it.y2 }, thickness: it.width, color: color(it.color), dashArray: DASH[it.style] })
      } else if (it.type === 'image') {
        page.drawImage(await picture(it.blob), { x: it.x, y: H - it.y - it.h, width: it.w, height: it.h, blendMode: it.kind === 'photo' ? undefined : BlendMode.Multiply })
      } else {
        for (const s of layout(it)) {
          const main = await getFont(it.font, s.bold, s.italic)
          // A few signs, such as ₱, are missing in some fonts: borrow them from the Arial one.
          const spare = [...s.t].some((c) => !main.has.has(c.codePointAt(0))) ? await getFont('arial', s.bold, s.italic) : main
          const bits = []
          for (const c of s.t) {
            const code = c.codePointAt(0)
            const font = main.has.has(code) ? main : spare
            if (!font.has.has(code)) missing.add(c)
            const t = font.has.has(code) ? c : '?'
            if (bits.at(-1)?.font === font) bits.at(-1).t += t
            else bits.push({ font, t })
          }
          let x = s.x
          for (const { font, t } of bits) {
            page.drawText(t, { x, y: H - s.y, size: it.size, font: font.f, color: color(it.color) })
            x += font.f.widthOfTextAtSize(t, it.size)
          }
          if (s.underline) page.drawLine({ start: { x: s.x, y: H - s.y - it.size * 0.12 }, end: { x: s.x + s.w, y: H - s.y - it.size * 0.12 }, thickness: it.size * 0.05, color: color(it.color) })
        }
      }
    }
  }
  return { blob: new Blob([await pdf.save()], { type: 'application/pdf' }), missing: [...missing] }
}

// k = pixels for each point. The normal size is 200 dpi.
export async function aiJpg({ W, H, items }, k = 200 / 72, quality = 0.92) {
  await loadFonts(items)
  const c = newCanvas(W * k, H * k)
  const g = c.getContext('2d')
  g.scale(k, k)
  g.fillStyle = '#fff'
  g.fillRect(0, 0, W, H)
  for (const it of items) {
    if (it.type === 'box') {
      if (it.fill) { g.fillStyle = it.fill; g.fillRect(it.x, it.y, it.w, it.h) }
      if (it.stroke) { g.strokeStyle = it.stroke; g.lineWidth = 0.75; g.setLineDash([]); g.strokeRect(it.x, it.y, it.w, it.h) }
    } else if (it.type === 'line') {
      g.strokeStyle = it.color
      g.lineWidth = it.width
      g.setLineDash(DASH[it.style] || [])
      g.beginPath(); g.moveTo(it.x1, it.y1); g.lineTo(it.x2, it.y2); g.stroke()
    } else if (it.type === 'image') {
      const url = URL.createObjectURL(it.blob)
      const img = new Image()
      img.src = url
      await img.decode()
      g.globalCompositeOperation = it.kind === 'photo' ? 'source-over' : 'multiply'
      g.drawImage(img, it.x, it.y, it.w, it.h)
      g.globalCompositeOperation = 'source-over'
      URL.revokeObjectURL(url)
    } else {
      g.fillStyle = it.color
      for (const s of layout(it)) {
        g.font = `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${it.size}px "${FONTS[it.font].css}", "Scan Arial"`
        g.fillText(s.t, s.x, s.y)
        if (s.underline) g.fillRect(s.x, s.y + it.size * 0.1, s.w, it.size * 0.05)
      }
    }
  }
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', quality))
}
