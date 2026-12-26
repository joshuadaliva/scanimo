// "Hold to select", shared by the library and the pages of a scan.
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Icon, IconButton } from './components/ui'

// Selecting is part of the address, so the phone's back button leaves it.
export function useSelection() {
  const [params, setParams] = useSearchParams()
  const go = useNavigate()
  const on = params.has('select')
  const [ids, setIds] = useState([])
  const entered = useRef(false)
  useEffect(() => { if (!on) { setIds([]); entered.current = false } }, [on])

  const stop = () => {
    if (entered.current) return go(-1)
    setParams((p) => { p.delete('select'); return p }, { replace: true })
  }
  const toggle = (id) => {
    navigator.vibrate?.(12)
    if (!on) {
      entered.current = true
      setIds([id])
      return setParams((p) => { p.set('select', '1'); return p })
    }
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    setIds(next)
    if (!next.length) stop()
  }
  return { on, ids, toggle, stop, set: setIds }
}

// Hold for a moment without moving.
export function useHold(onHold) {
  const s = useRef({})
  const clear = () => clearTimeout(s.current.timer)
  useEffect(() => clear, [])
  return (id) => ({
    draggable: false,
    onPointerDown: (e) => {
      clear()
      s.current = { x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', fired: false }
      if (e.button) return
      s.current.timer = setTimeout(() => { s.current.fired = true; onHold(id) }, 380)
    },
    onPointerMove: (e) => { if (Math.hypot(e.clientX - s.current.x, e.clientY - s.current.y) > 10) clear() },
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu: (e) => { if (s.current.touch) e.preventDefault() }, // no link menu on a hold
    onClickCapture: (e) => { if (s.current.fired) { e.preventDefault(); e.stopPropagation(); s.current.fired = false } },
  })
}

// over = on top of the screen's own title, so nothing below it moves
export function SelectHeader({ count, all, onAll, onClose, over }) {
  return (
    <header className={`safe-top ${over ? 'fixed inset-x-0' : 'sticky'} top-0 z-20 flex shrink-0 items-center gap-1 bg-tint px-3 pb-2`}>
      <IconButton icon="x" label="Stop selecting" onClick={onClose} />
      <h1 aria-live="polite" className="min-w-0 flex-1 truncate text-lg font-bold">{count} selected</h1>
      <button type="button" onClick={onAll} className="h-11 rounded-xl px-3 text-[15px] font-bold text-accent">{all ? 'Select none' : 'Select all'}</button>
    </header>
  )
}

export const Mark = ({ on }) => (
  <span aria-hidden="true" className={`absolute top-2 right-2 flex size-7 items-center justify-center rounded-full border-2 shadow ${on ? 'border-white bg-pen text-white' : 'border-[#8790a5] bg-white/90'}`}>
    {on && <Icon name="check" size={16} width={3.2} />}
  </span>
)
