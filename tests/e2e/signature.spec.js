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
    return { c, d: g.getImageData(0, 0, W, H).data, words: it.words, texts: ai.items.filter((i) => i.type === 'text').map((i) => i.text) }
  }
  const got = await cut(true), want = { c: draw(false) }
  want.d = want.c.getContext('2d').getImageData(0, 0, W, H).data
  const w = got.c.width, h = got.c.height
  const faint = parseInt(sign.color.slice(3, 5), 16)
  const level = faint > 100 ? faint + 25 : 150 // a light pen is judged lighter
  const dark = (d, x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 1] < level
  const near = (d, x, y, r) => { for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (dark(d, x + a, y + b)) return true; return false }
  let letters = 0, lost = 0, pen = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (dark(want.d, x, y)) { pen++; if (!near(got.d, x, y, 2)) lost++ }
    if (dark(got.d, x, y) && !near(want.d, x, y, 3)) letters++
  }
  return { letters: letters / pen, lost: lost / pen, image: got.c.toDataURL() , joined: got.words, texts: got.texts }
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
  // Pens that are much lighter than the print
  'a light gray pen': { path: LOOP, color: '#9a9a9e', width: 8, box },
  'a light gray pen that ends inside the name': { path: TAIL, color: '#a0a0a4', width: 7, box },
  'a thin light pen': { path: LOOP, color: '#8c8c90', width: 5, box },
  'a very light pen': { path: LOOP, color: '#b9b9bd', width: 8, box },
  'a very light, thin pen': { path: LOOP, color: '#b4b4b8', width: 5, box },
  'a light blue pen': { path: LOOP, color: '#8fa4dc', width: 7, box },
  'small box, light gray pen': { path: LOOP, color: '#9a9a9e', width: 8, box: [460, 990, 1020, 1160] },
}

test.beforeEach(({ page }) => page.goto('/'))
for (const [name, sign] of Object.entries(cases)) {
  test(`printed name is not doubled: ${name}`, async ({ page }, info) => {
    const r = await run(page, sign)
    await info.attach('signature', { body: Buffer.from(r.image.split(',')[1], 'base64'), contentType: 'image/png' })
    console.log(name, 'letters left', r.letters.toFixed(3), 'pen lost', r.lost.toFixed(3), r.joined || '')
    if (process.env.SHOTS) (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/sig-${name.replace(/\W+/g, '-')}.png`, Buffer.from(r.image.split(',')[1], 'base64'))
    expect(r.letters).toBeLessThan(0.03)
    expect(r.lost).toBeLessThan(name.startsWith('a blue') ? 0.05 : 0.05)
  })
}

// The pen cannot be told apart from the print: it stays inside the letters, or it stops right at them.
const HARD = { 'a black pen that only runs inside the name': { path: 'M450 1172C520 1160 560 1180 640 1168C720 1160 800 1182 980 1170', color: '#111111', width: 6, box: [440, 1150, 990, 1192] } }
for (const [name, sign] of Object.entries(HARD)) {
  test(`one picture for name and signature: ${name}`, async ({ page }) => {
    const r = await run(page, sign)
    if (process.env.SHOTS) (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/hard-${name.replace(/\W+/g, '-')}.png`, Buffer.from(r.image.split(',')[1], 'base64'))
    expect(r.joined).toContain('MARIA CLARA D. SANTOS, CPA') // search still finds it
    expect(r.texts).not.toContain('MARIA CLARA D. SANTOS, CPA') // not there twice
    expect(r.texts).toContain('Very truly yours,')
    expect(r.lost).toBeLessThan(0.02)
    expect(r.letters).toBeGreaterThan(0.5) // the printed name is in the picture
  })
}

// Wrinkles, as gray clouds, next to a logo, a pen mark and a signature
const wrinkled = (page, o) => page.evaluate(async (o) => {
  const cv = await import('/src/cv.js'), { buildPage } = await import('/src/ai/build.js')
  const W = 1200, H = 1697, c = cv.newCanvas(W, H), g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H)
  const [x0, y0, x1, y1] = o.box
  for (const [x, y] of [[x0 + 10, y0 + 15], [x1 - 15, y1 - 10]]) { const s = g.createRadialGradient(x, y, 5, x, y, 60); s.addColorStop(0, 'rgba(120,118,122,.26)'); s.addColorStop(1, 'rgba(120,118,122,0)'); g.fillStyle = s; g.fillRect(x - 60, y - 60, 120, 120) }
  if (o.kind === 'logo') { g.fillStyle = '#e8d6b0'; g.beginPath(); g.arc((x0 + x1) / 2, (y0 + y1) / 2, 34, 0, 7); g.fill(); g.fillStyle = '#1b3f8a'; g.fillRect((x0 + x1) / 2 - 8, (y0 + y1) / 2 - 34, 16, 68) }
  else { g.strokeStyle = o.color; g.lineWidth = 5; g.lineCap = 'round'; g.stroke(new Path2D(o.path)) }
  const at = [y0 / H, x0 / W, y1 / H, x1 / W].map((v) => Math.round(v * 1000))
  const text = { text: 'Some words', box_2d: [100, 100, 120, 300], font: 'times', align: 'left', color: '#000000', unsure: [] }
  const ai = await buildPage({ texts: [text], tables: [], lines: [], boxes: [], images: [{ kind: o.kind, box_2d: at }] }, { w: W, h: H, filter: 'magic', result: await cv.toBlob(c, 0.95) }, { paper: 'a4', matchFonts: true, keepImages: true, model: 'x' })
  const p = await cv.readPhoto(ai.items.find((i) => i.type === 'image').blob), d = p.getContext('2d').getImageData(0, 0, p.width, p.height).data
  let gray = 0, ink = 0, gold = 0
  for (let i = 0; i < d.length; i += 4) { const lo = Math.min(d[i], d[i + 1], d[i + 2]), hi = Math.max(d[i], d[i + 1], d[i + 2]); if (lo < 249 && lo > 212 && hi - lo < 16) gray++; if (lo < 205) ink++; if (d[i] > 215 && d[i] - d[i + 2] > 40) gold++ }
  return { gray: gray / (d.length / 4), ink, gold }
}, o)
for (const [name, o, ink] of [
  ['a logo with a pale color', { kind: 'logo', box: [200, 200, 340, 320] }, 900],
  ['a dark pen mark', { kind: 'handwriting', color: '#222', path: 'M260 220L250 300', box: [200, 200, 320, 320] }, 300],
  ['a light pen mark', { kind: 'handwriting', color: '#b0b0b4', path: 'M260 220L250 300', box: [200, 200, 320, 320] }, 200],
  ['a light signature', { kind: 'signature', color: '#adadb2', path: 'M210 290C260 200 300 330 340 240C380 200 400 300 460 260', box: [200, 200, 470, 330] }, 900],
]) test(`no gray smudges around ${name}`, async ({ page }) => {
  const r = await wrinkled(page, o)
  console.log(name, JSON.stringify(r))
  expect(r.gray).toBeLessThan(0.02)
  expect(r.ink).toBeGreaterThan(ink)
  if (o.kind === 'logo') expect(r.gold).toBeGreaterThan(1500)
})
