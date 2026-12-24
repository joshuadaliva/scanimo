import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { applyFilter, shrink } from '../cv'
import { clearDraft, flatten, getDraft, saveDraft, shapeChanged } from '../draft'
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
  const keep = () => { draft.filter = filter; draft.rotation = turn }

  return (
    <div className="flex h-dvh flex-col">
      <TopBar title={draft.number ? `Page ${draft.number}` : 'Choose a look'} onBack={() => { keep(); draft.editing ? go(`/doc/${draft.docId}`) : go(-1) }} />
      <div className="flex min-h-0 flex-1 items-center justify-center p-5">
        {looks ? <Preview canvas={looks[filter]} turn={turn} /> : !error && <Spinner />}
      </div>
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
  const box = useRef()
  const ref = useDraw(canvas)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const side = Math.abs(turn / 90) % 2 === 1
  useEffect(() => {
    const fit = () => {
      if (!box.current) return
      const r = box.current.getBoundingClientRect()
      const k = Math.min(r.width / (side ? canvas.height : canvas.width), r.height / (side ? canvas.width : canvas.height))
      setSize({ w: canvas.width * k, h: canvas.height * k })
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(box.current)
    return () => o.disconnect()
  }, [canvas, side])
  return (
    <div ref={box} className="flex size-full items-center justify-center">
      <canvas ref={ref} role="img" aria-label="Page preview" className="shrink-0 shadow-[0_8px_28px_rgba(18,25,43,0.14)] transition-transform duration-200 motion-reduce:transition-none"
        style={{ width: size.w, height: size.h, transform: `rotate(${turn}deg)` }} />
    </div>
  )
}
