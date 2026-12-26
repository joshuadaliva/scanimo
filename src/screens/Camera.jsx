import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { WHOLE, findPaper, isBlurry, likeness, newCanvas, shrink, warmup } from '../cv'
import { quickSave, startDraft } from '../draft'
import { pagesOf } from '../db'
import { addSaving, endSaving } from '../saving'
import { usePhotoUpload } from '../upload'
import { BlobImage, Button, Icon, IconButton, Notice, Spinner } from '../components/ui'

const HOLD = 1100 // ms the paper must stay still before auto-capture
const WAIT = 3500 // ms to wait for a sharp picture. After that it is taken anyway, and marked.
const SAME = 0.78 // below this likeness, another page is in the same place
const EDGE = 28 // room for the shadow around a jumping page
const moved = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)))

export default function Camera() {
  const go = useNavigate()
  const [params, setParams] = useSearchParams()
  const docId = Number(params.get('doc')) || undefined
  const pageId = Number(params.get('page')) || undefined // set when retaking a page
  const folderId = Number(params.get('folder')) || undefined

  const video = useRef()
  const box = useRef()
  const file = useRef()
  const live = useRef({ steadySince: 0, last: null, taken: null, busy: false })
  const [state, setState] = useState('starting') // starting | on | error
  const [problem, setProblem] = useState('')
  const [quad, setQuad] = useState(null) // points on screen
  const [hold, setHold] = useState(0)
  const [soft, setSoft] = useState(false) // waiting for a sharp picture
  const [auto, setAuto] = useState(true)
  const [many, setMany] = useState(!!docId && !pageId && !params.has('one'))
  const [torch, setTorch] = useState(null) // null = this phone can't
  const [zoom, setZoom] = useState(null) // { min, max, now }, null = this phone can't
  const pinch = useRef({ at: new Map(), want: null })
  const [saving, setSaving] = useState(0)
  const [opening, setOpening] = useState(false) // the corner was tapped before the first page was saved
  useEffect(() => { if (opening && docId) go(`/doc/${docId}`) }, [opening, docId])
  const [flash, setFlash] = useState(0)
  const [error, setError] = useState('')
  const queue = useRef(Promise.resolve())
  const gone = useRef(false)
  const visit = useRef({ docId }) // shared with the scan screen, so it knows which photos are still coming
  const slot = useRef() // the corner where scanned pages are collected
  const [jumps, setJumps] = useState([]) // pages on their way to it
  const [landed, setLanded] = useState('') // the last page that got there
  const target = useRef()
  target.current = { docId: target.current?.docId || docId, pageId, folderId }

  const upload = usePhotoUpload(target.current, 'Camera')
  const pages = useLiveQuery(() => (docId ? pagesOf(docId) : []), [docId]) || []

  // Start the camera
  useEffect(() => {
    let stream
    let off = false
    gone.current = false
    warmup().catch(() => setError('The scanner could not load. Check your internet and reload the app.'))
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure')
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        })
        if (off) return stream.getTracks().forEach((t) => t.stop())
        video.current.srcObject = stream
        await video.current.play().catch(() => {})
        const track = stream.getVideoTracks()[0]
        const can = track.getCapabilities?.() || {}
        if (can.torch) setTorch(false)
        if (can.zoom?.max > can.zoom?.min) setZoom({ min: can.zoom.min, max: Math.min(can.zoom.max, can.zoom.min * 8), now: track.getSettings().zoom || can.zoom.min })
        setState('on')
      } catch (e) {
        if (off) return
        setState('error')
        setProblem(
          e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in your browser’s site settings, then reload.'
            : e.message === 'insecure' ? 'The camera only works on HTTPS or localhost.'
              : e.name === 'NotFoundError' ? 'No camera was found on this device.'
                : 'The camera is not available. Another app may be using it.')
      }
    })()
    return () => { off = true; gone.current = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])

  async function capture() {
    const v = video.current
    if (live.current.busy || !v?.videoWidth) return
    live.current.busy = true
    const photo = shrink(v, v.videoWidth, v.videoHeight, 3000)
    setFlash((n) => n + 1)
    setHold(0)
    setSoft(false)
    live.current.steadySince = 0
    live.current.taken = live.current.last
    live.current.takenPage = live.current.page
    live.current.other = 0
    if (!many) {
      try {
        await startDraft(photo, target.current)
        go('/crop', { state: { from: 'Camera' } })
      } catch (e) {
        setError(e.message)
        live.current.busy = false
      }
      return
    }
    // Many pages: keep the camera open, save in the background one by one.
    setSaving((n) => n + 1)
    visit.current.docId = target.current.docId
    addSaving(visit.current)
    jump(photo)
    queue.current = queue.current.then(async () => {
      try {
        const id = await quickSave(photo, { ...target.current, left: () => gone.current })
        if (!target.current.docId) {
          target.current.docId = visit.current.docId = id
          if (!gone.current) setParams({ doc: id }, { replace: true })
        }
      } catch (e) {
        setError(e.message)
        setLanded('') // it was not saved
        setOpening(false)
      } finally {
        setSaving((n) => n - 1)
        endSaving(visit.current)
      }
    })
    setTimeout(() => { live.current.busy = false }, 500)
  }
  // Cuts the paper out right where it is on the screen, so it can jump to the corner.
  // It is drawn once with its shadow, so the phone only has to move one picture.
  function jump(photo) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const v = video.current
    const r = box.current.getBoundingClientRect()
    const k = Math.max(r.width / v.videoWidth, r.height / v.videoHeight)
    const w = v.videoWidth * k
    const h = v.videoHeight * k
    const left = r.left + (r.width - w) / 2
    const top = r.top + (r.height - h) / 2
    const at = (live.current.last || WHOLE).map((p) => [Math.min(r.right, Math.max(r.left, left + p.x * w)), Math.min(r.bottom, Math.max(r.top, top + p.y * h))])
    const xs = at.map((p) => p[0])
    const ys = at.map((p) => p[1])
    const x = Math.min(...xs)
    const y = Math.min(...ys)
    const page = { id: performance.now(), x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
    const sharp = Math.min(2, devicePixelRatio || 1)
    const c = newCanvas(Math.round((page.w + EDGE * 2) * sharp), Math.round((page.h + EDGE * 2) * sharp))
    const g = c.getContext('2d')
    g.scale(sharp, sharp)
    g.translate(EDGE - x, EDGE - y)
    g.beginPath()
    at.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p))
    g.closePath()
    g.shadowColor = 'rgba(0,0,0,.5)'
    g.shadowBlur = 18 * sharp
    g.shadowOffsetY = 6 * sharp
    g.fill()
    g.shadowColor = 'transparent'
    g.clip()
    g.drawImage(photo, left, top, w, h)
    const tiny = newCanvas(Math.round(page.w / 3), Math.round(page.h / 3))
    tiny.getContext('2d').drawImage(c, EDGE * sharp, EDGE * sharp, page.w * sharp, page.h * sharp, 0, 0, tiny.width, tiny.height)
    setJumps((l) => [...l, { ...page, canvas: c, tiny: tiny.toDataURL() }])
  }
  function land(page) {
    setJumps((l) => l.filter((p) => p !== page))
    setLanded(page.tiny)
    slot.current?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(.95)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' })
  }
  const shoot = useRef()
  shoot.current = capture

  // Look for the paper a few times each second
  useEffect(() => {
    if (state !== 'on') return
    let stop = false
    let timer
    const look = async () => {
      const v = video.current
      const l = live.current
      if (v?.videoWidth && !document.hidden && !l.busy) {
        try {
          const { corners: c, seen } = await findPaper(v, v.videoWidth, v.videoHeight, true)
          if (stop || l.busy) return again()
          const now = performance.now()
          if (c) {
            const still = l.last && moved(c, l.last) < 0.02
            if (!still) l.steadySince = now
            // After a shot, wait for a new page before taking another by itself.
            if (l.taken && moved(c, l.taken) > 0.09) l.taken = null
            // A stack of papers: the next page lies in the same place, but looks different.
            l.page = seen
            if (l.taken && l.takenPage) {
              l.other = still && likeness(seen, l.takenPage) < SAME ? l.other + 1 : 0
              if (l.other >= 3) { l.taken = null; l.steadySince = now }
            }
            l.last = still ? c.map((p, i) => ({ x: (p.x + l.last[i].x) / 2, y: (p.y + l.last[i].y) / 2 })) : c
            l.lost = 0
            const r = box.current.getBoundingClientRect()
            const k = Math.max(r.width / v.videoWidth, r.height / v.videoHeight)
            const dx = (r.width - v.videoWidth * k) / 2
            const dy = (r.height - v.videoHeight * k) / 2
            setQuad(l.last.map((p) => `${(p.x * v.videoWidth * k + dx).toFixed(1)},${(p.y * v.videoHeight * k + dy).toFixed(1)}`).join(' '))
            const part = auto && !l.taken ? Math.min(1, (now - l.steadySince) / HOLD) : 0
            setHold(part)
            if (part >= 1) {
              const wait = now - l.steadySince < HOLD + WAIT && await isBlurry(v, v.videoWidth, v.videoHeight, l.last)
              if (stop) return
              setSoft(wait)
              if (!wait) shoot.current()
            } else setSoft(false)
          } else if ((l.lost = (l.lost || 0) + 1) > 2) {
            l.last = null
            l.taken = null
            setQuad(null)
            setHold(0)
            setSoft(false)
          }
        } catch { /* the notice from warmup() already tells what is wrong */ }
      }
      again()
    }
    const again = () => { if (!stop) timer = setTimeout(look, 90) }
    look()
    return () => { stop = true; clearTimeout(timer) }
  }, [state, auto])

  async function toggleTorch() {
    try {
      await video.current.srcObject.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !torch }] })
      setTorch(!torch)
    } catch { setTorch(null) }
  }

  // Pinch to zoom the camera. Only the newest wish is sent, because cameras answer slowly.
  async function zoomTo(n) {
    const v = Math.min(zoom.max, Math.max(zoom.min, n))
    setZoom((z) => ({ ...z, now: v }))
    const p = pinch.current
    const busy = p.want !== null
    p.want = v
    if (busy) return
    while (p.want !== null) {
      const next = p.want
      try { await video.current.srcObject.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: next }] }) } catch { /* keep the last zoom */ }
      if (p.want === next) p.want = null
    }
  }
  const spread = () => { const [a, b] = [...pinch.current.at.values()]; return Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) }
  const fingers = zoom && {
    onPointerDown: (e) => {
      const p = pinch.current
      if (e.isPrimary) p.at.clear()
      p.at.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (p.at.size === 2) p.from = { d: spread(), zoom: zoom.now }
    },
    onPointerMove: (e) => {
      const p = pinch.current
      if (!p.at.has(e.pointerId)) return
      p.at.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (p.at.size === 2) zoomTo((p.from.zoom * spread()) / p.from.d)
    },
    onPointerUp: (e) => pinch.current.at.delete(e.pointerId),
    onPointerCancel: (e) => pinch.current.at.delete(e.pointerId),
  }

  const count = Math.max(0, pages.length + saving - jumps.length) // goes up when the page lands
  const leave = () => { gone.current = true; go(docId ? `/doc/${docId}` : '/') }
  const hint = !quad ? 'Point at a paper' : !auto ? 'Page found' : live.current.taken ? 'Saved. Show the next page' : soft ? 'Blurry. Hold still, or move back a little' : 'Page found. Hold still…'

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col bg-night text-white">
      <header className="safe-top flex shrink-0 items-center justify-between px-3 pb-3">
        <IconButton icon="x" label="Close camera" onClick={leave} />
        <button type="button" aria-pressed={auto} onClick={() => setAuto(!auto)}
          className="h-11 rounded-[14px] border border-nightline bg-night2 px-4 text-sm font-semibold">Auto-capture {auto ? 'on' : 'off'}</button>
        {torch === null ? <span className="w-11" /> : (
          <IconButton icon="bolt" label={torch ? 'Turn flash off' : 'Turn flash on'} onClick={toggleTorch} className={torch ? 'bg-marker text-[#12192b]' : ''} />
        )}
      </header>

      <div ref={box} {...fingers} className="relative min-h-0 flex-1 touch-none overflow-hidden bg-black">
        <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" />
        {quad && (
          <svg aria-hidden="true" className="absolute inset-0 size-full">
            <polygon points={quad} fill="rgba(127,149,255,.18)" stroke="#7F95FF" strokeWidth="3" strokeLinejoin="round" />
          </svg>
        )}
        {flash > 0 && <div key={flash} className="blink pointer-events-none absolute inset-0 bg-white opacity-0" />}
        {zoom && zoom.now > zoom.min * 1.02 && (
          <button type="button" aria-label="Reset camera zoom" onClick={() => zoomTo(zoom.min)} className="absolute top-3 left-1/2 h-11 -translate-x-1/2 rounded-xl bg-night2/85 px-4 text-[15px] font-bold tabular-nums">{(zoom.now / zoom.min).toFixed(1)}×</button>
        )}
        {state === 'starting' && <div className="absolute inset-0 flex items-center justify-center"><Spinner /></div>}
        {state === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-night p-8 text-center">
            <p className="max-w-xs text-base leading-normal">{problem}</p>
            <Button icon="image" look="white" busy={upload.busy} onClick={() => file.current.click()}>Upload a photo</Button>
          </div>
        )}
        {state === 'on' && (
          <div aria-live="polite" className="absolute inset-x-0 bottom-5 flex justify-center">
            <span className={`rounded-xl px-4.5 py-2.5 text-[15px] font-bold ${quad ? 'bg-marker text-[#12192b]' : 'bg-night2 text-white'}`}>{hint}</span>
          </div>
        )}
      </div>

      <div className="safe-bottom flex shrink-0 flex-col gap-4 px-6 pt-4">
        {!pageId && (
          <div className="flex justify-center gap-1">
            {[[false, 'One page'], [true, 'Many pages']].map(([v, text]) => (
              <button key={text} type="button" aria-pressed={many === v} onClick={() => setMany(v)}
                className={`h-11 rounded-xl px-4 text-sm ${many === v ? 'bg-night2 font-bold' : 'font-semibold text-nightmuted'}`}>{text}</button>
            ))}
          </div>
        )}
        <div className="mx-auto flex w-full max-w-sm items-center justify-between">
          <button type="button" aria-label="Upload a photo" disabled={upload.busy} onClick={() => file.current.click()} className="flex size-14 items-center justify-center rounded-2xl bg-night2">
            {upload.busy ? <Spinner size={22} /> : <Icon name="image" size={24} />}
          </button>
          <button type="button" aria-label="Take the scan" disabled={state !== 'on'} onClick={capture} className="size-21 rounded-full disabled:opacity-40">
            <svg aria-hidden="true" viewBox="0 0 84 84">
              <circle cx="42" cy="42" r="38" fill="none" stroke="#2A344B" strokeWidth="5" />
              <circle cx="42" cy="42" r="38" fill="none" stroke="#FFE45C" strokeWidth="5" strokeLinecap="round" pathLength="100"
                strokeDasharray={`${hold * 100} 100`} opacity={hold ? 1 : 0} transform="rotate(-90 42 42)" />
              <circle cx="42" cy="42" r="29" fill="#fff" />
            </svg>
          </button>
          <div ref={slot} className="size-14">
            {count > 0 && !pageId && <button type="button" disabled={!docId && !saving} onClick={() => (docId ? go(`/doc/${docId}`) : setOpening(true))} aria-label={`Done, open the ${count} scanned`} className="relative flex size-14 items-center justify-center">
              {landed ? <img src={landed} alt="" className="max-h-13 max-w-10 rounded" /> : pages.length ? <BlobImage blob={pages.at(-1).thumb} alt="" className="max-h-13 max-w-10 rounded" /> : <Spinner size={22} />}
              {opening && <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/45"><Spinner size={24} /></span>}
              <span className="absolute -top-1 -right-0.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-pen px-1.5 text-[13px] font-bold">{count}</span>
            </button>}
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
        {jumps.map((p) => <Jump key={p.id} page={p} to={slot} onEnd={() => land(p)} />)}
      </div>
      <input ref={file} type="file" accept="image/*" multiple={!pageId} hidden onChange={(e) => { upload.start([...e.target.files]); e.target.value = '' }} />
      <Notice onClose={() => { setError(''); upload.clear() }}>{error || upload.error}</Notice>
    </div>
  )
}

// A page that hops up and jumps to the corner. Sideways and down are moved apart, which makes the curve.
function Jump({ page, to, onEnd }) {
  const side = useRef()
  const down = useRef()
  useLayoutEffect(() => {
    down.current.replaceChildren(page.canvas)
    const t = to.current.getBoundingClientRect()
    const dx = t.left + t.width / 2 - page.x - page.w / 2
    const dy = t.top + t.height / 2 - page.y - page.h / 2
    const time = { duration: 620, fill: 'forwards' }
    const a = side.current.animate([{ transform: 'none' }, { transform: `translateX(${dx}px)` }], { ...time, easing: 'cubic-bezier(.45,0,.6,1)' })
    const b = down.current.animate([
      { transform: 'none', easing: 'ease-out' },
      { transform: 'translateY(-26px) scale(.92) rotate(-2deg)', offset: 0.28, easing: 'cubic-bezier(.5,0,.8,.6)' },
      { transform: `translateY(${dy}px) scale(${Math.min(40 / page.w, 52 / page.h)}) rotate(0deg)` },
    ], time)
    b.onfinish = onEnd
    return () => { b.onfinish = null; a.cancel(); b.cancel() }
  }, [])
  return (
    <div ref={side} className="absolute" style={{ left: page.x - EDGE, top: page.y - EDGE, width: page.w + EDGE * 2, height: page.h + EDGE * 2 }}>
      <div ref={down} className="size-full *:size-full" />
    </div>
  )
}
