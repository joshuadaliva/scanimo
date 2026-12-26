import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { GUESS, WHOLE, detect, validCorners } from '../cv'
import { pagesOf } from '../db'
import { clearDraft, findText, getDraft, photoOf, saveDraft, setCorners as keepCorners } from '../draft'
import { contain, useZoom } from '../zoom'
import { Button, Icon, Notice, Sheet, Spinner, TopBar } from '../components/ui'
import { saveError } from './Filters'

const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
const SIDES = ['Top', 'Right', 'Bottom', 'Left']
const PAD = 26
const PATIENCE = 5000 // ms that "Next" is locked for the text check at most. A page saved before that is checked by "Scan with AI".
const clamp = (n) => Math.min(1, Math.max(0, n))

export default function Crop() {
  const draft = getDraft()
  const go = useNavigate()
  const from = useLocation().state?.from // the name of the screen before this one
  const [ready, setReady] = useState(!!draft?.photo)
  const [error, setError] = useState('')
  useEffect(() => {
    let off = false
    if (draft && !ready) photoOf(draft).then(() => { if (!off) setReady(true) }, (e) => { if (!off) setError(e.message) })
    return () => { off = true }
  }, [])
  if (!draft) return <Navigate to="/" replace />
  if (ready) return <Editor draft={draft} from={from} />
  return (
    <div className="flex h-dvh flex-col bg-night text-white">
      <TopBar to={from} title="Adjust corners" onBack={() => go(-1)} />
      <div className="flex flex-1 items-center justify-center">{!error && <Spinner />}</div>
      <Notice onClose={() => go(-1)}>{error}</Notice>
    </div>
  )
}

function Editor({ draft, from }) {
  const go = useNavigate()
  const view = useRef()
  const loupe = useRef()
  const [corners, setCorners] = useState(draft.corners)
  const [drag, setDrag] = useState(null) // { point } while a finger is down
  const [note, setNote] = useState(!draft.found ? 'No paper edges found. Drag the corners to the page.' : draft.blurry ? 'This photo looks blurry. Scan again for clearer text.' : '')
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(!draft.editing && !draft.textOk) // is there text on the photo?
  const [blank, setBlank] = useState('') // there is none, so the user is asked: 'first' = right after the photo, 'next' = after "Next"
  const late = useRef(false) // the check took too long, and has no answer yet
  const now = useRef()
  now.current = corners
  const { photo } = draft

  const zoom = useZoom({ size: contain(photo.width, photo.height, PAD), pad: PAD, grab })
  const size = zoom.w > 0 ? { w: zoom.w, h: zoom.h } : null // the photo on screen, not zoomed

  // The corners can be moved meanwhile, but "Next" waits, so the message never comes when the user is about to leave.
  useEffect(() => {
    if (!checking) return
    let off = false
    const t = setTimeout(() => { late.current = true; setChecking(false) }, PATIENCE)
    findText(draft).then((yes) => {
      clearTimeout(t)
      if (yes) draft.textOk ||= 'found'
      if (off) return
      late.current = false
      setChecking(false)
      setBlank(yes ? '' : 'first')
    })
    return () => { off = true; clearTimeout(t) }
  }, [])
  useEffect(() => () => { now.current = null }, []) // this screen is closed

  useLayoutEffect(() => {
    if (!size) return
    const c = view.current
    // Drawn bigger than shown, so it stays sharp when zoomed in
    const dpr = Math.min(photo.width / size.w, 2.5 * Math.min(2, devicePixelRatio || 1))
    c.width = size.w * dpr
    c.height = size.h * dpr
    const ctx = c.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(photo, 0, 0, c.width, c.height)
  }, [zoom.w, zoom.h, photo])

  // Zoom circle
  useEffect(() => {
    if (!drag || !loupe.current) return
    const c = loupe.current
    const ctx = c.getContext('2d')
    const span = photo.width * (52 / size.w / zoom.k)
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
  }, [drag, corners, photo, zoom.w, zoom.k])

  // which = list of corners that move together (one corner, or two for a side)
  const move = (which, dx, dy, from) => {
    const lo = { x: Math.min(...which.map((i) => from[i].x)), y: Math.min(...which.map((i) => from[i].y)) }
    const hi = { x: Math.max(...which.map((i) => from[i].x)), y: Math.max(...which.map((i) => from[i].y)) }
    const mx = Math.min(1 - hi.x, Math.max(-lo.x, dx))
    const my = Math.min(1 - hi.y, Math.max(-lo.y, dy))
    return from.map((p, i) => (which.includes(i) ? { x: clamp(p.x + mx), y: clamp(p.y + my) } : p))
  }
  const middle = (c, which) => ({ x: which.reduce((s, i) => s + c[i].x, 0) / which.length, y: which.reduce((s, i) => s + c[i].y, 0) / which.length })

  // A corner or side under the finger is dragged. Elsewhere the photo moves, when zoomed in.
  function grab(e) {
    const which = e.target.closest('[data-grip]')?.dataset.grip.split(',').map(Number)
    if (!which) return null
    const from = corners
    setDrag({ point: middle(from, which) })
    setNote('')
    return {
      move({ dx, dy }) {
        const next = move(which, dx / zoom.k / size.w, dy / zoom.k / size.h, from)
        setCorners(next)
        setDrag({ point: middle(next, which) })
      },
      end(done) { setDrag(null); if (!done) setCorners(from) },
    }
  }
  const grip = (which, label) => ({
    type: 'button',
    'data-grip': which.join(),
    'aria-label': `${label}. Drag it, or use the arrow keys.`,
    style: { left: middle(corners, which).x * size.w - 22, top: middle(corners, which).y * size.h - 22, transform: `scale(${1 / zoom.k})` },
    onKeyDown: (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (!d) return
      e.preventDefault()
      setCorners(move(which, d[0] * 0.004, d[1] * 0.004, corners))
    },
    className: 'absolute flex size-11 items-center justify-center rounded-full',
  })

  async function findEdges() {
    try {
      const c = await detect(photo, photo.width, photo.height)
      setCorners(c || GUESS)
      setNote(c ? '' : 'No paper edges found. Drag the corners to the page.')
    } catch (e) { setNote(e.message) }
  }
  // Without text, only "Keep it" goes on. After X it is checked again, because the corners may be on the page now.
  async function hasText() {
    if (draft.textOk || late.current) return true
    setChecking(true)
    const yes = await Promise.race([findText(draft), new Promise((ok) => setTimeout(ok, PATIENCE, 'late'))])
    if (now.current !== corners) { // moved again meanwhile, or the user left
      if (now.current) setChecking(false)
      return false
    }
    setChecking(false)
    if (!yes) setBlank('next')
    else if (yes === true) draft.textOk = 'found'
    return yes
  }
  // A saved page goes back to its editor. A new scan is saved here, and opens with its options.
  async function next() {
    if (!validCorners(corners)) return setNote('The corners are crossed. Drag them back to the page’s corners.')
    keepCorners(draft, corners)
    if (draft.editing) return go('/filters')
    if (!await hasText()) return
    setBusy(true)
    try {
      const docId = await saveDraft(draft)
      const id = draft.pageId || (await pagesOf(docId)).at(-1).id
      clearDraft()
      go(`/view/${id}?new`, { replace: true })
    } catch (e) {
      setBusy(false)
      setNote(saveError(e))
    }
  }
  const keep = () => {
    draft.textOk = 'kept'
    setBlank('')
    if (blank === 'next') next()
  }
  const retake = () => {
    const q = new URLSearchParams()
    if (draft.docId) q.set('doc', draft.docId)
    if (draft.pageId) q.set('page', draft.pageId)
    if (draft.folderId) q.set('folder', draft.folderId)
    q.set('one', '') // the same page again, not many pages
    go(`/camera?${q}`, { replace: true })
  }
  const tool = (icon, text, onClick) => (
    <button type="button" onClick={onClick} className="flex min-h-15 flex-1 flex-col items-center justify-center gap-1.5 text-[13px] font-semibold"><Icon name={icon} size={24} />{text}</button>
  )
  const points = size && corners.map((p) => `${p.x * size.w},${p.y * size.h}`).join(' ')

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col bg-night text-white">
      <TopBar to={from} title="Adjust corners" onBack={() => !busy && go(-1)} />
      <div {...zoom.area} aria-label="Photo. Pinch to zoom." className="relative min-h-0 flex-1 overflow-hidden bg-[#05080f] select-none">
        {size && (
          <div {...zoom.content}>
            <canvas ref={view} className="absolute inset-0 size-full" />
            {checking && <span aria-hidden="true" className="sweep pointer-events-none absolute -inset-x-3 inset-y-0 z-10"><span className="block h-1 rounded-full bg-[#7F95FF] shadow-[0_0_14px_4px_#2340e0]" /></span>}
            <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
              <path fillRule="evenodd" fill="rgba(5,8,15,.5)" d={`M0 0H${size.w}V${size.h}H0ZM${points.replaceAll(' ', 'L')}Z`} />
              <polygon points={points} fill="none" stroke="#7F95FF" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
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
          {tool('scan', 'Find edges', findEdges)}
          {tool('full', 'Whole photo', () => { setCorners(WHOLE); setNote('') })}
        </div>
        <div className="flex gap-2.5">
          {!draft.editing && <Button icon="camera" look="night" className="flex-1" disabled={busy} onClick={retake}>Scan again</Button>}
          <Button look="white" className="flex-1" busy={busy || checking} onClick={next}>{checking ? 'Checking' : 'Next'}</Button>
        </div>
      </div>
      <Notice onClose={() => setNote('')}>{!checking && !blank && note}</Notice>
      {blank && !drag && !busy && (
        <Sheet title="No text found" onClose={() => setBlank('')}>
          <p className="text-base leading-normal text-muted">This does not look like a page with words. You can scan again, or keep it as a photo.</p>
          <Button icon="camera" onClick={retake}>Scan again</Button>
          <Button look="plain" onClick={keep}>Keep it</Button>
        </Sheet>
      )}
    </div>
  )
}
