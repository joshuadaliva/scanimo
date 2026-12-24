import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { GUESS, WHOLE, detect, validCorners } from '../cv'
import { getDraft } from '../draft'
import { Button, Icon, Notice, TopBar } from '../components/ui'

const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
const SIDES = ['Top', 'Right', 'Bottom', 'Left']
const PAD = 26
const clamp = (n) => Math.min(1, Math.max(0, n))

export default function Crop() {
  const draft = getDraft()
  return draft ? <Editor draft={draft} /> : <Navigate to="/" replace />
}

function Editor({ draft }) {
  const go = useNavigate()
  const area = useRef()
  const view = useRef()
  const loupe = useRef()
  const [size, setSize] = useState(null) // { w, h } of the photo on screen
  const [corners, setCorners] = useState(draft.corners)
  const [drag, setDrag] = useState(null) // { point } while a finger is down
  const [note, setNote] = useState(draft.found ? '' : 'No paper edges found. Drag the corners to the page.')
  const start = useRef()
  const { photo } = draft

  // Fit the photo in the free space
  useEffect(() => {
    const fit = () => {
      if (!area.current) return
      const w = area.current.clientWidth - PAD * 2
      const h = area.current.clientHeight - PAD * 2
      const k = Math.min(w / photo.width, h / photo.height)
      setSize({ w: photo.width * k, h: photo.height * k })
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(area.current)
    return () => o.disconnect()
  }, [photo])

  useEffect(() => {
    if (!size) return
    const c = view.current
    const dpr = Math.min(2, devicePixelRatio || 1)
    c.width = size.w * dpr
    c.height = size.h * dpr
    const ctx = c.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(photo, 0, 0, c.width, c.height)
  }, [size, photo])

  // Zoom circle
  useEffect(() => {
    if (!drag || !loupe.current) return
    const c = loupe.current
    const ctx = c.getContext('2d')
    const span = photo.width * (52 / size.w)
    const p = drag.point
    ctx.fillStyle = '#0C111D'
    ctx.fillRect(0, 0, 208, 208)
    ctx.drawImage(photo, p.x * photo.width - span / 2, p.y * photo.height - span / 2, span, span, 0, 0, 208, 208)
    ctx.save()
    ctx.scale(208 / span, 208 / span)
    ctx.translate(span / 2 - p.x * photo.width, span / 2 - p.y * photo.height)
    ctx.beginPath()
    corners.forEach((q, i) => ctx[i ? 'lineTo' : 'moveTo'](q.x * photo.width, q.y * photo.height))
    ctx.closePath()
    ctx.lineWidth = (span / 208) * 5
    ctx.strokeStyle = '#7F95FF'
    ctx.stroke()
    ctx.restore()
  }, [drag, corners, photo, size])

  // which = list of corners that move together (one corner, or two for a side)
  const move = (which, dx, dy, from) => {
    const lo = { x: Math.min(...which.map((i) => from[i].x)), y: Math.min(...which.map((i) => from[i].y)) }
    const hi = { x: Math.max(...which.map((i) => from[i].x)), y: Math.max(...which.map((i) => from[i].y)) }
    const mx = Math.min(1 - hi.x, Math.max(-lo.x, dx))
    const my = Math.min(1 - hi.y, Math.max(-lo.y, dy))
    return from.map((p, i) => (which.includes(i) ? { x: clamp(p.x + mx), y: clamp(p.y + my) } : p))
  }
  const middle = (c, which) => ({ x: which.reduce((s, i) => s + c[i].x, 0) / which.length, y: which.reduce((s, i) => s + c[i].y, 0) / which.length })

  const grip = (which, label) => ({
    type: 'button',
    'aria-label': `${label}. Drag it, or use the arrow keys.`,
    style: { left: middle(corners, which).x * size.w - 22, top: middle(corners, which).y * size.h - 22 },
    onPointerDown: (e) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      start.current = { x: e.clientX, y: e.clientY, corners }
      setDrag({ point: middle(corners, which) })
      setNote('')
    },
    onPointerMove: (e) => {
      if (!start.current) return
      const next = move(which, (e.clientX - start.current.x) / size.w, (e.clientY - start.current.y) / size.h, start.current.corners)
      setCorners(next)
      setDrag({ point: middle(next, which) })
    },
    onPointerUp: () => { start.current = null; setDrag(null) },
    onPointerCancel: () => { start.current = null; setDrag(null) },
    onKeyDown: (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (!d) return
      e.preventDefault()
      setCorners(move(which, d[0] * 0.004, d[1] * 0.004, corners))
    },
    className: 'absolute flex size-11 touch-none items-center justify-center rounded-full',
  })

  async function findEdges() {
    try {
      const c = await detect(photo, photo.width, photo.height)
      setCorners(c || GUESS)
      setNote(c ? '' : 'No paper edges found. Drag the corners to the page.')
    } catch (e) { setNote(e.message) }
  }
  function next() {
    if (!validCorners(corners)) return setNote('The corners are crossed. Drag them back to the page’s corners.')
    draft.corners = corners
    draft.flat = null
    go('/filters')
  }
  const retake = () => {
    const q = new URLSearchParams()
    if (draft.docId) q.set('doc', draft.docId)
    if (draft.pageId) q.set('page', draft.pageId)
    if (draft.folderId) q.set('folder', draft.folderId)
    go(`/camera?${q}`, { replace: true })
  }
  const tool = (icon, text, onClick) => (
    <button type="button" onClick={onClick} className="flex min-h-15 flex-1 flex-col items-center justify-center gap-1.5 text-[13px] font-semibold"><Icon name={icon} size={24} />{text}</button>
  )
  const points = size && corners.map((p) => `${p.x * size.w},${p.y * size.h}`).join(' ')

  return (
    <div className="flex h-dvh flex-col bg-night text-white">
      <TopBar title="Adjust corners" onBack={() => go(-1)} />
      <div ref={area} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#05080f] select-none">
        {size && (
          <div className="relative" style={{ width: size.w, height: size.h }}>
            <canvas ref={view} className="absolute inset-0 size-full" />
            <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
              <path fillRule="evenodd" fill="rgba(5,8,15,.5)" d={`M0 0H${size.w}V${size.h}H0ZM${points.replaceAll(' ', 'L')}Z`} />
              <polygon points={points} fill="none" stroke="#7F95FF" strokeWidth="3" strokeLinejoin="round" />
            </svg>
            {SIDES.map((s, i) => {
              const j = (i + 1) % 4
              const turn = Math.atan2((corners[j].y - corners[i].y) * size.h, (corners[j].x - corners[i].x) * size.w)
              return (
                <button key={s} {...grip([i, j], `${s} side`)}>
                  <span className="h-2.5 w-8.5 rounded-md border-3 border-pen bg-white" style={{ transform: `rotate(${turn}rad)` }} />
                </button>
              )
            })}
            {NAMES.map((n, i) => (
              <button key={n} {...grip([i], `${n} corner`)}><span className="size-6 rounded-full border-4 border-pen bg-white" /></button>
            ))}
          </div>
        )}
        {drag && (
          <div aria-hidden="true" className={`pointer-events-none absolute top-3 size-26 overflow-hidden rounded-full border-3 border-white ${drag.point.x < 0.5 && drag.point.y < 0.5 ? 'right-4' : 'left-4'}`}>
            <canvas ref={loupe} width="208" height="208" className="size-full" />
            <svg viewBox="0 0 98 98" className="absolute inset-0 size-full" stroke="#2340E0" strokeWidth="2.500"><path d="M49 40v18M40 49h18" /></svg>
          </div>
        )}
      </div>
      <div className="safe-bottom mx-auto flex w-full max-w-xl shrink-0 flex-col gap-3 px-5 pt-3">
        <div className="flex">
          {!draft.editing && tool('camera', 'Retake', retake)}
          {tool('scan', 'Find edges', findEdges)}
          {tool('full', 'Whole photo', () => { setCorners(WHOLE); setNote('') })}
        </div>
        <Button look="white" onClick={next}>Straighten page</Button>
      </div>
      <Notice onClose={() => setNote('')}>{note}</Notice>
    </div>
  )
}
