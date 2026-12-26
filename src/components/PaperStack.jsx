import { useEffect, useRef, useState } from 'react'
import { drop, FIELD, getBest, move, newGame, saveBest } from '../stack'
import { play, rest, wake } from '../sound'
import { Button } from './ui'

const HIGH = 28 // px for each sheet
const SHOWN = 9 // sheets that stay in view
const FALL = 0.12 // seconds until a sheet has landed, like .landed in index.css
const NEXT = 180 // ms until the next sheet starts to move and can be dropped, so a double tap does not lose the game
const still = matchMedia('(prefers-reduced-motion: reduce)')

// Tap to drop the sliding sheet. Fills the room it gets.
export default function PaperStack() {
  const [game, setGame] = useState(newGame)
  const [best, setBest] = useState(getBest)
  const [record, setRecord] = useState(false)
  const [round, setRound] = useState(0)
  const live = useRef(game)
  const slider = useRef(null)
  const from = useRef(0) // the next sheet waits until this time

  useEffect(() => {
    if (game.over) return
    let last = performance.now(), frame
    const step = (now) => {
      if (now >= from.current) live.current = move(live.current, (now - Math.max(last, from.current)) / 1000)
      last = now
      if (slider.current) slider.current.style.left = `${live.current.moving.x}%`
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [game.over])
  useEffect(() => { wake(); return rest }, [])

  const show = (g) => { live.current = g; setGame(g) }
  function tap() {
    if (live.current.over || performance.now() < from.current) return
    const g = drop(live.current)
    from.current = performance.now() + NEXT
    show(g)
    wake()
    play(g.over ? 'miss' : g.exact ? 'perfect' : 'drop', still.matches || g.over ? 0 : FALL, g.row)
    if (g.over) { setRecord(saveBest(g.score)); setBest(getBest()) }
  }
  const again = () => { setRecord(false); setRound(round + 1); from.current = 0; show(newGame()) }

  const n = game.stack.length
  const down = Math.max(0, n - SHOWN) // sheets that slid out of view
  const first = Math.max(0, down - 1) // the last one of them is still on its way out
  const level = (i) => ({ bottom: 14 + i * HIGH })
  const sheet = 'absolute h-6.5 rounded-[5px] border after:absolute after:inset-x-[8%] after:top-[11px] after:h-[3px] after:rounded-full'

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <button
        type="button" aria-label="Drop the sheet" disabled={game.over} onPointerDown={(e) => { if (e.button === 0) tap() }} onClick={(e) => { if (e.detail === 0) tap() /* keyboard */ }}
        className="absolute inset-0 touch-manipulation select-none"
      >
        <span className="mx-auto block h-full max-w-md px-3">
          <span key={round} className="relative block h-full transition-transform duration-300 ease-out motion-reduce:transition-none" style={{ transform: `translateY(${down * HIGH}px)` }}>
            {game.stack.slice(first).map((s, i) => {
              const top = first + i === n - 1 && n > 1 && !game.over
              return <span key={first + i} data-sheet className={`${sheet} border-line bg-surface shadow-[0_2px_0_var(--edge)] after:bg-line ${top ? `landed ${game.exact ? 'perfect' : ''}` : ''}`} style={{ left: `${s.x}%`, width: `${s.w}%`, ...level(first + i) }} />
            })}
            {game.off && <span key={`off${n}${game.over}`} aria-hidden="true" data-off className={`${sheet} cut-off ${game.over ? 'missed' : ''} border-line bg-surface after:hidden`} style={{ '--turn': `${game.off.x + game.off.w / 2 < game.stack.at(-1).x + game.stack.at(-1).w / 2 ? -1 : 1}`, left: `${game.off.x}%`, width: `${game.off.w}%`, ...level(game.over ? n : n - 1) }} />}
            {!game.over && <span ref={slider} key={`m${n}`} data-moving className={`${sheet} ${n > 1 ? 'next-sheet' : ''} border-pen bg-pen after:bg-white/70`} style={{ left: `${game.moving.x}%`, width: `${(game.moving.w / FIELD) * 100}%`, ...level(n), marginBottom: 22 }} />}
          </span>
        </span>
      </button>
      <div className="pointer-events-none absolute inset-x-0 top-1 text-center">
        <p key={`${round}.${game.score}`} aria-label={`Score ${game.score}`} className={`text-[52px] leading-tight font-extrabold tracking-tight ${game.score && !game.over ? 'pop' : ''}`}>{game.score}</p>
        <p className="text-sm font-semibold text-muted">{game.exact ? (game.row > 1 ? `Perfect! ${game.row} in a row` : 'Perfect!') : game.score || game.over ? `Best ${Math.max(best, game.score)}` : 'Tap to drop the sheet'}</p>
      </div>
      {game.over && (
        <div className="absolute inset-x-0 top-28 flex flex-col items-center gap-3">
          <p role="status" className="text-lg font-bold">{record ? 'New best score!' : 'You missed the stack'}</p>
          <Button icon="right" className="gap-2.5 px-6 text-base" onClick={again}>Play again</Button>
        </div>
      )}
    </div>
  )
}
