import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { clearDraft, getDraft, saveDraft } from '../draft'
import { unturn } from '../erase'
import { useErased, useLook } from '../look'
import { useZoom } from '../zoom'
import PageCanvas, { fitTurned } from '../components/PageCanvas'
import { backName, Button, ConfirmSheet, IconButton, Notice, Spinner, TopBar } from '../components/ui'
import { saveError } from './Filters'

export default function Erase() {
  const [draft] = useState(getDraft)
  return draft ? <Eraser draft={draft} /> : <Navigate to="/" replace />
}

function Eraser({ draft }) {
  const go = useNavigate()
  const [past, setPast] = useState([draft.erase || []]) // every step, for undo
  const [at, setAt] = useState(0)
  const [brush, setBrush] = useState(26) // on the screen, so zooming in makes it finer
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ask, setAsk] = useState(false)
  const strokes = past[at]
  const look = useLook(draft, draft.filter, { small: false })
  const canvas = useErased(look.canvas, strokes)
  const changed = strokes !== past[0]

  const change = (next) => { setPast([...past.slice(0, at + 1), next]); setAt(at + 1) }
  // Opened from the page itself: Done also saves. From the editor: back to the editor.
  const leave = () => (draft.only === 'erase' ? go(draft.back, { replace: true, state: { scan: true } }) : go(-1))
  async function done() {
    draft.erase = strokes
    if (draft.only !== 'erase' || !changed) return leave()
    setBusy(true)
    try {
      await saveDraft(draft)
      clearDraft()
      leave()
    } catch (e) {
      setBusy(false)
      setError(saveError(e))
    }
  }

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar to={draft.only === 'erase' ? backName(draft.back) : 'Edit'} title="Erase marks" onBack={() => (changed ? setAsk(true) : leave())} />
      {canvas ? <Board canvas={canvas} turn={draft.rotation} brush={brush} onStroke={(s) => change([...strokes, s])} />
        : <div className="flex min-h-0 flex-1 items-center justify-center">{!look.error && <Spinner />}</div>}
      <div className="safe-bottom shrink-0 border-t border-line bg-surface px-5 pt-4">
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          <p className="text-sm text-muted">Rub over a mark to remove it. Use two fingers to zoom.</p>
          <label className="flex items-center gap-3">
            <span className="sr-only">Brush size</span>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-ink" />
            <input type="range" min="10" max="70" value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="h-8 min-w-0 flex-1 accent-pen" />
            <span aria-hidden="true" className="size-5.5 shrink-0 rounded-full bg-ink" />
          </label>
          <div className="flex gap-2">
            <IconButton icon="left" label="Undo" className="h-14 w-12.5 bg-ground" disabled={!at || busy} onClick={() => setAt(at - 1)} />
            <IconButton icon="right" label="Redo" className="h-14 w-12.5 bg-ground" disabled={at === past.length - 1 || busy} onClick={() => setAt(at + 1)} />
            <Button look="plain" className="min-w-0 flex-1 px-2" disabled={!strokes.length || busy} onClick={() => change([])}>Start over</Button>
            <Button className="min-w-0 flex-1 px-2" busy={busy} disabled={!canvas} onClick={done}>Done</Button>
          </div>
        </div>
      </div>
      {ask && <ConfirmSheet title="Leave without saving?" text="The marks you just erased will come back." action="Leave" onClose={() => setAsk(false)} onYes={leave} />}
      <Notice onClose={() => setError('')}>{error || look.error}</Notice>
    </div>
  )
}

const inPage = (n) => Math.min(1, Math.max(0, n))

function Board({ canvas, turn, brush, onStroke }) {
  const [live, setLive] = useState(null) // the stroke being made
  const side = Math.abs(turn / 90) % 2 === 1
  const place = (p) => unturn(inPage(p.x / zoom.w), inPage(p.y / zoom.h), turn)
  const radius = () => brush / 2 / zoom.k / (side ? zoom.h : zoom.w)
  const zoom = useZoom({
    size: fitTurned(canvas, turn, 20),
    pad: 20,
    twice: false,
    grab: (e) => {
      const from = zoom.inside(e)
      const s = { r: radius(), p: place(from) }
      setLive(s)
      return {
        move({ dx, dy }) {
          s.p = [...s.p, ...place({ x: from.x + dx / zoom.k, y: from.y + dy / zoom.k })]
          setLive({ ...s })
        },
        end(done) { setLive(null); if (done) onStroke(s) },
      }
    },
    onTap: (p) => onStroke({ r: radius(), p: place(p) }),
  })
  return (
    <PageCanvas canvas={canvas} turn={turn} zoom={zoom} aria-label="Page. Rub to erase, pinch to zoom.">
      {(w, h) => live && (
        <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 size-full">
          <polyline points={pairs(live.p, w, h)} fill="none" stroke="#2340E0" strokeOpacity=".32" strokeWidth={live.r * w * 2} strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={live.p.at(-2) * w} cy={live.p.at(-1) * h} r={live.r * w} fill="none" stroke="#2340E0" strokeWidth={2 / zoom.k} />
        </svg>
      )}
    </PageCanvas>
  )
}
// One point alone draws nothing, so it is written twice.
const pairs = (p, w, h) => (p.length === 2 ? [...p, ...p] : p).map((v, i) => (v * (i % 2 ? h : w)).toFixed(2)).join(' ')
