const enc = new TextEncoder()

// A small PDF writer: one JPG for each page, no library needed.
// A page close to A4 becomes exact A4. Other shapes keep their own shape at A4 width.
export async function makePdf(pages) {
  const parts = []
  const offsets = []
  let at = 0
  const add = (x) => {
    const b = typeof x === 'string' ? enc.encode(x) : x
    parts.push(b)
    at += b.length
  }
  const obj = (n, body) => {
    offsets[n] = at
    add(`${n} 0 obj\n`)
    body.forEach(add)
    add('\nendobj\n')
  }

  add('%PDF-1.4\n')
  add(new Uint8Array([37, 226, 227, 207, 211, 10]))
  obj(1, ['<< /Type /Catalog /Pages 2 0 R >>'])
  obj(2, [`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`])
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]
    const jpg = new Uint8Array(await p.result.arrayBuffer())
    const wide = p.w > p.h
    const long = wide ? p.w : p.h
    const short = wide ? p.h : p.w
    const ratio = long / short
    const A4 = [595.28, 841.89]
    const L = Math.abs(ratio - Math.SQRT2) < 0.1 ? A4[1] : A4[0] * ratio
    const [W, H] = (wide ? [L, A4[0]] : [A4[0], L]).map((n) => n.toFixed(2))
    const n = 3 + i * 3
    const draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`
    obj(n, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`])
    obj(n + 1, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`])
    obj(n + 2, [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream'])
  }
  const count = 3 + pages.length * 3
  const xref = at
  add(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let n = 1; n < count; n++) add(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`)
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
  return new Blob(parts, { type: 'application/pdf' })
}

export const safeName = (s) => s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Scan'

// Gives { files, missing }. missing = characters the PDF fonts don't have.
export async function makeFiles(pages, format, name, useAi, scanName = name) {
  const base = safeName(name)
  // "Original scan" only exists for pages that were scanned.
  if (!useAi && format !== 'docx' && pages.some((p) => p.made)) {
    pages = pages.map((p) => (p.made ? p : { ...p, ai: undefined }))
    useAi = true
  }
  if (format === 'docx') {
    const { aiDocx } = await import('./ai/docx')
    const blob = await aiDocx(pages)
    return { files: [new File([blob], `${base}.docx`, { type: blob.type })], missing: [] }
  }
  if (useAi && pages.some((p) => p.ai)) {
    const { aiPdf, aiJpg } = await import('./ai/files')
    if (format === 'pdf') {
      const { blob, missing } = await aiPdf(pages)
      return { files: [new File([blob], `${base}.pdf`, { type: 'application/pdf' })], missing }
    }
    pages = await Promise.all(pages.map(async (p) => (p.ai ? { n: p.n, result: await aiJpg(p.ai) } : p)))
  }
  if (format === 'pdf') return { files: [new File([await makePdf(pages)], `${base}.pdf`, { type: 'application/pdf' })], missing: [] }
  const files = pages.map((p, i) => new File([p.result], pages.length > 1 ? `${safeName(scanName)} - page ${p.n || i + 1}.jpg` : `${base}.jpg`, { type: 'image/jpeg' }))
  return { files, missing: [] }
}

export async function saveFiles(files) {
  for (const f of files) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(f)
    a.download = f.name
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    if (files.length > 1) await new Promise((r) => setTimeout(r, 350)) // browsers drop downloads that come too fast
  }
}

export const canShare = (files) => {
  try { return !!navigator.canShare?.({ files }) } catch { return false }
}

