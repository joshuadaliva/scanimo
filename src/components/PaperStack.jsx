import { useEffect, useRef, useState } from 'react'
import { drop, FIELD, getBest, move, newGame, saveBest } from '../stack'
import { Button } from './ui'

const HIGH = 28 // px for each sheet
const SHOWN = 9 // sheets that stay in view

// Tap to drop the sliding sheet. Fills the room it gets.
export default function PaperStack() {
  const [game, setGame] = useState(newGame)
  const [best, setBest] = useState(getBest)
  const [record, setRecord] = useState(false)
  const live = useRef(game)
  const slider = useRef(null)

  useEffect(() => {
    if (game.over) return
    let last = performance.now(), frame
    const step = (now) => {
      live.current = move(live.current, (now - last) / 1000)
      last = now
      if (slider.current) slider.current.style.left = `${live.current.moving.x}%`
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [game.over])

  const show = (g) => { live.current = g; setGame(g) }
  function tap() {
    if (live.current.over) return
    const g = drop(live.current)
    show(g)
    if (g.over) { setRecord(saveBest(g.score)); setBest(getBest()) }
  }
  const from = Math.max(0, game.stack.length - SHOWN)
  const level = (i) => ({ bottom: 14 + (i - from) * HIGH })
  const sheet = 'absolute h-6.5 rounded-[5px] border after:absolute after:inset-x-[8%] after:top-[11px] after:h-[3px] after:rounded-full'

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <button
        type="button" aria-label="Drop the sheet" disabled={game.over} onPointerDown={(e) => { if (e.button === 0) tap() }} onClick={(e) => { if (e.detail === 0) tap() /* keyboard */ }}
        className="absolute inset-0 touch-manipulation select-none"
      >
        <span className="mx-auto block h-full max-w-md px-3">
          <span className="relative block h-full">
            {game.stack.slice(from).map((s, i) => <span key={from + i} data-sheet className={`${sheet} border-line bg-surface shadow-[0_2px_0_var(--edge)] after:bg-line`} style={{ left: `${s.x}%`, width: `${s.w}%`, ...level(from + i) }} />)}
            {game.off && <span key={`off${game.stack.length}${game.over}`} aria-hidden="true" className={`${sheet} cut-off border-line bg-surface after:hidden`} style={{ left: `${game.off.x}%`, width: `${game.off.w}%`, ...level(game.over ? game.stack.length : game.stack.length - 1) }} />}
            {!game.over && <span ref={slider} data-moving className={`${sheet} border-pen bg-pen after:bg-white/70`} style={{ left: `${game.moving.x}%`, width: `${(game.moving.w / FIELD) * 100}%`, ...level(game.stack.length), marginBottom: 10 }} />}
          </span>
        </span>
      </button>
      <div className="pointer-events-none absolute inset-x-0 top-1 text-center">
        <p aria-label={`Score ${game.score}`} className="text-[52px] leading-tight font-extrabold tracking-tight">{game.score}</p>
        <p className="text-sm font-semibold text-muted">{game.exact ? 'Perfect!' : game.score || game.over ? `Best ${Math.max(best, game.score)}` : 'Tap to drop the sheet'}</p>
      </div>
      {game.over && (
        <div className="absolute inset-x-0 top-28 flex flex-col items-center gap-3">
          <p role="status" className="text-lg font-bold">{record ? 'New best score!' : 'You missed the stack'}</p>
          <Button icon="right" className="gap-2.5 px-6 text-base" onClick={() => { setRecord(false); show(newGame()) }}>Play again</Button>
        </div>
      )}
    </div>
  )
}
