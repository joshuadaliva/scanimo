// Shows after scrolling down. A tap goes back to the top, and a tap on the way there stops.
import { useEffect, useRef, useState } from 'react'
import { Icon } from './ui'

export default function ToTop({ high }) {
  const [show, setShow] = useState(false)
  const [going, setGoing] = useState(false)
  const frame = useRef(0)
  const stop = () => { cancelAnimationFrame(frame.current); frame.current = 0; setGoing(false) }
  useEffect(() => {
    const look = () => setShow(scrollY > innerHeight * 0.8)
    // A finger on the page also stops it. That touch only stops: it does not open what is under it.
    let held = -1e4
    const touch = (e) => { held = -1e4; if (frame.current && !e.target.closest?.('[data-top]')) { stop(); held = performance.now() } }
    const click = (e) => { if (performance.now() - held < 500) { held = -1e4; e.preventDefault(); e.stopPropagation() } }
    look()
    addEventListener('scroll', look, { passive: true })
    addEventListener('wheel', touch, { passive: true })
    addEventListener('touchstart', touch, { passive: true })
    addEventListener('click', click, true)
    return () => { stop(); removeEventListener('scroll', look); removeEventListener('wheel', touch); removeEventListener('touchstart', touch); removeEventListener('click', click, true) }
  }, [])
  function start() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return scrollTo(0, 0)
    const from = scrollY, time = Math.min(2500, 700 + from * 0.25)
    let t0
    const step = (t) => {
      t0 ??= t
      const k = Math.min(1, (t - t0) / time)
      scrollTo(0, from * (1 - (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2)))
      if (k < 1) frame.current = requestAnimationFrame(step)
      else stop()
    }
    setGoing(true)
    frame.current = requestAnimationFrame(step)
  }
  if (!show && !going) return null
  return (
    <button type="button" data-top aria-label={going ? 'Stop' : 'Back to the top'} onClick={going ? stop : start}
      className={`press float fixed right-4.5 z-10 flex size-13 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-[0_6px_18px_rgba(18,25,43,0.22)] ${high ? 'bottom-[calc(170px+env(safe-area-inset-bottom))]' : 'bottom-[calc(94px+env(safe-area-inset-bottom))]'}`}>
      {going ? <span aria-hidden="true" className="size-4 rounded-[4px] bg-accent" /> : <Icon name="top" size={24} width={2.4} />}
    </button>
  )
}
