import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { applyFilter, shrink } from '../cv'
import { clearDraft, flatten, getDraft, saveDraft, shapeChanged } from '../draft'
import { contain, useZoom } from '../zoom'
import { Button, ConfirmSheet, IconButton, Notice, Spinner, TopBar } from '../components/ui'

const FILTERS = [['original', 'Original'], ['magic', 'Magic color'], ['gray', 'Grayscale'], ['bw', 'B&W']]

export default function Filters() {
  const [draft] = useState(getDraft)
  return draft ? <Editor draft={draft} /> : <Navigate to="/" replace />
}

function Editor({ draft }) {
  const go = useNavigate()
  const [looks, setLooks] = useState(null) // { magic: canvas, ... }
  const [filter, setFilter] = useState(draft.filter)
  const [turn, setTurn] = useState(draft.rotation)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ask, setAsk] = useState(false)

  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        const flat = await flatten(draft)
        const small = shrink(flat, flat.width, flat.height, 1100)
        const made = {}
        for (const [id] of FILTERS) made[id] = await applyFilter(small, id)
        if (!off) setLooks(made)
      } catch (e) { if (!off) setError(e.message) }
    })()
    return () => { off = true }
  }, [draft])

  async function save(sure) {
    keep()
    if (draft.hasAi && sure !== true && shapeChanged(draft)) return setAsk(true)
    setAsk(false)
    setBusy(true)
    try {
      const id = await saveDraft(draft)
      clearDraft()
      go(`/doc/${id}`, { replace: true })
    } catch (e) {
      setBusy(false)
      setError(e.name === 'QuotaExceededError' ? 'This phone is out of space. Delete some files and try again.' : e.message)
    }
  }
  // The preview is small to be fast. The chosen look is then made again in full size, for zooming in.
  const [sharp, setSharp] = useState(null) // { id, canvas }
  useEffect(() => {
    if (!looks) return
    let off = false
    const wait = setTimeout(async () => {
      try {
        const canvas = await applyFilter(await flatten(draft), filter)
        if (!off) setSharp({ id: filter, canvas })
      } catch { /* the small preview stays */ }
    }, 250)
    return () => { off = true; clearTimeout(wait) }
  }, [looks, filter])
  const keep = () => { draft.filter = filter; draft.rotation = turn }

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar title={draft.number ? `Page ${draft.number}` : 'Choose a look'} onBack={() => { keep(); draft.editing ? go(`/doc/${draft.docId}`) : go(-1) }} />
      {looks ? <Preview canvas={sharp?.id === filter ? sharp.canvas : looks[filter]} turn={turn} />
        : <div className="flex min-h-0 flex-1 items-center justify-center">{!error && <Spinner />}</div>}
      <div className="safe-bottom shrink-0 border-t border-line bg-surface px-5 pt-4">
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          <div role="group" aria-label="Filters" className="flex justify-between gap-2.5">
            {FILTERS.map(([id, name]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
                className={`flex min-w-0 flex-1 flex-col items-center gap-2 text-[13px] ${filter === id ? 'font-bold text-accent' : 'font-semibold'}`}>
                <span className={`block h-22 w-full max-w-19 overflow-hidden rounded-xl bg-mat ${filter === id ? 'ring-3 ring-accent' : 'ring-1 ring-line'}`}>
                  {looks && <Thumb canvas={looks[id]} />}
                </span>
                <span className="whitespace-nowrap">{name}</span>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <IconButton icon="crop" label="Adjust corners" className="size-14 bg-ground" onClick={() => { keep(); draft.editing ? go('/crop') : go(-1) }} />
            <IconButton icon="left" label="Rotate left" className="size-14 bg-ground" onClick={() => setTurn(turn - 90)} />
            <IconButton icon="right" label="Rotate right" className="size-14 bg-ground" onClick={() => setTurn(turn + 90)} />
            <Button className="min-w-0 flex-1" busy={busy} disabled={!looks} onClick={() => save()}>Save page</Button>
          </div>
        </div>
      </div>
      {ask && (
        <ConfirmSheet title="Remove the AI page?" action="Save and remove" onClose={() => setAsk(false)} onYes={() => save(true)}
          text="The corners or rotation changed, so the AI page no longer matches. You can scan it with AI again." />
      )}
      <Notice onClose={() => setError('')}>{error}</Notice>
    </div>
  )
}

function useDraw(canvas, max) {
  const ref = useRef()
  useEffect(() => {
    const s = max ? shrink(canvas, canvas.width, canvas.height, max) : canvas
    ref.current.width = s.width
    ref.current.height = s.height
    ref.current.getContext('2d').drawImage(s, 0, 0)
  }, [canvas, max])
  return ref
}
function Thumb({ canvas }) {
  return <canvas ref={useDraw(canvas, 260)} aria-hidden="true" className="block size-full object-cover object-top" />
}

// Turns with CSS, sized so the turned page still fits.
function Preview({ canvas, turn }) {
  const ref = useDraw(canvas)
  const side = Math.abs(turn / 90) % 2 === 1
  const zoom = useZoom({ size: side ? contain(canvas.height, canvas.width, 20) : contain(canvas.width, canvas.height, 20), pad: 20 })
  useEffect(() => zoom.reset(), [turn])
  const w = side ? zoom.h : zoom.w
  const h = side ? zoom.w : zoom.h
  return (
    <div {...zoom.area} aria-label="Page preview. Pinch to zoom." className="relative min-h-0 flex-1 overflow-hidden select-none">
      <div {...zoom.content}>
        <canvas ref={ref} role="img" aria-label="Page preview" className="absolute max-w-none shadow-[0_8px_28px_rgba(18,25,43,0.14)] transition-transform duration-200 motion-reduce:transition-none"
          style={{ width: w, height: h, left: (zoom.w - w) / 2, top: (zoom.h - h) / 2, transform: `rotate(${turn}deg)` }} />
      </div>
    </div>
  )
}
