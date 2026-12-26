// The rules of Paper Stack, without the screen. Widths are in a field that is 100 wide.
export const FIELD = 100
const FIRST = 58
const CLOSE = 1.6 // this close counts as exactly right
const speedOf = (score) => Math.min(125, 48 + score * 2.4) // field units in a second

const next = (top, score) => {
  const right = score % 2 === 1 // comes from the other side each time
  return { x: right ? FIELD - top.w : 0, w: top.w, dir: right ? -1 : 1 }
}
// stack: the sheets from bottom to top, { x, w }. moving: the one to drop. off: the piece that was cut off last.
// row: how many drops in a row were exactly right.
export function newGame() {
  const base = { x: (FIELD - FIRST) / 2, w: FIRST }
  return { stack: [base], moving: next(base, 0), score: 0, over: false, off: null, exact: false, row: 0 }
}
export function move(game, seconds) {
  if (game.over) return game
  const { x, w, dir } = game.moving, room = FIELD - w
  // Back and forth between both sides. A long pause must not throw the sheet out of the field.
  let at = (dir > 0 ? x : 2 * room - x) + speedOf(game.score) * Math.min(0.1, Math.max(0, seconds))
  at %= 2 * room
  return { ...game, moving: { w, x: at <= room ? at : 2 * room - at, dir: at <= room ? 1 : -1 } }
}
export function drop(game) {
  if (game.over) return game
  const top = game.stack.at(-1), m = game.moving
  const exact = Math.abs(m.x - top.x) <= CLOSE
  const x0 = Math.max(m.x, top.x), x1 = Math.min(m.x + m.w, top.x + top.w)
  if (!exact && x1 - x0 < 0.5) return { ...game, over: true, off: { x: m.x, w: m.w }, exact: false, row: 0 }
  const sheet = exact ? { x: top.x, w: top.w } : { x: x0, w: x1 - x0 }
  const off = exact ? null : m.x < top.x ? { x: m.x, w: top.x - m.x } : { x: x1, w: m.x + m.w - x1 }
  const score = game.score + 1
  return { stack: [...game.stack, sheet], moving: next(sheet, score), score, over: false, off, exact, row: exact ? game.row + 1 : 0 }
}

const KEY = 'stack-best'
export const getBest = () => { try { return Number(localStorage.getItem(KEY)) || 0 } catch { return 0 } }
export function saveBest(score) {
  if (score <= getBest()) return false
  try { localStorage.setItem(KEY, String(score)) } catch { /* private mode */ }
  return true
}
