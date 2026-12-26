import { useEffect, useRef, useState } from 'react'
import { drop, getBest, move, newGame, saveBest } from '../stack'
import { musicOn, play, rest, setMood, setMusic, setSound, soundOn, startMusic, wake } from '../sound'
import { WIDE, drawGame, whiteText } from './sky'
import { Button, IconButton } from './ui'

const FALL = 0.12 // seconds until a sheet has landed, like in sky.js
const NEXT = 0.18 // seconds until the next sheet starts to move and can be dropped, so a double tap does not lose the game
const TUMBLE = 0.75 // seconds that a cut piece is seen
const LEAST = 400 // units that are always in view from top to bottom
const still = matchMedia('(prefers-reduced-motion: reduce)')

// Tap to drop the sliding sheet. Fills the room it gets, and goes on below the round corners under it.
export default function PaperStack({ onBack }) {
  const [game, setGame] = useState(newGame) // without the place of the moving sheet: that one changes all the time
  const [best, setBest] = useState(getBest)
  const [record, setRecord] = useState(false)
  const [round, setRound] = useState(0)
  const [white, setWhite] = useState(false) // the text, when the sky is dark
  const [loud, setLoud] = useState(soundOn)
  const [music, setTune] = useState(musicOn)
  const view = useRef(null)
  // What is on the screen now. wait = seconds until the moving sheet starts.
  const live = useRef(null)
  live.current ||= { game, time: 0, up: 0, camera: 1, land: 9, wait: 0, piece: null }

  useEffect(() => {
    const canvas = view.current, c = canvas.getContext('2d'), now = live.current
    canvas.live = now // the tests look here, because a picture has no parts to look at
    let last = performance.now(), frame
    const step = (t) => {
      const dt = Math.min(0.1, Math.max(0, (t - last) / 1000))
      last = t
      now.time += dt
      now.land += dt
      now.game = move(now.game, dt - Math.min(dt, now.wait))
      now.wait = Math.max(0, now.wait - dt)
      const near = (from, to, speed) => (still.matches ? to : from + (to - from) * (1 - Math.exp(-dt * speed)))
      now.camera = near(now.camera, now.game.stack.length, 8)
      now.up = near(now.up, now.game.score, 3)
      if (now.piece && (now.piece.t += dt / TUMBLE) >= 1) now.piece = null
      setWhite(whiteText(now.up))

      const w = canvas.clientWidth, h = canvas.clientHeight, sharp = Math.min(2, devicePixelRatio || 1)
      if (w && h) {
        const wide = Math.round(w * sharp), high = Math.round(h * sharp)
        if (canvas.width !== wide || canvas.height !== high) { canvas.width = wide; canvas.height = high }
        const k = Math.min(w / WIDE, 1.25, h / LEAST) * sharp
        c.setTransform(k, 0, 0, k, 0, 0)
        drawGame(c, { ...now, W: wide / k, H: high / k, next: now.wait, calm: still.matches })
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [])
  useEffect(() => { wake(); startMusic(); return rest }, [])
  useEffect(() => setMood({ night: Math.min(1, Math.max(0, (game.score - 13) / 7)), quiet: game.over }), [game.score, game.over])

  function tap() {
    const now = live.current
    if (now.game.over || now.wait > 0) return
    const g = drop(now.game), n = g.stack.length, top = g.stack.at(-1)
    now.game = g
    now.wait = NEXT
    now.land = 0
    now.piece = g.off && { ...g.off, i: g.over ? n : n - 1, side: g.off.x + g.off.w / 2 < top.x + top.w / 2 ? -1 : 1, t: 0 }
    setGame(g)
    wake()
    play(g.over ? 'miss' : g.exact ? 'perfect' : 'drop', still.matches || g.over ? 0 : FALL, g.row)
    if (g.over) keepBest(g.score)
  }
  const keepBest = (score) => { setRecord(saveBest(score)); setBest(getBest()) }
  function again() {
    const g = newGame(), now = live.current
    if (!now.game.over) keepBest(now.game.score)
    setRecord(false)
    Object.assign(now, { game: g, camera: Math.min(now.camera, 6), land: 9, wait: NEXT, piece: null })
    setRound(round + 1)
    setGame(g)
    wake()
  }
  const turnSound = () => { setSound(!loud); setLoud(!loud); wake(); if (!loud) play('drop') }
  const turnMusic = () => { setMusic(!music); setTune(!music) }

  const chip = 'rounded-full! bg-white/35 ring-[1.5px] ring-white/50'
  return (
    <div className={`relative -mb-7 min-h-0 flex-1 overflow-hidden transition-colors duration-500 ${white ? 'text-white' : 'text-[#12192b]'}`}>
      <canvas ref={view} aria-hidden="true" className="absolute inset-0 size-full" />
      <button
        type="button" aria-label="Drop the sheet" disabled={game.over} onPointerDown={(e) => { if (e.button === 0) tap() }} onClick={(e) => { if (e.detail === 0) tap() /* keyboard */ }}
        className="absolute inset-0 touch-manipulation select-none"
      />
      <div className="safe-top pointer-events-none relative flex flex-col">
        <h1 className="sr-only">Paper Stack</h1>
        <div className="flex gap-2 px-3 *:pointer-events-auto">
          <IconButton icon="back" label="Back" onClick={onBack} className={`${chip} mr-auto`} />
          <IconButton icon="right" label="Start again" onClick={again} className={chip} />
          <IconButton icon={music ? 'music' : 'nomusic'} label="Music" aria-pressed={music} onClick={turnMusic} className={chip} />
          <IconButton icon={loud ? 'sound' : 'mute'} label="Sound" aria-pressed={loud} onClick={turnSound} className={chip} />
        </div>
        <div className="mt-1 text-center">
          <p key={`${round}.${game.score}`} aria-label={`Score ${game.score}`} className={`text-[72px] leading-[1.05] font-bold tracking-tighter [@media(max-height:480px)]:text-[40px] ${game.score && !game.over ? 'pop' : ''}`}>{game.score}</p>
          <p className="text-sm font-bold">{game.exact ? (game.row > 1 ? `Perfect x ${game.row}` : 'Perfect!') : game.score || game.over ? `Best ${Math.max(best, game.score)}` : 'Tap to drop'}</p>
        </div>
        {game.over && (
          <div className="mt-4 flex flex-col items-center gap-3 *:pointer-events-auto">
            <p role="status" className="rounded-[10px] bg-[#12192b] px-4 py-2 font-bold text-white">{record ? 'New best score!' : 'You missed the stack'}</p>
            <Button icon="right" className="gap-2.5 px-6 text-base" onClick={again}>Play again</Button>
          </div>
        )}
      </div>
    </div>
  )
}
