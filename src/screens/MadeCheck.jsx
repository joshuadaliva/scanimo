import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, markChecked, pagesOf, saveAi } from '../db'
import { fillBlank } from '../ai/fill'
import { allText } from '../ai/layout'
import { Pager, Paper } from '../components/Paper'
import { Button, Field, IconButton, Notice, Sheet, TopBar } from '../components/ui'

// Check a page the app made: fill what is missing, look at unsure words, then done.
export default function MadeCheck() {
  const pageId = Number(useParams().pageId)
  const go = useNavigate()
  const data = useLiveQuery(async () => {
    const page = (await db.pages.get(pageId)) || null
    return { page, doc: page && (await db.docs.get(page.docId)), all: page ? (await pagesOf(page.docId)).filter((p) => p.made) : [] }
  }, [pageId])
  const [ask, setAsk] = useState(null) // the item that needs words
  const [error, setError] = useState('')
  if (!data) return null
  const { page, doc, all } = data
  if (!page || !doc) return <Navigate to="/" replace />
  if (!page.made) return <Navigate to={`/compare/${pageId}`} replace />
  if (page.id !== pageId) return null

  const { ai } = page
  const made = doc.made || {}
  const at = all.findIndex((p) => p.id === pageId)
  const blanks = ai.items.filter((t) => t.blank)
  const unsure = ai.checked ? [] : ai.items.flatMap((t) => (t.unsure || []).map((word) => ({ word, id: t.id })))
  const home = () => go(`/doc/${page.docId}`)
  const show = (i) => all[i] && go(`/made/${all[i].id}`, { replace: true })
  const save = async (items) => {
    setAsk(null)
    try { await saveAi(pageId, { ...ai, items }, allText(items)) } catch { setError('This could not be saved. This phone may be out of space.') }
  }
  async function good() {
    await markChecked(pageId, ai)
    const next = all.find((p) => p.id !== pageId && !p.ai.checked)
    if (next) go(`/made/${next.id}`, { replace: true })
    else go(`/doc/${page.docId}`, { replace: true, state: { export: true } })
  }
  const spots = blanks.length + unsure.length
  const title = blanks.length && unsure.length ? `${blanks.length} to fill, ${unsure.length} to check` : blanks.length ? `${blanks.length} ${blanks.length === 1 ? 'spot' : 'spots'} to fill`
    : unsure.length ? `${unsure.length} ${unsure.length === 1 ? 'spot' : 'spots'} to check`
      : ai.checked || made.kind === 'merge' ? `Page ${at + 1} of ${all.length}` : made.look ? 'Looks like your sample' : 'All filled in'
  const chip = 'h-11 max-w-60 shrink-0 truncate rounded-xl bg-marker px-3.5 text-[15px] font-bold text-[#12192b]'
  const left = !ai.checked && made.left?.length > 0

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar title={ai.checked ? doc.name : `Check page ${at + 1}`} onBack={home}>
        {made.kind === 'words' && <IconButton icon="tpl" label="Try another template" onClick={() => go(`/template/${doc.id}?into=${doc.id}`)} />}
      </TopBar>
      <Paper key={pageId} ai={ai} label={`Page ${at + 1}. Pinch to zoom.`} onSwipe={all.length > 1 ? (d) => show(at + d) : undefined}
        onTap={(p) => { const t = blanks.find((b) => p.x > b.x - 8 && p.x < b.x + b.w + 8 && p.y > b.base - b.size * 1.6 && p.y < b.base + b.size); if (t) setAsk(t) }} />
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-4.5">
        <div className="mx-auto flex max-w-xl flex-col gap-3.5">
          <Pager at={at} count={all.length} onGo={show}><h2 aria-live="polite" className="truncate text-xl font-extrabold tracking-tight">{title}</h2></Pager>
          {spots > 0 && (
            <div className="-mx-5 -mt-1 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
              {blanks.map((t) => <button key={t.id} type="button" className={chip} onClick={() => setAsk(t)}>{t.blank}</button>)}
              {unsure.map((u, i) => <button key={i} type="button" className={chip} onClick={() => go(`/edit/${pageId}?item=${u.id}`)}>{u.word}</button>)}
            </div>
          )}
          {!ai.checked && (left || blanks.length > 0 || made.kept?.length > 0 || !spots) && (
            <div className="flex max-h-24 flex-col gap-1 overflow-y-auto text-sm leading-normal text-muted">
              {left && <p className="font-semibold text-danger">Not placed: {made.left.map((w) => `“${w}”`).join(', ')}. Add it with Edit.</p>}
              {blanks.length > 0 && <p>{made.by === 'type' ? 'Not in your text.' : 'Not in your note.'} Tap to add it.</p>}
              {made.kept?.length > 0 && <p>Kept from your sample: {made.kept.join(', ')}</p>}
              {!spots && !left && !made.kept?.length && <p>AI can still make mistakes. Check names, dates and amounts.</p>}
            </div>
          )}
          <div className="flex gap-2.5">
            <Button look="plain" icon="pen" className="flex-1" onClick={() => go(`/edit/${pageId}${unsure[0] ? `?item=${unsure[0].id}` : ''}`)}>Edit</Button>
            {ai.checked ? <Button className="flex-1" onClick={home}>Done</Button> : <Button icon="check" className="flex-1" onClick={good}>Looks right</Button>}
          </div>
        </div>
      </div>
      {ask && <Ask item={ask} onClose={() => setAsk(null)} onSave={(value) => save(ai.items.map((t) => (t.id === ask.id ? fillBlank(t, value) : t)))} onSkip={() => save(ai.items.filter((t) => t.id !== ask.id))} />}
      <Notice onClose={() => setError('')}>{error}</Notice>
    </div>
  )
}

function Ask({ item, onSave, onSkip, onClose }) {
  const [value, setValue] = useState('')
  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  return (
    <Sheet title={item.blank} onClose={onClose}>
      <form className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSave(value) }}>
        <Field label="What goes here?" value={value} onChange={setValue} autoFocus maxLength={200} />
        {/date|petsa/i.test(item.blank) && !value && <Button look="plain" onClick={() => setValue(today)}>Use today, {today}</Button>}
        <div className="flex gap-2.5">
          <Button look="plain" className="flex-1" onClick={onSkip}>Leave it out</Button>
          <Button type="submit" className="flex-1" disabled={!value.trim()}>Add</Button>
        </div>
      </form>
    </Sheet>
  )
}
