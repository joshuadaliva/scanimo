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

const ops = {
  warmup: () => ({}),

  // Finds the paper. Returns corners as 0..1 of the image, or null.
  detect(cv, { img }) {
    const bin = []
    const keep = (m) => { bin.push(m); return m }
    const src = keep(toMat(cv, img))
    const frame = img.w * img.h
    let best = null

    // inset: edge masks are a bit fatter than the sheet, so pull their corners in.
    const tryMask = (mask, inset = 0) => {
      const contours = new cv.MatVector()
      const tree = new cv.Mat()
      cv.findContours(mask, contours, tree, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
      for (let i = 0; i < contours.size(); i++) {
        const c = contours.get(i)
        const hull = new cv.Mat()
        cv.convexHull(c, hull)
        const area = cv.contourArea(hull)
        if (area > frame * 0.12 && area < frame * 0.985) {
          const len = cv.arcLength(hull, true)
          for (const eps of [0.02, 0.035, 0.05]) {
            const poly = new cv.Mat()
            cv.approxPolyDP(hull, poly, eps * len, true)
            const pts = []
            if (poly.rows === 4) for (let k = 0; k < 4; k++) pts.push({ x: poly.data32S[k * 2], y: poly.data32S[k * 2 + 1] })
            const polyArea = pts.length ? cv.contourArea(poly) : 0
            poly.delete()
            if (!pts.length) continue
            const sorted = sortCorners(pts)
            const angle = worstAngle(sorted)
            const touching = sorted.filter((q) => q.x < 3 || q.y < 3 || q.x > img.w - 4 || q.y > img.h - 4).length
            if (angle < 0.5 && touching < 3) {
              const fit = Math.min(area, polyArea) / Math.max(area, polyArea)
              const score = (polyArea / frame) * fit * (1 - angle * 0.6) * (1 - touching * 0.15)
              if (!best || score > best.score) best = { score, inset, corners: sorted }
            }
            break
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
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB)
    cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV)
    const hsvParts = keep(new cv.MatVector())
    cv.split(hsv, hsvParts)
    const sat = keep(hsvParts.get(1))
    const kernel = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)))
    const close = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9)))
    const work = keep(new cv.Mat())
    const mask = keep(new cv.Mat())

    for (const ch of [gray, sat]) {
      cv.GaussianBlur(ch, work, new cv.Size(5, 5), 0)
      const otsu = cv.threshold(work, mask, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU)
      // Closing wipes the printed text, so only the sheet itself is left.
      cv.morphologyEx(mask, mask, ch === gray ? cv.MORPH_CLOSE : cv.MORPH_OPEN, close)
      tryMask(mask)
      cv.Canny(work, mask, Math.max(12, otsu * 0.25), Math.max(36, otsu * 0.6))
      cv.dilate(mask, mask, kernel)
      tryMask(mask, 2)
    }
    bin.forEach((m) => m.delete())
    if (!best) return { corners: null }
    const cx = best.corners.reduce((n, p) => n + p.x, 0) / 4
    const cy = best.corners.reduce((n, p) => n + p.y, 0) / 4
    return {
      corners: best.corners.map((p) => ({
        x: (p.x - Math.sign(p.x - cx) * best.inset) / (img.w - 1),
        y: (p.y - Math.sign(p.y - cy) * best.inset) / (img.h - 1),
      })),
    }
  },

  // Cuts out the page and makes it flat.
  warp(cv, { img, corners }) {
    const src = toMat(cv, img)
    const [a, b, c, d] = corners.map((p) => ({ x: p.x * (img.w - 1), y: p.y * (img.h - 1) }))
    const w = Math.max(40, Math.round(Math.max(dist(a, b), dist(d, c))))
    const h = Math.max(40, Math.round(Math.max(dist(a, d), dist(b, c))))
    const from = cv.matFromArray(4, 1, cv.CV_32FC2, [a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y])
    // Trim a hair off each side so no strip of the table shows. Not when the whole photo is used.
    const whole = corners.every((p) => (p.x === 0 || p.x === 1) && (p.y === 0 || p.y === 1))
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
    const flatten = (ch) => {
      const small = keep(new cv.Mat())
      const k = Math.min(1, 480 / long)
      cv.resize(ch, small, new cv.Size(Math.max(8, Math.round(img.w * k)), Math.max(8, Math.round(img.h * k))), 0, 0, cv.INTER_AREA)
      const se = keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(15, 15)))
      cv.dilate(small, small, se)
      cv.medianBlur(small, small, 31)
      // Big solid areas (a dark header, a logo) are not paper: keep them dark.
      const sorted = Uint8Array.from(small.data).sort()
      const floor = keep(new cv.Mat(small.rows, small.cols, cv.CV_8UC1, new cv.Scalar(sorted[Math.floor(sorted.length * 0.85)] * 0.7)))
      cv.max(small, floor, small)
      cv.GaussianBlur(small, small, new cv.Size(31, 31), 0)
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
      const gray = keep(new cv.Mat())
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)
      const flat = flatten(gray)
      if (name === 'gray') {
        levels(flat, 20, 245)
        cv.cvtColor(flat, out, cv.COLOR_GRAY2RGBA)
      } else {
        const mask = keep(new cv.Mat())
        const block = Math.max(15, Math.round(long / 45)) | 1
        cv.GaussianBlur(flat, flat, new cv.Size(3, 3), 0)
        cv.adaptiveThreshold(flat, mask, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, 14)
        // Fills solid black areas, which the line above would leave hollow.
        const solid = keep(new cv.Mat())
        cv.threshold(flat, solid, 130, 255, cv.THRESH_BINARY)
        cv.bitwise_and(mask, solid, mask)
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
