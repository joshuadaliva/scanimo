// Takes printed letters out from under a signature, so the name does not show twice.
// Works on plain pixels: img = { data, width, height }. Changes img and returns what it did.

const DARK = 170 // darker than this is ink

// areas: { x0, y0, x1, y1, h }. h = height of one printed line, 0 for a drawn line.
// sure: pixels that have the color of the pen, from tracePen.
// report: `lost` is set when the pen could not be told apart from the words, or when a stroke could not be followed into them.
export function cleanInk(img, areas, kind = 'signature', sure = null, report = {}) {
  if (sure && areas.length) return cleanBlack(img, areas, sure, report)
  const d = img.data
  const isColored = (i) => {
    const hi = Math.max(d[i], d[i + 1], d[i + 2])
    const lo = Math.min(d[i], d[i + 1], d[i + 2])
    return (hi - lo) / (256 - lo) > 0.28
  }
  let ink = 0
  let colored = 0
  for (let i = 0; i < d.length; i += 4) {
    if (Math.min(d[i], d[i + 1], d[i + 2]) > 150) continue
    ink++
    if (isColored(i)) colored++
  }
  if (!ink || !areas.length) return 'none'
  // A black stamp has printed letters of its own, so only its color can tell it apart.
  if (colored / ink < 0.12) return kind === 'stamp' ? 'none' : cleanBlack(img, areas, null, report)
  for (const a of areas) {
    // A bit more room around words: color shows what is pen, so nothing is lost.
    const px = a.h ? 0.004 * (img.pageW || 0) : 0
    const py = a.h ? 0.004 * (img.pageH || 0) : 0
    for (let y = Math.max(0, Math.floor(a.y0 - py)); y < Math.min(img.height, a.y1 + py); y++) {
      for (let x = Math.max(0, Math.floor(a.x0 - px)); x < Math.min(img.width, a.x1 + px); x++) {
        const i = (y * img.width + x) * 4
        if (!isColored(i)) d[i] = d[i + 1] = d[i + 2] = 255
      }
    }
  }
  return 'colored'
}

// Pieces of touching pixels. ok(i) says which pixels count.
export function pieces(w, h, ok) {
  const seen = new Uint8Array(w * h)
  const out = []
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !ok(s)) continue
    const list = [s]
    seen[s] = 1
    for (let k = 0; k < list.length; k++) {
      const x = list[k] % w, y = (list[k] - x) / w
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
        const n = ny * w + nx
        if (!seen[n] && ok(n)) { seen[n] = 1; list.push(n) }
      }
    }
    out.push(list)
  }
  return out
}

// A black pen has the same color as print, so it is told apart by where it goes:
// a pen stroke comes from outside the printed words, a letter stays inside them.
function cleanBlack({ data: d, width: w, height: h }, areas, sure, report) {
  const n = w * h
  const ink = new Uint8Array(n)
  for (let i = 0; i < n; i++) ink[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < DARK ? 1 : 0
  const inside = new Uint8Array(n) // 1 = words, 2 = a drawn line
  for (const a of areas) for (let y = Math.max(0, Math.floor(a.y0)); y < Math.min(h, a.y1); y++) for (let x = Math.max(0, Math.floor(a.x0)); x < Math.min(w, a.x1); x++) {
    if (inside[y * w + x] !== 1) inside[y * w + x] = a.h ? 1 : 2
  }
  // How far a pixel is from the nearest printed area
  const away = (i) => {
    const x = i % w, y = (i - x) / w
    return Math.min(...areas.map((a) => Math.hypot(Math.max(a.x0 - x, 0, x - a.x1), Math.max(a.y0 - y, 0, y - a.y1))))
  }
  const heights = areas.map((a) => a.h).filter(Boolean).sort((a, b) => a - b)
  const line = heights[heights.length >> 1] || 24
  const isPen = (list) => list.some((i) => away(i) > line * 0.5)

  const pen = new Uint8Array(n) // surely the pen
  const mixed = [] // pen and letters that touch
  const print = []
  let penSize = 0
  for (const all of pieces(w, h, (i) => ink[i])) {
    if (!all.some((i) => inside[i])) {
      for (const i of all) pen[i] = 1
      if (isPen(all)) penSize += all.length
      continue
    }
    const part = new Uint8Array(n)
    for (const i of all) if (!inside[i]) part[i] = 1
    const outer = pieces(w, h, (i) => part[i]).filter(isPen)
    if (!outer.length) { print.push(all); continue }
    for (const p of outer) { penSize += p.length; for (const i of p) pen[i] = 1 }
    mixed.push(all)
  }
  // The pen could not be found: a double name is better than a lost signature.
  if ((!penSize && !sure?.some(Boolean)) || (!mixed.length && !print.length)) {
    report.lost = print.length > 0
    return 'none'
  }

  // Half the width of the pen line
  const across = (i, step) => {
    let c = 1
    for (let j = i + step; ink[j] && c < 80; j += step) c++
    for (let j = i - step; ink[j] && c < 80; j -= step) c++
    return c
  }
  const widths = []
  for (let i = 0, k = 0; i < n; i++) if (pen[i] && k++ % 5 === 0) widths.push(Math.min(across(i, 1), across(i, w), across(i, w + 1) * 1.41, across(i, w - 1) * 1.41))
  const R = Math.max(1, widths.sort((a, b) => a - b)[widths.length >> 1] / 2)

  const keep = new Float32Array(n) // 0..1
  let path = [] // where the last stroke went
  const exits = [] // where strokes come out of the words again
  const draw = ([cx, cy]) => {
    const r = R + 2.5
    for (let y = Math.max(0, Math.ceil(cy - r)); y <= Math.min(h - 1, cy + r); y++) for (let x = Math.max(0, Math.ceil(cx - r)); x <= Math.min(w - 1, cx + r); x++) {
      const v = Math.min(1, (r - Math.hypot(x - cx, y - cy)) / 1.5)
      if (v > keep[y * w + x]) keep[y * w + x] = v
    }
  }
  const covered = (cx, cy, r) => {
    let hit = 0, all = 0
    for (let y = -Math.ceil(r); y <= r; y++) for (let x = -Math.ceil(r); x <= r; x++) {
      if (x * x + y * y > r * r) continue
      all++
      const px = Math.round(cx + x), py = Math.round(cy + y)
      if (px >= 0 && py >= 0 && px < w && py < h && ink[py * w + px]) hit++
    }
    return hit / all
  }
  const near = (i) => { // the 8 pixels around
    const x = i % w, y = (i - x) / w, out = []
    for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) out.push(ny * w + nx)
    return out
  }
  // Follows one stroke into the words, going as straight as the ink allows.
  const follow = (gate) => {
    let x = gate.reduce((s, i) => s + (i % w), 0) / gate.length
    let y = gate.reduce((s, i) => s + Math.floor(i / w), 0) / gate.length
    let sx = 0, sy = 0
    const q = Math.ceil(R * 5)
    for (let dy = -q; dy <= q; dy++) for (let dx = -q; dx <= q; dx++) {
      const px = Math.round(x + dx), py = Math.round(y + dy)
      if (px >= 0 && py >= 0 && px < w && py < h && pen[py * w + px] && dx * dx + dy * dy <= q * q) { sx += dx; sy += dy }
    }
    let way = Math.atan2(-sy, -sx)
    for (let len = 0; len < Math.max(w, h); len += 1.5) {
      let best = -1, turn = way
      for (let t = -30; t <= 30; t += 5) {
        const a = way + (t * Math.PI) / 180
        let score = -Math.abs(t) * 0.002
        for (const m of [1, 2, 3]) score += covered(x + Math.cos(a) * R * m, y + Math.sin(a) * R * m, R * 0.8) / m
        if (score > best) { best = score; turn = a }
      }
      way = turn
      x += Math.cos(way) * 1.5
      y += Math.sin(way) * 1.5
      const at = Math.round(y) * w + Math.round(x)
      if (x < 0 || y < 0 || x >= w || y >= h || covered(x, y, R * 0.8) < 0.75) return
      path.push([x, y])
      if (!inside[at] && len > R * 3) { exits.push(at); return }
    }
  }

  const hasColor = ([x, y]) => near(Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))).some((i) => sure[i])
  const erase = new Uint8Array(n)
  for (const list of print) for (const i of list) erase[i] = 1
  for (const all of mixed) {
    const part = new Uint8Array(n)
    for (const i of all) if (!pen[i]) part[i] = 1
    for (const p of pieces(w, h, (i) => part[i])) {
      const gate = p.filter((i) => near(i).some((k) => pen[k]))
      // The pen only brushes past the edge of the words here.
      const deep = (i) => { const x = i % w, y = (i - x) / w; return Math.max(...areas.filter((a) => a.h).map((a) => Math.min(x - a.x0, a.x1 - x, y - a.y0, a.y1 - y))) }
      if (gate.length && p.every((i) => inside[i] !== 2) && p.every((i) => deep(i) <= R * 2.5)) { for (const i of p) pen[i] = 1; continue }
      for (const i of p) erase[i] = 1
      const mark = new Uint8Array(n)
      for (const i of gate) mark[i] = 1
      for (const g of pieces(w, h, (i) => mark[i])) {
        path = []
        const before = exits.length
        follow(g)
        // The way went along a black letter instead of the pen: stop where the color ends.
        if (sure) while (path.length && !hasColor(path.at(-1))) path.pop()
        if (!sure && (path.length * 1.5) / R < 4) report.lost = true
        if (!sure || path.filter(hasColor).length > path.length * 0.4) path.forEach(draw)
        else exits.length = before
      }
    }
  }

  // Letters go white with their soft rim. The pen keeps its own.
  const grow = (map, r) => {
    const out = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      if (!map[i]) continue
      const x = i % w, y = (i - x) / w
      for (let ny = Math.max(0, y - r); ny <= Math.min(h - 1, y + r); ny++) for (let nx = Math.max(0, x - r); nx <= Math.min(w - 1, x + r); nx++) out[ny * w + nx] = 1
    }
    return out
  }
  const save = (list) => { for (const i of list) { pen[i] = 1; erase[i] = 0 } }
  // The rest of a stroke that came out on the other side, such as the end of a loop below the name
  for (const list of pieces(w, h, (i) => erase[i] && !inside[i])) if (list.length > R * R * 12 && exits.some((e) => list.includes(e))) save(list)
  // Pen that only runs inside the words. Short bits are color noise on the rim of a letter.
  if (sure) for (const list of pieces(w, h, (i) => sure[i] && erase[i] && keep[i] < 0.5)) {
    let x0 = w, x1 = 0, y0 = h, y1 = 0
    for (const i of list) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    if (Math.hypot(x1 - x0, y1 - y0) > R * 9 || !inside[list[0]]) save(list)
  }
  // A stroke between two lines of words went away too
  if (!sure) for (const list of pieces(w, h, (i) => erase[i] && !inside[i])) {
    const ys = list.map((i) => Math.floor(i / w)), xs = list.map((i) => i % w)
    const size = (v) => v.reduce((m, k) => Math.max(m, k), 0) - v.reduce((m, k) => Math.min(m, k), Infinity)
    if (Math.hypot(size(xs), size(ys)) > line * 0.5) report.lost = true
  }
  const white = grow(erase, 3)
  const rim = grow(pen, 2)
  for (let i = 0; i < n; i++) {
    if (!white[i] || pen[i]) continue
    const k = rim[i] && !erase[i] ? 1 : keep[i]
    for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.round(255 - (255 - d[i * 4 + c]) * k)
  }
  return sure ? 'colored' : 'black'
}

// Takes letters that stand next to a logo out of its picture. areas = where the words are.
// Only whole pieces that lie in those areas go, so a logo that reaches into them keeps its shape.
export function cleanLogo({ data: d, width: w, height: h }, areas) {
  const lowest = (i) => Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])
  let changed = 0
  for (const list of pieces(w, h, (i) => lowest(i) < 215)) {
    const isIn = (a) => {
      let n = 0
      for (const i of list) { const x = i % w, y = (i - x) / w; if (x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1) n++ }
      return n >= list.length * 0.8
    }
    if (!areas.some(isIn)) continue
    changed++
    for (const i of list) {
      const x = i % w, y = (i - x) / w
      // The soft rim goes too, but nothing dark that belongs to another piece.
      for (let ny = Math.max(0, y - 2); ny <= Math.min(h - 1, y + 2); ny++) for (let nx = Math.max(0, x - 2); nx <= Math.min(w - 1, x + 2); nx++) {
        const n = ny * w + nx
        if (n === i || lowest(n) >= 215) d[n * 4] = d[n * 4 + 1] = d[n * 4 + 2] = 255
      }
    }
  }
  return changed > 0
}
