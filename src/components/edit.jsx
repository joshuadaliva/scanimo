// Small parts of the edit panel.
import { useEffect, useRef, useState } from 'react'

// preventDefault keeps the words highlighted while a button is tapped.
export const Tool = ({ label, on, onClick, children }) => (
  <button type="button" aria-label={label} title={label} aria-pressed={!!on} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
    className={`flex h-11 min-w-0 flex-1 items-center justify-center rounded-xl text-[17px] font-bold ${on ? 'bg-tint text-accent' : 'bg-ground'}`}>{children}</button>
)

// Repeats while it is held down.
export function Repeat({ label, onPress, className, children }) {
  const press = useRef()
  const timer = useRef()
  press.current = onPress
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])
  const start = (e) => {
    if (e.button) return
    stop()
    press.current()
    const again = (wait) => { timer.current = setTimeout(() => { press.current(); again(70) }, wait) }
    again(420)
  }
  return (
    <button type="button" aria-label={label} title={label} className={`${className} touch-none select-none [-webkit-touch-callout:none]`} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop} onClick={(e) => { if (!e.detail) onPress() }}>{children}</button>
  )
}

// Type any size. Something that is not a size goes back to the old one.
export function SizeBox({ value, onSet }) {
  const [typed, setTyped] = useState(null)
  const done = () => {
    const n = Number(String(typed ?? '').replace(',', '.'))
    if (typed !== null && n >= 4 && n <= 120 && n !== value) onSet(n)
    setTyped(null)
  }
  return (
    <input aria-label="Text size" inputMode="decimal" enterKeyHint="done" autoComplete="off" maxLength={5} value={typed ?? value}
      onFocus={(e) => { const el = e.target; setTyped(String(value)); requestAnimationFrame(() => el.select()) }}
      onChange={(e) => setTyped(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur() }}
      className="h-11 w-12 rounded-lg bg-transparent text-center text-base font-bold tabular-nums outline-none" />
  )
}

export function Colors({ item, items, onChange }) {
  const [part, setPart] = useState('fill') // for a box: inside or border
  const box = item.type === 'box'
  const name = box ? part : 'color'
  const now = (item[name] || '').toLowerCase()
  const used = items.flatMap((t) => [t.color, t.fill, t.stroke]).filter(Boolean).map((c) => c.toLowerCase())
  const list = [...new Set(['#000000', '#6b7280', '#2340e0', '#c81e1e', '#15803d', ...used])].slice(0, 14)
  return (
    <div className="flex flex-col gap-2">
      {box && (
        <div role="group" aria-label="Color for" className="flex gap-1 rounded-xl border border-line p-1">
          {[['fill', 'Inside'], ['stroke', 'Border']].map(([id, t]) => (
            <button key={id} type="button" aria-pressed={part === id} onClick={() => setPart(id)} className={`h-10 flex-1 rounded-lg text-sm ${part === id ? 'bg-ink font-bold text-surface' : 'font-semibold'}`}>{t}</button>
          ))}
        </div>
      )}
      <div className="-mx-4 flex items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none]">
        <label className="relative mr-1 flex h-11 shrink-0 items-center rounded-xl border border-edge px-3.5 text-sm font-bold">
          Custom
          <input type="color" aria-label="Custom color" value={/^#[0-9a-f]{6}$/.test(now) ? now : '#000000'} onChange={(e) => onChange({ [name]: e.target.value }, 'color')} className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </label>
        {box && <button type="button" aria-pressed={!now} onClick={() => onChange({ [name]: null })} className={`h-11 shrink-0 rounded-xl px-3 text-sm font-bold ${now ? '' : 'bg-tint text-accent'}`}>None</button>}
        {list.map((c) => (
          <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={c === now} onClick={() => onChange({ [name]: c })} className="flex size-11 shrink-0 items-center justify-center">
            <span className={`size-8 rounded-full ${c === now ? 'ring-3 ring-accent ring-offset-2 ring-offset-surface' : 'ring-1 ring-edge'}`} style={{ background: c }} />
          </button>
        ))}
      </div>
    </div>
  )
}

// Swipe or tap the handle to open and close.
export function Panel({ open, setOpen, title, children }) {
  const from = useRef(null)
  const swiped = useRef(false)
  return (
    <div className="shrink-0 rounded-t-[28px] bg-surface">
      <button type="button" aria-expanded={open} aria-label={open ? 'Close the edit panel' : 'Open the edit panel'} className="block w-full touch-none rounded-t-[28px] px-5 pt-2.5 select-none"
        onPointerDown={(e) => { from.current = e.clientY; swiped.current = false; e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => {
          if (from.current === null || Math.abs(e.clientY - from.current) < 22) return
          swiped.current = true
          setOpen(e.clientY < from.current)
          from.current = null
        }}
        onPointerUp={() => { from.current = null }} onPointerCancel={() => { from.current = null }}
        onClick={() => { if (!swiped.current) setOpen(!open); swiped.current = false }}>
        <span className="mx-auto block h-1.5 w-11 rounded-full bg-edge" />
        {open ? <span className="block h-3" /> : (
          <span className="safe-bottom flex items-center gap-3 pt-3 text-[15px] font-bold"><span className="min-w-0 flex-1 truncate text-left">{title}</span><span className="text-accent">Open</span></span>
        )}
      </button>
      <div inert={!open} className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="safe-bottom mx-auto flex max-w-xl flex-col gap-2 px-4 pt-0.5">{children}</div>
        </div>
      </div>
    </div>
  )
}
