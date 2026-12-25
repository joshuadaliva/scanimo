import { expect, test } from '@playwright/test'

// Prints a letter ending, signs over it, and runs it through the real AI page builder with a made-up Gemini answer.
// The same signature without any print shows what should be left.
const run = (page, sign) => page.evaluate(async (sign) => {
  const cv = await import('/src/cv.js')
  const { buildPage } = await import('/src/ai/build.js')
  const { loadFonts } = await import('/src/ai/layout.js')
  await loadFonts([{ type: 'text', text: 'a', font: 'times' }, { type: 'text', text: 'a', font: 'times', italic: true }])
  const W = 1700, H = 2404
  const draw = (words) => {
    const c = cv.newCanvas(W, H), g = c.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#111'
    if (words) {
      g.font = '46px "Scan Times"'
      g.fillText('Very truly yours,', 420, 1000)
      g.fillText('MARIA CLARA D. SANTOS, CPA', 400, 1186)
      g.font = 'italic 46px "Scan Times"'
      g.fillText('Acting Provincial Treasurer', 430, 1248)
      if (sign.rule) g.fillRect(400, 1140, 650, 3)
    }
    g.strokeStyle = sign.color; g.lineWidth = sign.width; g.lineCap = 'round'; g.lineJoin = 'round'
    g.stroke(new Path2D(sign.path))
    if (words) for (const m of sign.more || []) g.stroke(new Path2D(m.path))
    const soft = cv.newCanvas(W, H), s = soft.getContext('2d')
    s.filter = 'blur(1.2px)'; s.drawImage(c, 0, 0)
    return soft
  }
  const at = (x0, y0, x1, y1) => [(y0 / H) * 1000, (x0 / W) * 1000, (y1 / H) * 1000, (x1 / W) * 1000].map(Math.round)
  const text = (t, b, italic = false) => ({ text: t, box_2d: b, font: 'times', bold: false, italic, underline: false, align: 'left', color: '#000000', unsure: [] })
  const reply = {
    texts: [text('Very truly yours,', at(420, 967, 752, 1012)), text('MARIA CLARA D. SANTOS, CPA', at(402, 1153, 1052, 1194)), text('Acting Provincial Treasurer', at(430, 1214, 955, 1262), true)],
    tables: [], boxes: [], lines: sign.rule ? [{ box_2d: at(400, 1140, 1050, 1143), style: 'solid', thick: false, color: '#000000' }] : [],
    images: [{ kind: sign.kind || 'signature', box_2d: at(...sign.box) }, ...(sign.more || []).map((m) => ({ kind: 'signature', box_2d: at(...m.box) }))],
  }
  const cut = async (words) => {
    const ai = await buildPage(words ? reply : { ...reply, texts: [], lines: [] }, { w: W, h: H, filter: 'magic', result: await cv.toBlob(draw(words), 0.92) }, { paper: 'a4', matchFonts: true, keepImages: true, model: 'x' })
    // On a sheet as big as the page: the cut may be bigger than Gemini's box.
    const it = ai.items.find((i) => i.type === 'image'), photo = await cv.readPhoto(it.blob)
    const c = cv.newCanvas(W, H), g = c.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H)
    g.drawImage(photo, Math.round(((it.x - ai.map.x) / ai.map.w) * W), Math.round(((it.y - ai.map.y) / ai.map.h) * H))
    return { c, d: g.getImageData(0, 0, W, H).data }
  }
  const got = await cut(true), want = { c: draw(false) }
  want.d = want.c.getContext('2d').getImageData(0, 0, W, H).data
  const w = got.c.width, h = got.c.height
  const dark = (d, x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 1] < 150
  const near = (d, x, y, r) => { for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (dark(d, x + a, y + b)) return true; return false }
  let letters = 0, lost = 0, pen = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (dark(want.d, x, y)) { pen++; if (!near(got.d, x, y, 2)) lost++ }
    if (dark(got.d, x, y) && !near(want.d, x, y, 3)) letters++
  }
  return { letters: letters / pen, lost: lost / pen, image: got.c.toDataURL() }
}, sign)

const LOOP = 'M480 1122C600 1110 680 1085 730 1090C560 1060 680 1010 760 1020C800 1030 700 1110 760 1100C840 1030 860 1000 890 1000C880 1060 820 1230 800 1185C800 1120 880 1080 1010 1025'
const TAIL = 'M470 1110C560 1100 640 1080 700 1082C560 1050 640 1015 720 1020C740 1070 700 1100 760 1080C820 1040 850 1010 870 1010C850 1070 830 1130 800 1180M860 1090C900 1070 960 1050 1000 1020'
const box = [460, 990, 1020, 1210]
const cases = {
  'a black pen that loops through the name': { path: LOOP, color: '#15151c', width: 9, box },
  'a black pen that ends inside the name': { path: TAIL, color: '#101010', width: 8, box },
  'a thin black pen': { path: LOOP, color: '#1a1a1a', width: 4, box },
  'a thick black pen': { path: LOOP, color: '#111111', width: 13, box },
  'a black pen over a signature line': { path: LOOP, color: '#15151c', width: 8, box, rule: true },
  'a black pen that does not touch any word': { path: 'M480 1100C600 1040 640 1140 720 1060C800 1030 820 1130 990 1050', color: '#15151c', width: 8, box },
  'a dark blue pen': { path: LOOP, color: '#0b1440', width: 8, box },
  'a red pen': { path: LOOP, color: '#a01822', width: 8, box },
  // Gemini's box is too small: it stops halfway the loop, or leaves out one side.
  'small box, black pen': { path: LOOP, color: '#15151c', width: 9, box: [460, 990, 1020, 1160] },
  'small box, dark blue pen': { path: LOOP, color: '#0b1440', width: 8, box: [460, 990, 820, 1130] },
  'small box, blue pen': { path: LOOP, color: '#2340c0', width: 8, box: [560, 1000, 1020, 1120] },
  'small box, dark blue pen over a signature line': { path: LOOP, color: '#0b1440', width: 8, box: [460, 990, 820, 1130], rule: true },
  'small box, another signature close by stays out': { path: LOOP, color: '#0b1440', width: 8, box: [460, 990, 1020, 1130], more: [{ path: 'M1090 1100C1150 1000 1180 1140 1240 1040C1290 1010 1300 1110 1400 1050', box: [1075, 1000, 1415, 1130] }] },
  'a blue pen (as before)': { path: LOOP, color: '#2340c0', width: 8, box },
}

test.beforeEach(({ page }) => page.goto('/'))
for (const [name, sign] of Object.entries(cases)) {
  test(`printed name is not doubled: ${name}`, async ({ page }, info) => {
    const r = await run(page, sign)
    await info.attach('signature', { body: Buffer.from(r.image.split(',')[1], 'base64'), contentType: 'image/png' })
    console.log(name, 'letters left', r.letters.toFixed(3), 'pen lost', r.lost.toFixed(3))
    if (process.env.SHOTS) (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/sig-${name.replace(/\W+/g, '-')}.png`, Buffer.from(r.image.split(',')[1], 'base64'))
    expect(r.letters).toBeLessThan(0.03)
    expect(r.lost).toBeLessThan(name.startsWith('a blue') ? 0.05 : 0.05)
  })
}
