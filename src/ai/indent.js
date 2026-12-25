// Measures in the scan how far the first line of a paragraph starts to the right of the others.
// img: the left part of the paragraph { data, width, height }. rows: { y0, y1 } of the letters in each line. size: letter size, in pixels.
// Gives pixels, or 0 when there is no clear indent.
export function measureIndent({ data: d, width: w, height: h }, rows, size) {
  if (rows.length < 2) return 0
  const start = ({ y0, y1 }) => {
    const [a, b] = [Math.max(0, Math.round(y0)), Math.min(h, Math.round(y1))]
    if (b - a < 3) return null
    const all = []
    for (let y = a; y < b; y++) for (let x = 0; x < w; x++) all.push(d[(y * w + x) * 4 + 1])
    const paper = [...all].sort((p, q) => p - q)[Math.floor(all.length * 0.9)]
    const dark = Array(w).fill(0)
    all.forEach((v, i) => { if (v < paper * 0.62) dark[i % w]++ })
    // A letter has more ink than a speck of dirt.
    const wide = Math.max(2, Math.round(size * 0.45))
    let sum = 0
    for (let x = 0; x < w + wide; x++) {
      sum += (dark[x] || 0) - (dark[x - wide] || 0)
      if (sum > (b - a) * size * 0.05 && sum > 4) { for (let k = Math.max(0, x - wide + 1); k < w; k++) if (dark[k]) return k }
    }
    return null
  }
  const first = start(rows[0])
  const rest = rows.slice(1).map(start).filter((v) => v !== null).sort((a, b) => a - b)
  if (first === null || !rest.length) return 0
  const left = rest[(rest.length - 1) >> 1]
  if (rest.filter((v) => Math.abs(v - left) < size * 0.6).length < rest.length * 0.6) return 0
  return first - left > size ? first - left : 0
}
