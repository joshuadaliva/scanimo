// On a tilted page the AI sometimes reads two table rows as one text ("A-12" over "A-13").
// Such a text is split, so every row gets its own words back. Boxes are Gemini's: [ymin, xmin, ymax, xmax], 0..1000.
export function splitRows({ texts = [], tables = [] }) {
  const lined = tables.filter((t) => ['all', 'rows', undefined].includes(t.border) && t.row_edges?.length > 2 && t.col_edges?.length > 1).map((t) => {
    const ys = [...new Set(t.row_edges)].sort((a, b) => a - b), xs = [...new Set(t.col_edges)].sort((a, b) => a - b)
    // Rows that belong to one merged cell
    const merged = (row, col) => (t.cells || []).find((c) => row >= c.row && row < c.row + Math.max(1, c.row_span || 1) && col >= c.col && col < c.col + Math.max(1, c.col_span || 1) && ((c.row_span || 1) > 1 || (c.col_span || 1) > 1))
    const at = (list, v) => list.findIndex((e, i) => i < list.length - 1 && v >= e && v < list[i + 1])
    return { ys, xs, cell: (x, y) => { const row = at(ys, y), col = at(xs, x); if (row < 0 || col < 0) return null; const m = merged(row, col); return { row: m ? m.row : row, col: m ? m.col : col, span: m ? m.row_span || 1 : 1, own: row } } }
  })
  if (!lined.length) return texts
  const box = (t) => (Array.isArray(t.box_2d) && t.box_2d.length === 4 ? { y0: Math.min(t.box_2d[0], t.box_2d[2]), y1: Math.max(t.box_2d[0], t.box_2d[2]), x0: Math.min(t.box_2d[1], t.box_2d[3]), x1: Math.max(t.box_2d[1], t.box_2d[3]) } : null)
  const linesOf = (t) => String(t.text ?? '').replace(/(?:\\r)?\\n/g, '\n').replace(/\r/g, '').replace(/^\n+|\n+$/g, '').split('\n')
  const singles = texts.filter((t) => box(t) && linesOf(t).length === 1).map((t) => box(t).y1 - box(t).y0).sort((a, b) => a - b)
  const usual = singles.length ? singles[singles.length >> 1] : 12

  return texts.flatMap((t) => {
    const b = box(t)
    const grid = b && lined.find((g) => g.cell((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2))
    if (!grid) return [t]
    let lines = linesOf(t)
    const x = (b.x0 + b.x1) / 2
    const inside = grid.ys.slice(1).map((y, i) => ({ i, y0: grid.ys[i], y1: y })).filter((r) => (r.y0 + r.y1) / 2 > b.y0 && (r.y0 + r.y1) / 2 < b.y1)
    // Two rows without a line break between them: one word for each row
    if (lines.length === 1 && inside.length > 1 && lines[0].trim().split(/\s+/).length === inside.length) lines = lines[0].trim().split(/\s+/)
    if (lines.length < 2) return [t]
    const high = Math.min(usual, (b.y1 - b.y0) / lines.length)
    const mid = (i) => b.y0 + high / 2 + (i * (b.y1 - b.y0 - high)) / (lines.length - 1)
    const groups = []
    for (let i = 0; i < lines.length; i++) {
      const c = grid.cell(x, mid(i))
      if (!c || c.span > 1) return [t]
      if (groups.at(-1)?.row === c.row) groups.at(-1).to = i
      else groups.push({ row: c.row, from: i, to: i })
    }
    if (groups.length < 2) return [t]
    // Every line must be well inside its row. A box that is only a little too tall is not two rows.
    const clear = (i) => { const r = grid.cell(x, mid(i)).own; return mid(i) - grid.ys[r] > high * 0.3 && grid.ys[r + 1] - mid(i) > high * 0.3 }
    if (!lines.every((_, i) => clear(i))) return [t]
    // The rows it reaches into have no words of their own in this column.
    const col = grid.cell(x, mid(0)).col
    if (texts.some((o) => { const a = o !== t && box(o); const c = a && grid.cell((a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2); return c && c.col === col && groups.some((g) => g.row === c.row) })) return [t]

    let open = [] // <b>, <i> and <u> that go on in the next row
    return groups.map((g) => {
      const words = lines.slice(g.from, g.to + 1).join('\n')
      const start = open.map((k) => `<${k}>`).join('')
      for (const [, end, k] of words.matchAll(/<(\/?)([biu])>/g)) open = end ? open.filter((o) => o !== k) : [...open, k]
      return { ...t, text: start + words + [...open].reverse().map((k) => `</${k}>`).join(''), box_2d: [mid(g.from) - high / 2, b.x0, mid(g.to) + high / 2, b.x1] }
    })
  })
}
