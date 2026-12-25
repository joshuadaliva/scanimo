/* All OpenCV work runs here, off the main thread, so the screen never freezes. */
/* global importScripts */

let cvPromise
function loadCv() {
  if (!cvPromise) {
    cvPromise = (async () => {
      importScripts('/opencv.js')
      const cv = self.cv
      // OpenCV has its own then(). Pass nothing on, or await would wait forever.
      if (!cv.Mat) await new Promise((done) => cv.then(() => done()))
      self.cvReady = cv
    })()
    cvPromise.catch(() => { cvPromise = null })
  }
  return cvPromise
}

const toMat = (cv, img) => {
  const m = new cv.Mat(img.h, img.w, cv.CV_8UC4)
  m.data.set(new Uint8Array(img.data))
  return m
}
const toImg = (m) => ({ data: new Uint8ClampedArray(m.data).buffer, w: m.cols, h: m.rows })
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

// Top-left first, then clockwise.
function sortCorners(p) {
  const cx = p.reduce((s, q) => s + q.x, 0) / 4
  const cy = p.reduce((s, q) => s + q.y, 0) / 4
  const c = [...p].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
  let first = 0
  c.forEach((q, i) => { if (q.x + q.y < c[first].x + c[first].y) first = i })
  return [0, 1, 2, 3].map((i) => c[(first + i) % 4])
}

// Largest |cos| of the four angles. 0 = perfect rectangle.
function worstAngle(p) {
  let worst = 0
  for (let i = 0; i < 4; i++) {
    const a = p[(i + 3) % 4], b = p[i], c = p[(i + 1) % 4]
    const dot = (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)
    worst = Math.max(worst, Math.abs(dot / (dist(a, b) * dist(c, b) || 1)))
  }
  return worst
}

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]
const limit = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

// A line as [nx, ny, c]: every point on it has nx * x + ny * y = c.
const lineOf = (a, b) => {
  const l = dist(a, b) || 1
  const nx = (b.y - a.y) / l, ny = (a.x - b.x) / l
  return [nx, ny, nx * a.x + ny * a.y]
}
const meet = (p, q) => {
  const d = p[0] * q[1] - p[1] * q[0]
  return Math.abs(d) < 0.3 ? null : { x: (p[2] * q[1] - p[1] * q[2]) / d, y: (p[0] * q[2] - p[2] * q[0]) / d }
}
const areaOf = (p) => Math.abs(p.reduce((n, a, i) => n + a.x * p[(i + 1) % 4].y - p[(i + 1) % 4].x * a.y, 0)) / 2

// Judges and sharpens four corners by looking at the colors on both sides of each edge.
function edgeJudge(px, w, h) {
  const at = (x, y, c) => {
    const x0 = limit(Math.floor(x), 0, w - 2), y0 = limit(Math.floor(y), 0, h - 2)
    const fx = limit(x - x0, 0, 1), fy = limit(y - y0, 0, 1), i = (y0 * w + x0) * 4 + c, r = w * 4
    return (px[i] * (1 - fx) + px[i + 4] * fx) * (1 - fy) + (px[i + r] * (1 - fx) + px[i + r + 4] * fx) * fy
  }
  const step = (x, y, nx, ny, o) => { // biggest color change across the edge
    let d = 0
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(at(x + nx * o, y + ny * o, c) - at(x - nx * o, y - ny * o, c)))
    return d
  }
  const spot = (x, y) => (limit(Math.round(y), 0, h - 1) * w + limit(Math.round(x), 0, w - 1)) * 4
  const gap = (i, j) => Math.max(Math.abs(px[i] - px[j]), Math.abs(px[i + 1] - px[j + 1]), Math.abs(px[i + 2] - px[j + 2]))
  const inside = (x, y) => x >= 0 && y >= 0 && x <= w - 1 && y <= h - 1
  // The paper goes past the photo here, so there is no edge to see.
  const offPhoto = (a, b) => (a.x < 4 && b.x < 4) || (a.y < 4 && b.y < 4) || (a.x > w - 5 && b.x > w - 5) || (a.y > h - 5 && b.y > h - 5)

  function side(a, b) {
    if (offPhoto(a, b)) return null
    const len = dist(a, b), n = limit(Math.round(len / 9), 12, 30)
    const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len // points into the page
    const steps = [], rim = [], way = []
    for (let i = 0; i < n; i++) {
      const t = 0.03 + (0.94 * (i + 0.5)) / n
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t
      const near = spot(x + nx * 3, y + ny * 3), out = spot(x - nx * 3, y - ny * 3)
      // Still different a bit further out: a thin line (a tile, a wood grain) is not the end of a paper.
      steps.push(inside(x - nx * 3, y - ny * 3) ? Math.min(gap(near, out), 1.4 * gap(spot(x + nx * 6, y + ny * 6), spot(x - nx * 6, y - ny * 6))) : 0)
      rim.push(near)
      way.push(Math.sign(px[near] + px[near + 1] + px[near + 2] - px[out] - px[out + 1] - px[out + 2]))
    }
    return { steps, rim, way }
  }

  // 0 = not a page. Every side needs a real edge, and the margin inside it must be calm.
  function score(p) {
    const angle = worstAngle(p)
    const area = areaOf(p) / (w * h)
    if (angle > 0.55 || area < 0.05 || area > 0.985) return null
    const sides = p.map((a, i) => side(a, p[(i + 1) % 4]))
    const seen = sides.filter(Boolean)
    if (seen.length < 3) return null
    const usual = median(seen.flatMap((q) => q.steps))
    if (usual < 3.5) return null
    // Faint edges only count when the page is lighter (or darker) than the table all around.
    const way = seen.flatMap((q) => q.way)
    if (usual < 14 && Math.abs(way.reduce((n, v) => n + v, 0)) < way.length * 0.6) return null
    const real = seen.map((q) => q.steps.reduce((n, d) => n + (d < 2.5 ? 0 : Math.min(1, d / (usual * 0.7))), 0) / q.steps.length)
    let rough = 0, count = 0
    for (const q of seen) for (let i = 1; i < q.rim.length; i++, count++) rough += Math.min(1, gap(q.rim[i], q.rim[i - 1]) / Math.max(usual, 24))
    const calm = 1 - rough / count
    const weakest = Math.min(...real)
    const mean = (real.reduce((n, v) => n + v, 0) + (4 - seen.length) * 0.5) / 4
    return { weakest, mean, calm, usual, value: mean ** 2 * weakest * calm ** 2 * area ** 0.4 * (1 - angle * 0.4) * (usual / (usual + 12)) }
  }

  // Moves each side onto the real edge. A folded corner or a finger is outvoted by the rest of the side.
  function refine(p, usual, reach) {
    const lines = p.map((a, i) => {
      const b = p[(i + 1) % 4]
      if (offPhoto(a, b)) return lineOf(a, b)
      const len = dist(a, b), nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len, found = []
      for (let k = 0; k < 32; k++) {
        const t = 0.04 + (0.92 * k) / 31, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t
        let best = 0, sum = 0, mid = 0
        const vals = []
        for (let o = -reach; o <= reach; o += 0.5) {
          const v = inside(x + nx * o, y + ny * o) ? step(x + nx * o, y + ny * o, nx, ny, 1.2) : 0
          vals.push(v)
          best = Math.max(best, v)
        }
        if (best < usual * 0.25) continue
        const top = vals.indexOf(best)
        for (let j = Math.max(0, top - 2); j <= Math.min(vals.length - 1, top + 2); j++) { sum += vals[j]; mid += vals[j] * (j * 0.5 - reach) }
        found.push({ x: x + nx * (mid / sum), y: y + ny * (mid / sum) })
      }
      if (found.length < 8) return lineOf(a, b)
      let most = [], off = Infinity
      for (let i1 = 0; i1 < found.length; i1 += 2) for (let i2 = i1 + 5; i2 < found.length; i2 += 2) {
        const l = lineOf(found[i1], found[i2])
        const near = found.filter((q) => Math.abs(l[0] * q.x + l[1] * q.y - l[2]) < 0.9)
        const miss = near.reduce((n, q) => n + Math.abs(l[0] * q.x + l[1] * q.y - l[2]), 0) / near.length
        if (near.length > most.length || (near.length === most.length && miss < off)) { most = near; off = miss }
      }
      if (most.length < Math.max(8, found.length * 0.55)) return lineOf(a, b) // a curved side, as in a book
      const cx = most.reduce((n, q) => n + q.x, 0) / most.length, cy = most.reduce((n, q) => n + q.y, 0) / most.length
      let xx = 0, xy = 0, yy = 0
      for (const q of most) { xx += (q.x - cx) ** 2; xy += (q.x - cx) * (q.y - cy); yy += (q.y - cy) ** 2 }
      const dir = 0.5 * Math.atan2(2 * xy, xx - yy)
      return lineOf({ x: cx, y: cy }, { x: cx + Math.cos(dir), y: cy + Math.sin(dir) })
    })
    const next = p.map((q, i) => meet(lines[(i + 3) % 4], lines[i]))
    const far = Math.max(w, h) * 0.12
    return next.every((q, i) => q && dist(q, p[i]) < far) ? next.map((q) => ({ x: limit(q.x, 0, w - 1), y: limit(q.y, 0, h - 1) })) : p
  }
  // 1 = one side of this line is plain, like the margin of a page. Near 0 = a line of text.
  function plain(a, b) {
    const len = dist(a, b), n = Math.max(8, Math.round(len / 5)), nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len
    return Math.max(...[1, -1].map((way) => {
      let rough = 0
      for (const o of [4, 8]) {
        let last = -1
        for (let i = 0; i <= n; i++) {
          const k = spot(a.x + ((b.x - a.x) * i) / n + nx * o * way, a.y + ((b.y - a.y) * i) / n + ny * o * way)
          if (last >= 0) rough += Math.min(1, gap(k, last) / 12)
          last = k
        }
      }
      return 1 - rough / (2 * n)
    }))
  }
  // A curved side (a book) goes past the straight line: move that line out, so nothing is cut off.
  function cover(p, usual) {
    const far = Math.max(w, h) * 0.05
    const lines = p.map((a, i) => {
      const b = p[(i + 1) % 4], l = lineOf(a, b)
      if (offPhoto(a, b)) return l
      const len = dist(a, b), nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len, out = []
      let run = 0, longest = 0
      for (let k = 0; k < 30; k++) {
        const t = 0.03 + (0.94 * k) / 29, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t
        if (step(x, y, nx, ny, 3) > usual * 0.4) { run = 0; continue }
        longest = Math.max(longest, ++run)
        for (let o = 2; o < far; o++) if (inside(x - nx * o, y - ny * o) && step(x - nx * o, y - ny * o, nx, ny, 1.5) > usual * 0.45) { out.push(o); break }
      }
      if (out.length < 5 || longest < 3) return l
      const o = out.sort((m, n) => m - n)[Math.floor(out.length * 0.9)] + 1
      return lineOf({ x: a.x - nx * o, y: a.y - ny * o }, { x: b.x - nx * o, y: b.y - ny * o })
    })
    const next = p.map((q, i) => meet(lines[(i + 3) % 4], lines[i]))
    return next.every(Boolean) ? next.map((q) => ({ x: limit(q.x, 0, w - 1), y: limit(q.y, 0, h - 1) })) : p
  }
  return { score, refine, side, plain, cover }
}

// The true width / height of a flat page that was photographed at an angle.
function trueRatio([a, b, c, d], w, h) {
  const [p, q, r, s] = [a, b, c, d].map((k) => ({ x: k.x - w / 2, y: k.y - h / 2 }))
  const sx = p.x - q.x + r.x - s.x, sy = p.y - q.y + r.y - s.y
  const x1 = q.x - r.x, y1 = q.y - r.y, x2 = s.x - r.x, y2 = s.y - r.y
  const den = x1 * y2 - x2 * y1
  if (!den) return null
  const g = (sx * y2 - x2 * sy) / den, k = (x1 * sy - sx * y1) / den
  const u = { x: q.x - p.x + g * q.x, y: q.y - p.y + g * q.y }, v = { x: s.x - p.x + k * s.x, y: s.y - p.y + k * s.y }
  const long = Math.max(w, h)
  // How strongly the camera zooms. Only a page tilted both ways shows it, so normally use a usual phone camera.
  let f2 = (long * 0.75) ** 2
  if (Math.abs(g) > 0.12 && Math.abs(k) > 0.12) {
    const got = -(u.x * v.x + u.y * v.y) / (g * k)
    if (got > (long * 0.6) ** 2 && got < (long * 2.5) ** 2) f2 = got
  }
  const ratio = Math.sqrt(((u.x ** 2 + u.y ** 2) / f2 + g * g) / ((v.x ** 2 + v.y ** 2) / f2 + k * k))
  // Very close to a common paper size: use that size.
  const tall = Math.min(ratio, 1 / ratio)
  const size = [216 / 356, 54 / 85.6, 216 / 330, 210 / 297, 216 / 279].sort((m, n) => Math.abs(m - tall) - Math.abs(n - tall))[0]
  const exact = Math.abs(size / tall - 1) < 0.025 ? size : tall
  return ratio < 1 ? exact : 1 / exact
}

// Which dark areas are only a shadow on the paper: they come in from the side of the page, and fade in softly
// or have lines of dark letters inside. A logo, a dark header or a printed photo has hard edges and no letters.
function findShade({ raw, small, white }) {
  const w = small.cols, h = small.rows, s = small.data, r = raw.data
  const dark = new Uint8Array(w * h) // 1 = dark, 2 = dark, at a hard edge
  // Print goes from paper to dark within a few pixels, the edge of a shadow takes much longer.
  const sharp = (i, at, len, step) => {
    const drop = (r) => Math.abs(s[i - Math.min(r, at) * step] - s[i + Math.min(r, len - 1 - at) * step])
    const far = drop(6)
    return far > white * 0.12 && drop(1) > far * 0.35
  }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    if (s[i] >= white * 0.7) continue
    dark[i] = sharp(i, x, w, 1) || sharp(i, y, h, w) ? 2 : 1
  }
  const shade = new Uint8Array(w * h), seen = new Uint8Array(w * h)
  for (let start = 0; start < s.length; start++) {
    if (seen[start] || dark[start] !== 1) continue
    const area = [start]
    seen[start] = 1
    let side = 0, soft = 0, hard = 0, turns = 0, sum = 0
    for (let k = 0; k < area.length; k++) {
      const i = area[k], x = i % w, y = (i - x) / w
      sum += s[i]
      if (x && (r[i] < s[i] * 0.8) !== (r[i - 1] < s[i - 1] * 0.8)) turns++
      if (x < 2 || y < 2 || x > w - 3 || y > h - 3) side++
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const n = ny * w + nx
        if (dark[n] === 2) hard++
        else if (!dark[n]) soft++
        else if (!seen[n]) { seen[n] = 1; area.push(n) }
      }
    }
    const letters = turns / area.length > 0.025
    if (side < 6 || sum / area.length < white * 0.08 || (soft < hard && !letters)) continue
    for (const i of area) shade[i] = 1
    // The hard edge of a shadow that has letters inside belongs to the shadow too.
    if (letters && soft < hard) for (const i of area) for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      const x = (i % w) + dx, n = i + dy * w + dx
      if (x >= 0 && x < w && dark[n] === 2) shade[n] = 1
    }
  }
  return shade
}

// How tilted the printed lines are, area by area, because paper is often a bit curled too.
// list: { m, at, along, len } = the tilt of a line, where it is (-0.5..0.5 of the page), and how much it counts.
// Gives the drift: how far a line at `at` has moved from straight at the place `along`, for a grid of places.
const ATS = 15, ALONGS = 11
function agree(list, shape = 1) { // shape = length / width of the page, along these lines
  const all = list.reduce((n, q) => n + q.len, 0)
  if (!all) return null
  // Pieces of one long line belong together. One line alone, such as a stroke through the page, must not decide.
  const lines = []
  for (const q of list) {
    const mid = q.at - q.m * q.along * shape
    let line = lines.findIndex((l) => Math.abs(l.mid - mid) < 0.012 && Math.abs(l.m - q.m) < 0.03)
    if (line < 0) line = lines.push({ mid, m: q.m }) - 1
    q.line = line
  }
  const weigh = (some, value) => {
    const by = new Map()
    let sum = 0
    for (const q of some) { const v = value(q); if (v > 0) { sum += v; by.set(q.line, (by.get(q.line) || 0) + v) } }
    return sum - 0.7 * Math.max(0, ...by.values())
  }
  // The tilt that most of these lines have. A line that has another tilt does not count.
  const common = (some, near) => {
    let best = null
    for (const p of some) {
      const sum = weigh(some, (q) => q.k * (1 - Math.abs(q.m - p.m) / near))
      if (!best || sum > best.sum) best = { m: p.m, sum }
    }
    if (!best) return null
    const fit = some.filter((q) => Math.abs(q.m - best.m) < near), k = fit.reduce((n, q) => n + q.k, 0)
    return { m: fit.reduce((n, q) => n + q.k * q.m, 0) / k, k: weigh(fit, (q) => q.k) }
  }
  const main = common(list.map((q) => ({ m: q.m, k: q.len, line: q.line })), 0.03).m
  // A pen stroke across the page has another tilt than the lines right around it: leave it out.
  const near = list.filter((q) => {
    if (Math.abs(q.m - main) > 0.08) return false
    const c = common(list.filter((o) => o.line !== q.line && Math.abs(o.at - q.at) < 0.12 && Math.abs(o.along - q.along) < 0.35).map((o) => ({ m: o.m, k: o.len, line: o.line })), 0.03)
    return !c || Math.abs(c.m - q.m) < 0.045
  })
  // Long lines count in every area they go through.
  const bits = near.flatMap((q) => {
    const n = Math.max(1, Math.round(q.size / 0.1))
    return Array.from({ length: n }, (_, i) => ({ m: q.m, at: q.at, along: q.along + ((i + 0.5) / n - 0.5) * q.size, len: q.len / n, line: q.line }))
  })
  const here = []
  for (let a = 0; a < ATS; a++) for (let b = 0; b < ALONGS; b++) {
    const at = a / (ATS - 1) - 0.5, along = b / (ALONGS - 1) - 0.5
    const some = bits.map((q) => ({ m: q.m, line: q.line, k: q.len * Math.exp(-(((q.at - at) / 0.05) ** 2 + ((q.along - along) / 0.1) ** 2) / 2) })).filter((q) => q.k > 0.5)
    const c = common(some, 0.018)
    here.push(c ? { m: c.m, k: Math.min(1, c.k / (all * 0.012)) } : { m: main, k: 0 })
  }
  // Areas without lines follow the areas around them.
  let tilt = here.map((q) => (q.k ? q.m : main))
  for (let turn = 0; turn < 80; turn++) tilt = tilt.map((_, i) => {
    const b = i % ALONGS, a = (i - b) / ALONGS, by = []
    if (a) by.push(tilt[i - ALONGS])
    if (a < ATS - 1) by.push(tilt[i + ALONGS])
    if (b) by.push(tilt[i - 1])
    if (b < ALONGS - 1) by.push(tilt[i + 1])
    return (here[i].k * here[i].m + 0.12 * (by.reduce((n, v) => n + v, 0) / by.length)) / (here[i].k + 0.12)
  })
  const at = (q) => tilt[Math.round((limit(q.at, -0.5, 0.5) + 0.5) * (ATS - 1)) * ALONGS + Math.round((limit(q.along, -0.5, 0.5) + 0.5) * (ALONGS - 1))]
  const fit = near.filter((q) => Math.abs(q.m - at(q)) < 0.016), len = fit.reduce((n, q) => n + q.len, 0)
  // Added up from the middle to both sides
  const mid = (ALONGS - 1) / 2, grid = new Array(tilt.length).fill(0)
  for (let a = 0; a < ATS; a++) for (const way of [1, -1]) for (let b = mid + way; b >= 0 && b < ALONGS; b += way) {
    const i = a * ALONGS + b
    grid[i] = grid[i - way] + (way * (tilt[i] + tilt[i - way])) / 2 / (ALONGS - 1)
  }
  return { grid, main, share: len / all, len, count: new Set(fit.map((q) => q.line)).size }
}
function drift(grid, at, along) {
  const a = limit((at + 0.5) * (ATS - 1), 0, ATS - 1), b = (along + 0.5) * (ALONGS - 1) // goes on in the same way outside the page
  const i = Math.min(ATS - 2, Math.floor(a)), k = limit(Math.floor(b), 0, ALONGS - 2), fa = a - i, fb = b - k, n = i * ALONGS + k
  return (grid[n] * (1 - fb) + grid[n + 1] * fb) * (1 - fa) + (grid[n + ALONGS] * (1 - fb) + grid[n + ALONGS + 1] * fb) * fa
}

const ops = {
  warmup: () => ({}),

  // Is what is printed on this flat page tilted? Looks at table lines and lines of text.
  // Gives how the lines run, for straighten(), or null when the page is straight or it is not clear.
  tilt(cv, { img }) {
    const bin = []
    const keep = (m) => { bin.push(m); return m }
    const { w, h } = img, short = Math.min(w, h)
    const done = (r) => { bin.forEach((m) => m.delete()); return r }
    const gray = keep(new cv.Mat()), ink = keep(new cv.Mat()), hough = keep(new cv.Mat())
    cv.cvtColor(keep(toMat(cv, img)), gray, cv.COLOR_RGBA2GRAY)
    cv.adaptiveThreshold(gray, ink, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, Math.round(short / 28) | 1, 14)
    const px = ink.data
    const MOST = 0.22 // about 12 degrees
    const across = [], down = []

    // Printed lines: ink almost all the way. A row of letters has gaps.
    cv.HoughLinesP(ink, hough, 1, Math.PI / 720, Math.round(short * 0.05), short * 0.07, Math.max(3, short * 0.004))
    const d = hough.data32S, segs = []
    for (let i = 0; i < Math.min(hough.rows, 1500); i++) {
      const [x0, y0, x1, y1] = d.slice(i * 4, i * 4 + 4), len = Math.hypot(x1 - x0, y1 - y0), flat = Math.abs(x1 - x0) > Math.abs(y1 - y0)
      const m = flat ? (y1 - y0) / (x1 - x0) : (x1 - x0) / (y1 - y0)
      if (Math.abs(m) > MOST) continue
      let hit = 0
      const n = Math.round(len)
      for (let k = 0; k <= n; k++) {
        const x = Math.round(x0 + ((x1 - x0) * k) / n), y = Math.round(y0 + ((y1 - y0) * k) / n)
        if (px[y * w + x] || px[(flat ? Math.max(0, y - 1) : y) * w + (flat ? x : Math.max(0, x - 1))] || px[(flat ? Math.min(h - 1, y + 1) : y) * w + (flat ? x : Math.min(w - 1, x + 1))]) hit++
      }
      const edge = flat ? Math.min(y0, y1) < h * 0.012 || Math.max(y0, y1) > h * 0.988 : Math.min(x0, x1) < w * 0.012 || Math.max(x0, x1) > w * 0.988
      if (hit < n * 0.94 || edge) continue // the edge of the paper is not print
      segs.push([x0, y0, x1, y1])
      // The same line is often found several times: count it once.
      const list = flat ? across : down, at = flat ? (y0 + y1) / 2 / h - 0.5 : (x0 + x1) / 2 / w - 0.5, along = flat ? (x0 + x1) / 2 / w - 0.5 : (y0 + y1) / 2 / h - 0.5
      const same = list.find((q) => Math.abs(q.at - at) < 0.006 && Math.abs(q.along - along) < 0.15 && Math.abs(q.m - m) < 0.02)
      const size = len / (flat ? w : h)
      if (!same) list.push({ m, at, along, len, size })
      else if (len > same.len) Object.assign(same, { m, at, along, len, size })
    }

    // Lines of text: letters that melt together into one long bar
    for (const [x0, y0, x1, y1] of segs) cv.line(ink, new cv.Point(x0, y0), new cv.Point(x1, y1), new cv.Scalar(0), Math.max(3, Math.round(short / 250)))
    const bars = keep(new cv.Mat()), ids = keep(new cv.Mat()), stats = keep(new cv.Mat()), mids = keep(new cv.Mat())
    cv.morphologyEx(ink, bars, cv.MORPH_CLOSE, keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(Math.round(short / 45), 1))))
    const count = cv.connectedComponentsWithStats(bars, ids, stats, mids)
    const lab = ids.data32S, st = stats.data32S, starts = []
    for (let k = 1; k < count; k++) {
      const [x, y, bw, bh, area] = st.slice(k * 5, k * 5 + 5)
      if (bw < short * 0.09 || bh > short * 0.06 + bw * MOST || bh * 2.5 > bw || area < bw * 2 || y < h * 0.01 || y + bh > h * 0.99) continue
      let n = 0, sx = 0, sy = 0, xx = 0, xy = 0
      for (let i = x; i < x + bw; i++) {
        let top = -1, low = -1
        for (let j = y; j < y + bh; j++) if (lab[j * w + i] === k) { if (top < 0) top = j; low = j }
        if (top < 0) continue
        const v = (top + low) / 2
        n++; sx += i; sy += v; xx += i * i; xy += i * v
      }
      const m = (n * xy - sx * sy) / (n * xx - sx * sx)
      if (!(Math.abs(m) <= MOST)) continue
      across.push({ m, at: sy / n / h - 0.5, along: sx / n / w - 0.5, len: bw * 0.4, size: bw / w })
      starts.push({ x, y: y + bh / 2 })
    }

    const total = (l) => l.reduce((n, q) => n + q.len, 0)
    if (across.length < 3 || total(across) < w * 0.7) return done({ bend: null })
    const rows = agree(across, w / h)
    if (!rows || rows.share < 0.5 || rows.count < 3) return done({ bend: null })
    let cols = total(down) > h * 0.2 ? agree(down, h / w) : null
    if (cols && (cols.share < 0.5 || cols.len < h * 0.2)) cols = null
    if (!cols) {
      // No upright lines: the place where the lines of text start shows how the page leans.
      let best = { n: 0 }
      for (const p of starts) for (const q of starts) {
        if (q.y - p.y < h * 0.12) continue
        const m = (q.x - p.x) / (q.y - p.y)
        if (Math.abs(m) > MOST) continue
        const n = starts.filter((s) => Math.abs(p.x + (s.y - p.y) * m - s.x) < w * 0.004).length
        if (n > best.n) best = { n, m }
      }
      const m = best.n >= 5 && best.n > starts.length * 0.35 ? best.m : -rows.main // or the whole page is turned
      cols = agree([{ m, at: 0, along: 0, len: 1, size: 1 }])
    }
    const bend = { rows: rows.grid, cols: cols.grid, grow: 0 }
    const moved = (u, v) => [drift(bend.cols, u, v) * h, drift(bend.rows, v, u) * w]
    let off = 0
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) { const [x, y] = moved(u, v); off = Math.max(off, Math.abs(x) / w, Math.abs(y) / h) }
    if (off < 0.005) return done({ bend: null }) // straight enough
    // Something printed close to the edge would be cut off: take a bit more in.
    let need = 0
    const lost = []
    for (let y = Math.round(h * 0.012); y < h * 0.988; y += 2) for (let x = Math.round(w * 0.012); x < w * 0.988; x += 2) {
      if (!px[y * w + x] || (x > w * 0.12 && x < w * 0.88 && y > h * 0.12 && y < h * 0.88)) continue
      const [mx, my] = moved(x / w - 0.5, y / h - 0.5), over = Math.max(Math.abs((x - mx) / w - 0.5), Math.abs((y - my) / h - 0.5)) - 0.495
      if (over > 0) lost.push(over)
    }
    if (lost.length > (w * h) / 40000) need = lost.sort((a, b) => a - b)[Math.floor(lost.length * 0.98)]
    bend.grow = Math.min(0.08, need)
    return done({ bend })
  },

  // Makes the lines that tilt() found straight. The page keeps its size. Outside the page it is white.
  straighten(cv, { img, bend }) {
    const { w, h } = img, step = 16, gw = Math.ceil(w / step) + 1, gh = Math.ceil(h / step) + 1
    const src = toMat(cv, img), out = new cv.Mat()
    const mx = new cv.Mat(gh, gw, cv.CV_32FC1), my = new cv.Mat(gh, gw, cv.CV_32FC1), fx = new cv.Mat(), fy = new cv.Mat()
    const zoom = 1 + 2 * bend.grow
    for (let j = 0, i = 0; j < gh; j++) for (let k = 0; k < gw; k++, i++) {
      const u = (((k + 0.5) * step) / w - 0.5) * zoom, v = (((j + 0.5) * step) / h - 0.5) * zoom
      let x = u, y = v // where a line across and a line down meet
      for (let t = 0; t < 6; t++) { x = u + (drift(bend.cols, u, y) * h) / w; y = v + (drift(bend.rows, v, x) * w) / h }
      mx.data32F[i] = (x + 0.5) * w - 0.5
      my.data32F[i] = (y + 0.5) * h - 0.5
    }
    // The points in between, and the last row and column only up to the edge
    const big = new cv.Size(gw * step, gh * step), rect = new cv.Rect(0, 0, w, h)
    cv.resize(mx, fx, big, 0, 0, cv.INTER_LINEAR)
    cv.resize(my, fy, big, 0, 0, cv.INTER_LINEAR)
    const cx = fx.roi(rect), cy = fy.roi(rect)
    cv.remap(src, out, cx, cy, cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255))
    const r = toImg(out)
    ;[src, out, mx, my, cx, cy, fx, fy].forEach((x) => x.delete())
    return { img: r }
  },

  // Finds the paper. Returns corners as 0..1 of the image, or null.
  // sure = every edge is clear. look = a small picture of the page, to notice when a new page is shown.
  detect(cv, { img, look }) {
    const bin = []
    const keep = (m) => { bin.push(m); return m }
    const { w, h } = img
    const src = keep(toMat(cv, img))
    const soft = keep(new cv.Mat())
    cv.GaussianBlur(src, soft, new cv.Size(5, 5), 0)
    const judge = edgeJudge(new Uint8Array(soft.data), w, h)
    const found = [] // possible pages
    const lines = [] // possible page edges: { l: line, len }

    const addLine = (a, b, len, turnNo) => {
      const l = lineOf(a, b)
      const same = lines.find((q) => {
        const turn = Math.abs(q.l[0] * l[0] + q.l[1] * l[1])
        return turn > 0.998 && [a, b].every((k) => Math.abs(q.l[0] * k.x + q.l[1] * k.y - q.l[2]) < 3)
      })
      // An edge that is seen in several ways still counts once, or strong text would beat a faint paper edge.
      if (same) same.by[turnNo] = (same.by[turnNo] || 0) + len
      else lines.push({ l, by: { [turnNo]: len } })
    }
    const addQuad = (pts) => {
      if (pts.some((p) => !p || p.x < -w * 0.03 || p.y < -h * 0.03 || p.x > w * 1.03 || p.y > h * 1.03)) return
      const p = sortCorners(pts.map((q) => ({ x: limit(q.x, 0, w - 1), y: limit(q.y, 0, h - 1) })))
      const s = judge.score(p)
      if (s && s.weakest > 0.15) found.push({ p, ...s })
    }

    const tryMask = (mask) => {
      const contours = new cv.MatVector()
      const tree = new cv.Mat()
      cv.findContours(mask, contours, tree, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
      for (let i = 0; i < contours.size(); i++) {
        const c = contours.get(i)
        const hull = new cv.Mat()
        cv.convexHull(c, hull)
        const area = cv.contourArea(hull)
        if (area > w * h * 0.05 && area < w * h * 0.985) {
          const len = cv.arcLength(hull, true)
          for (const eps of [0.008, 0.02, 0.035, 0.05]) {
            const poly = new cv.Mat()
            cv.approxPolyDP(hull, poly, eps * len, true)
            const pts = []
            for (let k = 0; k < poly.rows; k++) pts.push({ x: poly.data32S[k * 2], y: poly.data32S[k * 2 + 1] })
            poly.delete()
            if (pts.length === 4) { addQuad(pts); break }
            if (pts.length < 4 || pts.length > 8) continue
            // More than 4 sides, as with a folded corner: make the 4 longest ones meet.
            const four = pts.map((a, k) => ({ k, a, b: pts[(k + 1) % pts.length] })).sort((m, n) => dist(n.a, n.b) - dist(m.a, m.b)).slice(0, 4).sort((m, n) => m.k - n.k)
            const ls = four.map((q) => lineOf(q.a, q.b))
            addQuad(ls.map((l, k) => meet(ls[(k + 3) % 4], l)))
          }
        }
        hull.delete()
        c.delete()
      }
      contours.delete()
      tree.delete()
    }

    const rgb = keep(new cv.Mat())
    const hsv = keep(new cv.Mat())
    const gray = keep(new cv.Mat())
    cv.cvtColor(soft, gray, cv.COLOR_RGBA2GRAY)
    cv.cvtColor(soft, rgb, cv.COLOR_RGBA2RGB)
    cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV)
    const hsvParts = keep(new cv.MatVector())
    cv.split(hsv, hsvParts)
    const sat = keep(hsvParts.get(1))
    const kernel = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)))
    const close = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9)))
    const mask = keep(new cv.Mat())
    const hough = keep(new cv.Mat())

    for (const ch of [gray, sat]) {
      const otsu = cv.threshold(ch, mask, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU)
      // Closing wipes the printed text, so only the sheet itself is left.
      cv.morphologyEx(mask, mask, ch === gray ? cv.MORPH_CLOSE : cv.MORPH_OPEN, close)
      tryMask(mask)
      cv.Canny(ch, mask, Math.max(12, otsu * 0.25), Math.max(36, otsu * 0.6))
      cv.dilate(mask, mask, kernel)
      tryMask(mask)
    }
    // Long straight edges, also very faint ones: white paper on a white table.
    const short = Math.min(w, h)
    for (const [ch, lo, hi, turnNo] of [[gray, 6, 16, 0], [sat, 30, 80, 2], [gray, 40, 100, 1]].slice(0, look ? 2 : 3)) {
      cv.Canny(ch, mask, lo, hi)
      cv.HoughLinesP(mask, hough, 1, Math.PI / (look ? 120 : 180), 28, short * 0.14, 6)
      const d = hough.data32S
      const segs = []
      for (let i = 0; i < hough.rows; i++) segs.push([{ x: d[i * 4], y: d[i * 4 + 1] }, { x: d[i * 4 + 2], y: d[i * 4 + 3] }])
      segs.map((s) => [...s, dist(s[0], s[1])]).sort((a, b) => b[2] - a[2]).slice(0, 80).forEach(([a, b, len]) => addLine(a, b, len * judge.plain(a, b) ** 4, turnNo))
    }
    for (const q of lines) q.len = Math.max(...Object.values(q.by))
    lines.sort((a, b) => b.len - a.len)
    const along = (q) => Math.abs(q.l[0] * lines[0].l[0] + q.l[1] * lines[0].l[1]) > 0.7
    const most = look ? 7 : 10
    const top = [...lines.filter(along).slice(0, most), ...lines.filter((q) => !along(q)).slice(0, most)].map((q) => q.l)
    const pairs = []
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
      const a = top[i], b = top[j], turn = a[0] * b[0] + a[1] * b[1]
      if (Math.abs(turn) < 0.75) continue
      // How far apart they are in the middle of the photo
      const away = Math.abs((a[2] - a[0] * w / 2 - a[1] * h / 2) - Math.sign(turn) * (b[2] - b[0] * w / 2 - b[1] * h / 2))
      if (away > short * 0.15) pairs.push([a, b])
    }
    for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
      const [a, b] = pairs[i], [c, d] = pairs[j]
      if (Math.abs(a[0] * c[0] + a[1] * c[1]) > 0.55) continue
      addQuad([meet(a, c), meet(c, b), meet(b, d), meet(d, a)])
    }

    // The best few are moved onto the real edges and judged again.
    let best = null
    const good = []
    for (const q of found.sort((a, b) => b.value - a.value).slice(0, look ? 4 : 10)) {
      let p = q.p
      for (const reach of [6, 3]) p = judge.refine(p, q.usual, reach)
      for (const c of [p, q.p]) {
        const s = judge.score(c)
        if (!s || s.weakest < 0.35 || s.mean < 0.6 || s.calm < 0.78 || (s.usual < 14 && s.weakest < 0.75)) continue
        good.push({ ...s, p: c })
        if (!best || s.value > best.value * 1.001) best = good.at(-1)
      }
    }
    // A dark band at one end (the header of an ID card) belongs to the page: same two corners, only longer.
    for (const q of good) {
      const moved = q.p.map((k, i) => dist(k, best.p[i]) > short * 0.02)
      if (moved.filter(Boolean).length !== 2 || areaOf(q.p) < areaOf(best.p) || areaOf(q.p) > areaOf(best.p) * 1.7 || q.weakest < 0.7 || q.mean < 0.8 || q.calm < 0.8) continue
      // The longer part must have clear edges of its own.
      const longer = q.p.flatMap((k, i) => {
        if (!moved[i]) return []
        const s = moved[(i + 1) % 4] ? judge.side(best.p[i], k) : judge.side(k, best.p[i])
        return s ? s.steps : [0]
      })
      if (longer.filter((d) => d > best.usual * 0.3).length > longer.length * 0.85) best = q
    }
    let sure = !!best && best.weakest > 0.75 && best.mean > 0.9 && best.calm > 0.84 && (best.usual > 12 || best.weakest > 0.95)
    if (best && !look && best.mean < 0.985) {
      const p = judge.cover(best.p, best.usual)
      if (p.some((k, i) => dist(k, best.p[i]) > short * 0.01)) sure = false
      best.p = p
    }
    let seen = null
    if (best && look) {
      const [a, b, c, d] = best.p, g = gray.data
      seen = new Uint8Array(96 * 128)
      for (let y = 0, i = 0; y < 128; y++) for (let x = 0; x < 96; x++, i++) {
        const u = 0.05 + (0.9 * x) / 95, v = 0.05 + (0.9 * y) / 127
        const px = (a.x * (1 - u) + b.x * u) * (1 - v) + (d.x * (1 - u) + c.x * u) * v
        const py = (a.y * (1 - u) + b.y * u) * (1 - v) + (d.y * (1 - u) + c.y * u) * v
        seen[i] = g[Math.round(py) * w + Math.round(px)]
      }
    }
    bin.forEach((m) => m.delete())
    if (!best) return { corners: null }
    return { corners: best.p.map((p) => ({ x: p.x / (w - 1), y: p.y / (h - 1) })), sure, seen }
  },

  // How sharp the letters are: about 0.5 and up is crisp, under 0.3 is blurry. null = nothing to judge.
  sharpness(cv, { img }) {
    const { w, h } = img
    const src = toMat(cv, img), gray = new cv.Mat()
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)
    cv.GaussianBlur(gray, gray, new cv.Size(3, 3), 0)
    const g = gray.data
    // Across and down apart: a shaky photo is only blurry one way.
    const ways = [[1, w], [w, 1]].map(([go, next]) => {
      const list = []
      const R = 7
      for (let y = 10; y < h - 10; y += 5) for (let x = 10; x < w - 10; x += 5) {
        let i = y * w + x, lo = 255, hi = 0, most = 0
        for (let k = -R; k <= R; k++) {
          const v = g[i + k * go]
          if (v < lo) lo = v
          if (v > hi) hi = v
          const s = Math.abs(g[i + (k + 1) * go] - g[i + (k - 1) * go])
          if (s > most) most = s
        }
        if (hi - lo > 45) list.push(most / (hi - lo))
      }
      return list.length > 150 ? list.sort((a, b) => a - b)[Math.floor(list.length * 0.6)] : null
    }).filter((v) => v !== null)
    ;[src, gray].forEach((m) => m.delete())
    return { value: ways.length ? Math.min(...ways) : null }
  },

  // Cuts out the page and makes it flat.
  warp(cv, { img, corners, real }) {
    const src = toMat(cv, img)
    const [a, b, c, d] = corners.map((p) => ({ x: p.x * (img.w - 1), y: p.y * (img.h - 1) }))
    let w = Math.max(40, Math.round(Math.max(dist(a, b), dist(d, c))))
    let h = Math.max(40, Math.round(Math.max(dist(a, d), dist(b, c))))
    const from = cv.matFromArray(4, 1, cv.CV_32FC2, [a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y])
    // Trim a hair off each side so no strip of the table shows. Not when the whole photo is used.
    const whole = corners.every((p) => (p.x === 0 || p.x === 1) && (p.y === 0 || p.y === 1))
    // A tilted photo makes one direction look too short: stretch it back.
    const ratio = real && !whole && trueRatio([a, b, c, d], img.w, img.h)
    if (ratio && Math.abs(Math.log((w / h) / ratio)) < 0.9) {
      if (w / h > ratio) h = Math.min(4000, Math.round(w / ratio))
      else w = Math.min(4000, Math.round(h * ratio))
    }
    const t = whole ? 0 : Math.round(Math.max(w, h) * 0.005)
    const to = cv.matFromArray(4, 1, cv.CV_32FC2, [-t, -t, w - 1 + t, -t, w - 1 + t, h - 1 + t, -t, h - 1 + t])
    const m = cv.getPerspectiveTransform(from, to)
    const out = new cv.Mat()
    cv.warpPerspective(src, out, m, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_REPLICATE)
    const r = toImg(out)
    ;[src, from, to, m, out].forEach((x) => x.delete())
    return { img: r }
  },

  filter(cv, { img, name }) {
    const bin = []
    const keep = (m) => { bin.push(m); return m }
    const src = keep(toMat(cv, img))
    const out = keep(new cv.Mat())
    const long = Math.max(img.w, img.h)

    // Paper brightness without the ink: dividing by it removes shadows and yellow light.
    const paperOf = (ch) => {
      const raw = keep(new cv.Mat())
      const k = Math.min(1, 480 / long)
      cv.resize(ch, raw, new cv.Size(Math.max(8, Math.round(img.w * k)), Math.max(8, Math.round(img.h * k))), 0, 0, cv.INTER_AREA)
      const se = keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(15, 15)))
      const small = keep(new cv.Mat())
      cv.dilate(raw, small, se)
      cv.medianBlur(small, small, 31)
      return { raw, small, white: Uint8Array.from(small.data).sort()[Math.floor(small.data.length * 0.85)] }
    }
    const allGray = keep(new cv.Mat())
    cv.cvtColor(src, allGray, cv.COLOR_RGBA2GRAY)
    const whole = paperOf(allGray)
    const shade = findShade(whole)
    // Where the paper is measured closely: a shadow and the soft edge around it, 0..255. Not a dark print next to it.
    const near = shade.includes(1) && keep(new cv.Mat(whole.small.rows, whole.small.cols, cv.CV_8UC1))
    if (near) {
      const n = near.data, s = whole.small.data
      for (let i = 0; i < n.length; i++) n[i] = shade[i] ? 255 : 0
      cv.dilate(near, near, keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(41, 41))))
      for (let i = 0; i < n.length; i++) if (!shade[i] && s[i] < whole.white * 0.7) n[i] = 0
      cv.GaussianBlur(near, near, new cv.Size(9, 9), 0)
    }
    const flatten = (ch) => {
      const { raw, small, white } = paperOf(ch)
      // Big solid areas (a dark header, a logo) are not paper: keep them dark. A shadow is paper: make it light.
      const s = small.data
      for (let i = 0; i < s.length; i++) s[i] = Math.max(s[i], white * (shade[i] ? 0.1 : 0.7))
      cv.GaussianBlur(small, small, new cv.Size(31, 31), 0)
      if (near) {
        // The smooth estimate is too bright on the fading edge of a shadow, which left a black rim.
        // Closing only wipes the letters, so this one follows the shadow. A bit lower, to hide the noise of dark paper.
        const close = keep(new cv.Mat())
        cv.morphologyEx(raw, close, cv.MORPH_CLOSE, keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(13, 13))))
        cv.medianBlur(close, close, 5)
        cv.GaussianBlur(close, close, new cv.Size(5, 5), 0)
        const p = small.data, c = close.data, n = near.data
        for (let i = 0; i < p.length; i++) if (n[i]) {
          const deep = 1 - Math.min(1, c[i] / white)
          p[i] = (p[i] * (255 - n[i]) + Math.max(8, c[i] * (1 - 0.18 * deep)) * n[i]) / 255
        }
      }
      const paper = keep(new cv.Mat())
      cv.resize(small, paper, new cv.Size(img.w, img.h), 0, 0, cv.INTER_LINEAR)
      const flat = keep(new cv.Mat())
      cv.divide(ch, paper, flat, 255)
      return flat
    }
    // Stretch: anything darker than lo is black, lighter than hi is white.
    const levels = (m, lo, hi) => m.convertTo(m, -1, 255 / (hi - lo), (-lo * 255) / (hi - lo))

    if (name === 'magic') {
      const parts = keep(new cv.MatVector())
      cv.split(src, parts)
      const done = keep(new cv.MatVector())
      for (let i = 0; i < 3; i++) {
        const ch = keep(parts.get(i))
        const flat = flatten(ch)
        levels(flat, 45, 232)
        done.push_back(flat)
      }
      const alpha = keep(parts.get(3))
      done.push_back(alpha)
      cv.merge(done, out)
    } else {
      const flat = flatten(allGray)
      if (name === 'gray') {
        levels(flat, 20, 245)
        cv.cvtColor(flat, out, cv.COLOR_GRAY2RGBA)
      } else {
        // Black or white is decided halfway between the paper and the ink nearby, so thin small letters stay thin.
        cv.GaussianBlur(flat, flat, new cv.Size(3, 3), 0)
        const f = flat.data
        const jumps = []
        for (let i = img.w * 2 + 5; i < f.length - img.w * 2; i += 97) jumps.push(Math.abs(f[i] - (f[i - 3] + f[i + 3]) / 2))
        const grain = median(jumps) * 1.2 // of a dark, noisy photo
        const ink = keep(new cv.Mat()), page = keep(new cv.Mat())
        const reach = Math.max(9, Math.round(long / 90)) | 1
        const near = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(reach, reach)))
        cv.erode(flat, ink, near)
        cv.blur(ink, ink, new cv.Size(reach, reach))
        cv.dilate(flat, page, near)
        cv.blur(page, page, new cv.Size(reach, reach))
        const mask = keep(new cv.Mat(img.h, img.w, cv.CV_8UC1))
        const n = ink.data, m = mask.data, now = flat.data, light = page.data
        const least = Math.max(34, grain * 7)
        for (let i = 0; i < m.length; i++) {
          const paper = limit(light[i], 190, 250) // never lower, so solid black areas stay black
          const cut = paper - Math.max(least, (paper - n[i]) * 0.54)
          m[i] = limit(128 + (now[i] - cut) * 5, 0, 255)
        }
        cv.cvtColor(mask, out, cv.COLOR_GRAY2RGBA)
      }
    }
    const r = toImg(out)
    bin.forEach((m) => m.delete())
    return { img: r }
  },
}

self.onmessage = async (e) => {
  const { id, op, ...args } = e.data
  try {
    await loadCv()
    const r = ops[op](self.cvReady, args)
    self.postMessage({ id, ...r }, r.img ? [r.img.data] : [])
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) })
  }
}
