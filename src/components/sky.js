// Draws Paper Stack: flat sheets of paper in a sky that goes from day to night on the way up.
// Everything is measured in units. The field is 360 wide and stays in the middle of a wider screen.
import { FIELD } from '../stack'

export const WIDE = 360
const HIGH = 27 // a sheet and the gap above it
const LIFT = 20 // how far above the stack the next sheet moves
const FALL = 0.12, BOUNCE = 0.2 // seconds
const WAIT = 0.06 // seconds before the next sheet may move, when it is shown already
const NIGHT = [14, 22] // sheets: the first star, all stars

// The sky for every 5 sheets, its top and its bottom
const SKY = [['#f3f6ff', '#c6d3ff'], ['#d9e4ff', '#8fa8fb'], ['#a9bdfd', '#4a68ea'], ['#5573ee', '#2340c9'], ['#2b41b8', '#16246e'], ['#17214f', '#0c111d'], ['#0f1530', '#0a0e19']]
// Sheets that are easy to see in front of it. Every fifth sheet is marker yellow.
const DAY = ['#2340e0', '#4463ee', '#3151e8', '#5876f4'], NOON = ['#ffffff', '#e6ecff', '#dbe4ff', '#e6ecff'], LATE = ['#ffffff', '#c3d0ff', '#8fa8fb', '#5f7ff5']
const DARK = new Set([...DAY, '#5f7ff5'])
const sheetColor = (i) => { i = Math.abs(i); return i % 5 === 4 ? '#ffe45c' : (i < 5 ? DAY : i < 23 ? NOON : LATE)[(i - Math.floor(i / 5)) % 4] }
export const whiteText = (up) => up > 14 // from here on it is easier to read than dark text

const clamp = (v) => Math.max(0, Math.min(1, v))
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const blend = (a, b, t) => { const p = rgb(a), q = rgb(b); return p.map((v, i) => Math.round(v + (q[i] - v) * t)).join() }
function skyAt(up) {
  const k = Math.max(0, Math.min(SKY.length - 1.001, up / 5)), i = Math.floor(k)
  return [0, 1].map((side) => blend(SKY[i][side], SKY[i + 1][side], k - i))
}

// Always the same small papers and stars. Wide screens show more of them.
const papers = [], stars = []
{
  let seed = 5
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 90; i++) papers.push({ x: (Math.floor(i / 22) + r()) * WIDE, h: r() * 1500 + 60, size: 0.5 + r() * 0.7, turn: r() * 6, speed: 0.6 + r() })
  for (let i = 0; i < 400; i++) stars.push({ x: (Math.floor(i / 90) + r()) * WIDE, y: r() * 700, r: 0.5 + r(), turn: r() * 6 })
}

const shape = (c, x, y, w, h, r) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); else c.rect(x, y, w, h) /* an older phone */ }
function sheet(c, x, foot, w, i, squash = 1) {
  const h = (HIGH - 2) * squash, color = sheetColor(i), dark = DARK.has(color), mid = foot - h / 2
  c.fillStyle = color
  shape(c, x, foot - h, w, h, 5); c.fill()
  if (w < 34) return
  // A title and a line of text
  const title = Math.min(26, w * 0.2), from = x + 11 + title + 8, room = x + w - 11 - from
  c.fillStyle = dark ? '#ffffff' : '#2340e0'
  shape(c, x + 11, mid - 2.5, title, 5, 2.5); c.fill()
  if (room < 14) return
  c.fillStyle = dark ? 'rgba(255,255,255,.45)' : 'rgba(18,25,43,.2)'
  shape(c, from, mid - 2, room * [0.95, 0.7, 0.85][Math.abs(i) % 3], 4, 2); c.fill()
}

// W, H = the size of the picture. time = seconds, for everything that floats. up = how high the sky is.
// camera = how many sheets are below the top of the picture's stack. land = seconds since the last drop.
// piece = what was cut off: { x, w, i, side, t 0..1 }. next = seconds until the moving sheet starts. calm = without animations.
export function drawGame(c, { W, H, time, up, camera, game, land, piece, next, calm }) {
  if (calm) { time = 0; land = 9; piece = null }
  const [top, bottom] = skyAt(up), left = (W - WIDE) / 2
  const sky = c.createLinearGradient(0, 0, 0, H)
  sky.addColorStop(0, `rgb(${top})`); sky.addColorStop(1, `rgb(${bottom})`)
  c.fillStyle = sky; c.fillRect(0, 0, W, H)

  const night = clamp((up - NIGHT[0]) / (NIGHT[1] - NIGHT[0]))
  if (night) {
    c.fillStyle = '#fff'
    for (const s of stars) {
      if (s.x > W) continue
      c.globalAlpha = night * (0.5 + 0.4 * Math.sin(time * 1.4 + s.turn))
      c.beginPath(); c.arc(s.x, (s.y + up * 5) % H, s.r, 0, 7); c.fill()
    }
  }
  // The sun turns into the moon.
  const moon = clamp((up - 11) / 4), sx = left + 284, sy = Math.max(218, H * 0.4) + Math.sin(up / 7) * 14
  const dot = (x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill() }
  c.fillStyle = `rgb(${blend('#ffe45c', '#e9efff', moon)})`
  c.globalAlpha = 0.16; dot(sx, sy, 60)
  c.globalAlpha = 1; dot(sx, sy, 38)
  if (moon) {
    c.fillStyle = '#c3d0ff'; c.globalAlpha = moon * 0.7
    dot(sx - 12, sy - 10, 8); dot(sx + 13, sy + 6, 6); dot(sx - 7, sy + 17, 4.5)
  }
  for (const p of papers) {
    const x = p.x + Math.sin(time * 0.3 + p.turn) * 14, y = H - p.h + up * 34 * p.speed + Math.sin(time * 0.7 + p.turn) * 8
    if (p.x > W || y < -40 || y > H + 40) continue
    c.save()
    c.translate(x, y); c.scale(p.size, p.size); c.rotate(Math.sin(time * 0.5 + p.turn) * 0.5 + p.turn)
    c.globalAlpha = 0.6 * (Math.abs(x - W / 2) < 92 ? clamp((y - 165) / 30) : 1) // not behind the score
    c.fillStyle = '#fff'; shape(c, -9, -12, 18, 24, 2.5); c.fill()
    c.fillStyle = 'rgba(35,64,224,.35)'
    for (const line of [-6, -1, 4]) c.fillRect(-5, line, line === 4 ? 6 : 10, 1.8)
    c.restore()
  }
  c.globalAlpha = 1

  const n = game.stack.length, foot = Math.max(H * 0.7, 330), yOf = (i) => foot + (camera - 1 - i) * HIGH, xOf = (x) => left + 12 + (x / FIELD) * (WIDE - 24), wOf = (w) => (w / FIELD) * (WIDE - 24)
  // The stack stands on a table, so the number of sheets is the score. The table and the floor stay behind on the way up.
  const base = game.stack[0], tx = xOf(base.x), tw = wOf(base.w), ty = yOf(0) - HIGH + 2, floor = yOf(0) + (H - 28 - foot) * 0.62
  if (floor < H + 200) {
    c.fillStyle = '#9fb4ff'; c.beginPath(); c.ellipse(W / 2, floor + 430, W * 0.9 + 150, 446, 0, 0, 7); c.fill()
    c.fillStyle = 'rgba(18,25,43,.13)'; c.beginPath(); c.ellipse(W / 2, floor + 3, tw * 0.56, 7, 0, 0, 7); c.fill()
    c.strokeStyle = '#12192b'; c.lineWidth = 7; c.lineCap = 'round'
    for (const side of [-1, 1]) { c.beginPath(); c.moveTo(W / 2 + side * tw * 0.36, ty + 10); c.lineTo(W / 2 + side * tw * 0.42, floor); c.stroke() }
    c.lineWidth = 4; c.beginPath(); c.moveTo(W / 2 - tw * 0.39, ty + (floor - ty) * 0.55); c.lineTo(W / 2 + tw * 0.39, ty + (floor - ty) * 0.55); c.stroke()
    c.fillStyle = '#12192b'; shape(c, tx, ty, tw, 13, 5); c.fill()
  }
  for (let i = Math.max(1, n - 24); i < n; i++) {
    const s = game.stack[i], y = yOf(i)
    if (y > H + HIGH) continue
    const newest = i === n - 1 && n > 1 && !game.over
    let above = 0, squash = 1
    if (newest && land < FALL) above = LIFT * (1 - (land / FALL) ** 2)
    else if (newest && land < FALL + BOUNCE) squash = 1 - 0.22 * Math.sin(((land - FALL) / BOUNCE) * Math.PI)
    sheet(c, xOf(s.x), y - above, wOf(s.w), i, squash)
    const ring = (land - FALL) / 0.5
    if (newest && game.exact && ring > 0 && ring < 1) {
      const e = ring * 15
      c.globalAlpha = 1 - ring; c.strokeStyle = up > 5 ? '#fff' : '#2340e0'; c.lineWidth = 2.5
      shape(c, xOf(s.x) - e, y - HIGH + 2 - e, wOf(s.w) + e * 2, HIGH - 2 + e * 2, 5 + e); c.stroke()
      c.globalAlpha = 1
    }
  }
  const fog = c.createLinearGradient(0, H * 0.8, 0, H - 26)
  fog.addColorStop(0, `rgba(${bottom},0)`); fog.addColorStop(1, `rgba(${bottom},${clamp((camera - 6) / 4)})`)
  c.fillStyle = fog; c.fillRect(0, H * 0.8, W, H)

  if (piece) {
    const w = wOf(piece.w), t = piece.t
    c.save()
    c.globalAlpha = 1 - t * t
    c.translate(xOf(piece.x) + w / 2 + piece.side * t * 34, yOf(piece.i) - HIGH / 2 + t * t * 230); c.rotate(piece.side * t * 1.5)
    sheet(c, -w / 2, HIGH / 2, w, piece.i)
    c.restore()
  }
  if (!game.over && (calm || next < WAIT)) sheet(c, xOf(game.moving.x), yOf(n) - LIFT, wOf(game.moving.w), n)
}
