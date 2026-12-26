// Pinch zoom for one area of the screen. Everything outside the area keeps its size.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const MAX = 5
const calm = matchMedia('(prefers-reduced-motion: reduce)')

// size(box) gives the content's normal size for the free space { w, h }.
// grab(e) may take a one-finger drag for itself: return { move({ dx, dy }), end(done) }. Otherwise the page is moved.
// onTap(point, e) gets the point in content pixels at normal size.
// twice = false turns off zooming with a double tap.
export function useZoom({ size, pad = 0, grab, onTap, twice = true }) {
  const area = useRef()
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [view, setView] = useState({ k: 1, x: 0, y: 0 })
  const [ease, setEase] = useState(false)
  const now = useRef(view)
  const fingers = useRef(new Map())
  const act = useRef(null) // what the fingers are doing
  const lastTap = useRef({ t: 0, x: 0, y: 0 })
  const roll = useRef(0)
  const { w, h } = size(box)
  const min = h && w ? Math.min(1, (box.h - pad * 2) / h, (box.w - pad * 2) / w) : 1
  const latest = useRef()

  const place = (v, len, room) => (len + pad * 2 <= room ? (room - len) / 2 : Math.min(pad, Math.max(room - len - pad, v)))
  const apply = (v) => {
    const k = Math.min(MAX, Math.max(Math.max(0.2, min), v.k))
    now.current = { k, x: place(v.x, w * k, box.w), y: place(v.y, h * k, box.h) }
    setView(now.current)
  }
  const glide = (v) => {
    if (!calm.matches) { setEase(true); setTimeout(() => setEase(false), 230) }
    apply(v)
  }
  const spot = (e) => { const r = area.current.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const inside = (p) => ({ x: (p.x - now.current.x) / now.current.k, y: (p.y - now.current.y) / now.current.k })
  // Keeps the same place of the page under the point p while zooming.
  const around = (k, p, v = now.current) => {
    const to = Math.min(MAX, Math.max(Math.max(0.2, min), k))
    return { k: to, x: p.x - ((p.x - v.x) / v.k) * to, y: p.y - ((p.y - v.y) / v.k) * to }
  }

  // Before the first picture is shown, or the content would jump into its place
  useLayoutEffect(() => {
    const measure = () => { if (area.current) setBox({ w: area.current.clientWidth, h: area.current.clientHeight }) }
    measure()
    const o = new ResizeObserver(measure)
    o.observe(area.current)
    return () => { o.disconnect(); cancelAnimationFrame(roll.current) }
  }, [])
  useLayoutEffect(() => { apply(now.current) }, [box.w, box.h, w, h])

  // Mouse wheel and laptop touchpad
  latest.current = (e) => {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) apply(around(now.current.k * Math.exp(-e.deltaY / 200), spot(e)))
    else apply({ ...now.current, x: now.current.x - e.deltaX, y: now.current.y - e.deltaY })
  }
  useEffect(() => {
    const el = area.current
    const wheel = (e) => latest.current(e)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  const pair = () => {
    const [a, b] = [...fingers.current.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) }
  }
  const down = (e) => {
    if (e.pointerType === 'mouse' && e.button) return
    cancelAnimationFrame(roll.current)
    setEase(false)
    const p = spot(e)
    if (e.isPrimary) fingers.current.clear()
    fingers.current.set(e.pointerId, p)
    if (fingers.current.size === 1) act.current = { p, from: now.current, time: e.timeStamp, held: grab?.(e) || null, trail: [] }
    else if (fingers.current.size === 2) {
      // A second finger always means zoom, so a drag that just started is undone.
      act.current?.held?.end(false)
      act.current = { pinch: pair(), from: now.current, moved: true }
    }
  }
  const move = (e) => {
    const a = act.current
    if (!a || !fingers.current.has(e.pointerId)) return
    const p = spot(e)
    fingers.current.set(e.pointerId, p)
    if (a.pinch) {
      if (fingers.current.size < 2) return
      const n = pair()
      const v = around((a.from.k * n.d) / a.pinch.d, a.pinch, a.from)
      return apply({ ...v, x: v.x + n.x - a.pinch.x, y: v.y + n.y - a.pinch.y })
    }
    const dx = p.x - a.p.x
    const dy = p.y - a.p.y
    if (!a.moved) {
      if (Math.hypot(dx, dy) < 6) return
      a.moved = true
      try { area.current.setPointerCapture(e.pointerId) } catch { /* the finger is already gone */ }
    }
    if (a.held) return a.held.move({ dx, dy })
    a.trail = [...a.trail, { ...p, t: e.timeStamp }].slice(-5)
    apply({ ...a.from, x: a.from.x + dx, y: a.from.y + dy })
  }
  const up = (e) => {
    const a = act.current
    if (!fingers.current.delete(e.pointerId) || !a) return
    if (a.pinch) {
      // One finger left after a pinch keeps moving the page.
      act.current = fingers.current.size ? { p: [...fingers.current.values()][0], from: now.current, moved: true, trail: [] } : null
      return
    }
    act.current = null
    a.held?.end(!!a.moved && e.type === 'pointerup')
    if (e.type !== 'pointerup') return
    const p = spot(e)
    if (!a.moved) {
      const t = lastTap.current
      if (twice && e.timeStamp - t.t < 320 && Math.hypot(p.x - t.x, p.y - t.y) < 30) {
        lastTap.current = { t: 0, x: 0, y: 0 }
        return glide(now.current.k < 1.05 ? around(2.5, p) : { k: min, x: 0, y: 0 })
      }
      lastTap.current = { t: e.timeStamp, ...p }
      if (e.timeStamp - a.time < 600) onTap?.(inside(p), e)
      return
    }
    // Let the page roll on a little after a quick swipe
    const first = a.trail?.[0]
    const last = a.trail?.at(-1)
    if (a.held || !first || last.t - first.t < 5 || e.timeStamp - last.t > 60 || calm.matches) return
    let vx = (last.x - first.x) / (last.t - first.t)
    let vy = (last.y - first.y) / (last.t - first.t)
    let time = performance.now()
    const step = (t) => {
      const ms = Math.min(40, t - time)
      time = t
      apply({ ...now.current, x: now.current.x + vx * ms, y: now.current.y + vy * ms })
      const slow = Math.exp(-ms / 260)
      vx *= slow
      vy *= slow
      if (Math.hypot(vx, vy) > 0.03) roll.current = requestAnimationFrame(step)
    }
    roll.current = requestAnimationFrame(step)
  }
  const key = (e) => {
    if (e.target !== area.current) return
    const middle = { x: box.w / 2, y: box.h / 2 }
    if (e.key === '+' || e.key === '=') glide(around(now.current.k * 1.4, middle))
    else if (e.key === '-') glide(around(now.current.k / 1.4, middle))
    else if (e.key === '0') glide({ k: 1, x: 0, y: 0 })
  }

  return {
    box, w, h, k: view.k, x: view.x, y: view.y,
    inside: (e) => inside(spot(e)),
    // Moves the page only when this part (in content pixels) is not well in view.
    show(r, room = 40) {
      const { k, x, y } = now.current
      const fit = (from, len, at, all) => {
        const a = at + from * k
        const b = a + len * k
        if (a >= room && b <= all - room) return at
        return len * k > all - room * 2 ? room - from * k : all / 2 - (from + len / 2) * k
      }
      const to = { k, x: fit(r.x, r.w, x, box.w), y: fit(r.y, r.h, y, box.h) }
      if (to.x !== x || to.y !== y) glide(to)
    },
    reset: () => apply({ k: 1, x: 0, y: 0 }),
    area: {
      ref: area, tabIndex: 0, onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onKeyDown: key,
      style: { touchAction: 'none' },
    },
    content: {
      style: {
        position: 'absolute', left: 0, top: 0, width: w, height: h, transformOrigin: '0 0',
        transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transition: ease ? 'transform .22s ease-out' : 'none',
      },
    },
  }
}

export const contain = (w, h, pad = 0) => (box) => {
  const k = Math.max(0, Math.min((box.w - pad * 2) / w, (box.h - pad * 2) / h))
  return { w: w * k, h: h * k }
}
