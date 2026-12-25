// Words right beside a logo belong to it: no font here looks like theirs, so they stay in its picture.
// Boxes are Gemini's: [ymin, xmin, ymax, xmax], 0..1000. page = { w, h } gives the real shape.
const LONGEST = 60 // characters in one line

// Gives Map logo -> { box, texts } with a box that holds both.
export function logoWords({ texts = [], images = [], tables = [] }, page) {
  const flat = (b) => (Array.isArray(b) && b.length === 4
    ? { x0: Math.min(b[1], b[3]) * page.w, x1: Math.max(b[1], b[3]) * page.w, y0: Math.min(b[0], b[2]) * page.h, y1: Math.max(b[0], b[2]) * page.h } : null)
  const over = (a, b, k) => Math.min(a[`${k}1`], b[`${k}1`]) - Math.max(a[`${k}0`], b[`${k}0`])
  const grids = tables.filter((t) => t.border !== 'none' && t.col_edges?.length > 1 && t.row_edges?.length > 1).map((t) => flat([Math.min(...t.row_edges), Math.min(...t.col_edges), Math.max(...t.row_edges), Math.max(...t.col_edges)]))
  const words = texts.map((t) => {
    const r = flat(t.box_2d)
    const lines = String(t.text ?? '').replace(/\\n/g, '\n').replace(/<\/?[biu]>/g, '').split('\n')
    return r && { t, r, n: lines.length, line: (r.y1 - r.y0) / lines.length, long: Math.max(...lines.map((l) => l.trim().length)) }
  }).filter((a) => a && a.long && a.long <= LONGEST && !grids.some((g) => over(a.r, g, 'x') > 0 && over(a.r, g, 'y') > 0.5 * (a.r.y1 - a.r.y0)))

  const found = []
  for (const image of images) {
    const logo = image.kind === 'logo' && flat(image.box_2d)
    if (!logo) continue
    const h = logo.y1 - logo.y0, w = logo.x1 - logo.x0
    if (h > 250 * page.h) continue // not a logo but half a page: its words must stay editable
    const own = words.filter(({ r }) => over(r, logo, 'x') > 0.8 * (r.x1 - r.x0) && over(r, logo, 'y') > 0.8 * (r.y1 - r.y0))
    if (own.length) found.push({ image, logo, list: own, far: 0 })
    for (const right of [true, false]) {
      const far = ({ r }) => (right ? r.x0 - logo.x1 : logo.x0 - r.x1)
      const side = words.filter((a) => !own.includes(a) && far(a) > -0.15 * w).sort((a, b) => far(a) - far(b))
      const level = side.filter(({ r }) => (r.y0 + r.y1) / 2 > logo.y0 - 0.2 * h && (r.y0 + r.y1) / 2 < logo.y1 + 0.2 * h)
      if (!level.length || h < 1.8 * level[0].line) continue // a small icon in front of a line of text
      // All the lines at the height of the logo that stand above each other, and one that follows closely
      const list = [level[0]]
      for (let i = 0; i < list.length; i++) for (const a of side) {
        if (!list.includes(a) && over(a.r, list[i].r, 'x') > 0 && (level.includes(a) || -over(a.r, list[i].r, 'y') < 0.8 * Math.min(a.line, list[i].line))) list.push(a)
      }
      const y0 = Math.min(...list.map((a) => a.r.y0)), y1 = Math.max(...list.map((a) => a.r.y1))
      // One line further away: a letterhead of its own, such as centered lines between two logos.
      if (list.some((a) => far(a) > 0.3 * h) || y1 - y0 > 1.6 * h || list.reduce((n, a) => n + a.n, 0) > 6) continue
      found.push({ image, logo, list, far: far(list[0]) })
    }
  }
  const taken = new Set()
  const out = new Map()
  for (const { image, list } of found.sort((a, b) => a.far - b.far)) {
    if (list.some((a) => taken.has(a.t))) continue
    list.forEach((a) => taken.add(a.t))
    const b = out.get(image) || { box: [Math.min(image.box_2d[0], image.box_2d[2]), Math.min(image.box_2d[1], image.box_2d[3]), Math.max(image.box_2d[0], image.box_2d[2]), Math.max(image.box_2d[1], image.box_2d[3])], texts: [] }
    for (const { t } of list) {
      const [a, c, d, e] = t.box_2d
      b.box = [Math.min(b.box[0], a, d), Math.min(b.box[1], c, e), Math.max(b.box[2], a, d), Math.max(b.box[3], c, e)]
      b.texts.push(t)
    }
    out.set(image, b)
  }
  return out
}
