import { useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveFormat } from '../db'
import { describe, isPersonal, toFormat } from '../ai/formats'
import { remember } from '../bag'
import { Paper } from '../components/Paper'
import { Button, Field, Notice, TopBar } from '../components/ui'
import { waitingNote } from './Templates'
import { useFonts } from '../components/AiPage'

export default function CopyFormat() {
  const pageId = Number(useParams().pageId)
  const go = useNavigate()
  const data = useLiveQuery(async () => {
    const page = (await db.pages.get(pageId)) || null
    return { page, doc: page && (await db.docs.get(page.docId)), formats: await db.formats.toArray() }
  }, [pageId])
  const [name, setName] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [waiting] = useState(waitingNote)
  const ai = data?.page?.ai
  const fonts = useFonts(ai?.items) // texts are measured, so the fonts come first
  const format = useMemo(() => (ai && fonts ? toFormat(ai) : null), [ai, fonts > 0])
  if (!data) return null
  if (!data.page || !data.doc) return <Navigate to="/" replace />
  if (!ai) return <Navigate to={`/doc/${data.page.docId}`} replace />

  const back = () => go(`/doc/${data.page.docId}`)
  const hasText = !format || format.items.some((t) => t.type === 'text')
  const facts = format ? describe(format) : []
  const typed = name ?? (data.doc?.name && !/^Scan \w{3} \d/.test(data.doc.name) ? data.doc.name : '')
  const taken = data.formats.some((f) => f.name.toLowerCase() === typed.trim().toLowerCase())

  async function save() {
    setBusy(true)
    try {
      const id = await saveFormat({ ...format, name: typed.trim() })
      if (waiting) { remember('waiting-note', null); go(`${waiting}${waiting.includes('?') ? '&' : '?'}pick=${id}`, { replace: true }) } else go(`/write/${id}`, { replace: true })
    } catch { setError('The template could not be saved. This phone may be out of space.'); setBusy(false) }
  }

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar title={hasText ? 'Format found' : 'No format found'} onBack={back} />
      {format ? <Paper ai={format} marks={false} label="The format of this page. Pinch to zoom." /> : <div className="min-h-0 flex-1" />}
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-4.5">
        <div className="mx-auto flex max-w-xl flex-col gap-3.5">
          {hasText ? (
            <form className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); if (typed.trim() && format && !busy) save() }}>
              <div className="flex flex-col gap-1.5">
                <h2 className="text-xl font-extrabold tracking-tight">Save this format</h2>
                <p className="text-sm leading-normal text-muted">{facts.join(', ')}.{ai.items.some(isPersonal) && ' Signatures, stamps and handwriting are left out.'}</p>
              </div>
              <Field label="Name" value={typed} onChange={setName} placeholder="Office letter" />
              {taken && <p className="-mt-1.5 text-sm text-muted">You already have a template with this name. Both will be kept.</p>}
              <Button type="submit" busy={busy} disabled={!typed.trim() || !format}>Save to my templates</Button>
            </form>
          ) : (
            <>
              <p className="text-[15px] leading-normal text-muted">This page has no printed text to copy the look from. Try a typed or printed paper.</p>
              <Button onClick={back}>Go back</Button>
            </>
          )}
        </div>
      </div>
      <Notice onClose={() => setError('')}>{error}</Notice>
    </div>
  )
}
