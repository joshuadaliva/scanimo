import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { clearDraft, getDraft, saveDraft, shapeChanged } from '../draft'
import { FILTERS, useErased, useLook } from '../look'
import { useZoom } from '../zoom'
import PageCanvas, { fitTurned, useDraw } from '../components/PageCanvas'
import { Button, ConfirmSheet, IconButton, Notice, Spinner, TopBar } from '../components/ui'

export const saveError = (e) => (e.name === 'QuotaExceededError' ? 'This phone is out of space. Delete some files and try again.' : e.message)

export default function Filters() {
  const [draft] = useState(getDraft)
  return draft ? <Editor draft={draft} /> : <Navigate to="/" replace />
}

function Editor({ draft }) {
  const go = useNavigate()
  const [filter, setFilter] = useState(draft.filter)
  const [turn, setTurn] = useState(draft.rotation)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ask, setAsk] = useState(false)
  const look = useLook(draft, filter)
  const canvas = useErased(look.canvas, draft.erase)

  async function save(sure) {
    keep()
    if (draft.hasAi && sure !== true && shapeChanged(draft)) return setAsk(true)
    setAsk(false)
    setBusy(true)
    try {
      const id = await saveDraft(draft)
      clearDraft()
      go(draft.back || `/doc/${id}`, { replace: true })
    } catch (e) {
      setBusy(false)
      setError(saveError(e))
    }
  }
  const keep = () => { draft.filter = filter; draft.rotation = turn }

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar title={draft.number ? `Page ${draft.number}` : 'Choose a look'} onBack={() => { keep(); draft.editing ? go(draft.back) : go(-1) }} />
      {canvas ? <Preview canvas={canvas} turn={turn} />
        : <div className="flex min-h-0 flex-1 items-center justify-center">{!look.error && <Spinner />}</div>}
      <div className="safe-bottom shrink-0 border-t border-line bg-surface px-5 pt-4">
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          <div role="group" aria-label="Filters" className="flex justify-between gap-2.5">
            {FILTERS.map(([id, name]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
                className={`flex min-w-0 flex-1 flex-col items-center gap-2 text-[13px] ${filter === id ? 'font-bold text-accent' : 'font-semibold'}`}>
                <span className={`block h-22 w-full max-w-19 overflow-hidden rounded-xl bg-mat ${filter === id ? 'ring-3 ring-accent' : 'ring-1 ring-line'}`}>
                  {look.tiny[id] && <Thumb canvas={look.tiny[id]} strokes={draft.erase} />}
                </span>
                <span className="whitespace-nowrap">{name}</span>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <IconButton icon="crop" label="Adjust corners" className="h-14 w-12.5 bg-ground" onClick={() => { keep(); draft.editing ? go('/crop') : go(-1) }} />
            <IconButton icon="left" label="Rotate left" className="h-14 w-12.5 bg-ground" onClick={() => setTurn(turn - 90)} />
            <IconButton icon="right" label="Rotate right" className="h-14 w-12.5 bg-ground" onClick={() => setTurn(turn + 90)} />
            <IconButton icon="eraser" label="Erase marks" className="h-14 w-12.5 bg-ground" disabled={!canvas} onClick={() => { keep(); go('/erase') }} />
            <Button className="min-w-0 flex-1" busy={busy} disabled={!canvas || !!look.error} onClick={() => save()}>Save</Button>
          </div>
        </div>
      </div>
      {ask && (
        <ConfirmSheet title="Remove the AI page?" action="Save and remove" onClose={() => setAsk(false)} onYes={() => save(true)}
          text="The corners or rotation changed, so the AI page no longer matches. You can scan it with AI again." />
      )}
      <Notice onClose={() => setError('')}>{error || look.error}</Notice>
    </div>
  )
}

function Thumb({ canvas, strokes }) {
  return <canvas ref={useDraw(useErased(canvas, strokes), 260)} aria-hidden="true" className="block size-full object-cover object-top" />
}

function Preview({ canvas, turn }) {
  const zoom = useZoom({ size: fitTurned(canvas, turn, 20), pad: 20 })
  useEffect(() => zoom.reset(), [turn])
  return <PageCanvas canvas={canvas} turn={turn} zoom={zoom} aria-label="Page preview. Pinch to zoom." />
}
