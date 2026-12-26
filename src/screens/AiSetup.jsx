import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, pagesOf } from '../db'
import { addPages, useReading } from '../ai/job'
import { hasWords } from '../ai/builder'
import { PAPERS, getModel, getModels, getPaper, keyWorks, setModel } from '../prefs'
import { BlobImage, Button, Icon, KeyNotice, OFF, Select, PaperPicker, TopBar } from '../components/ui'

function Toggle({ title, text, on, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left">
      <span className="flex flex-1 flex-col gap-0.5"><strong className="text-[15px]">{title}</strong><span className="text-[13px] leading-snug text-muted">{text}</span></span>
      <span className={`flex h-8 w-13 shrink-0 rounded-full p-1 ${on ? 'justify-end bg-pen' : 'bg-edge'}`}><span className="size-6 rounded-full bg-white" /></span>
    </button>
  )
}

// A5 is only offered here when it is the size picked in Settings.
const { a5, ...USUAL } = PAPERS

// Looks for text on each page as soon as the screen opens, so there is nothing to wait for at the button.
const looked = new WeakMap() // picture -> is there text
const check = (p) => {
  if (p.textOk) return true // checked right after the photo
  if (p.check === 'text') return false
  if (!looked.has(p.result)) looked.set(p.result, hasWords(p.result))
  return looked.get(p.result)
}

export default function AiSetup() {
  const id = Number(useParams().id)
  const q = useSearchParams()[0]
  const from = useLocation().state?.from // the name of the screen before this one
  const only = (q.get('pages') || q.get('page') || '').split(',').map(Number).filter(Boolean) // chosen pages
  const go = useNavigate()
  const data = useLiveQuery(async () => ({ doc: await db.docs.get(id), pages: await pagesOf(id) }), [id])
  const [paper, setPaper] = useState(getPaper)
  const [model, pickModel] = useState(getModel)
  const [fonts, setFonts] = useState(true)
  const [images, setImages] = useState(true)
  const [busy, setBusy] = useState(false)
  const [blank, setBlank] = useState(null) // pages without text, to ask about
  const all = data?.pages || []
  const reading = useReading() // these are on their way already
  const free = all.filter((p) => !reading.has(p.id))
  const fresh = free.filter((p) => !p.ai)
  const chosen = only.length ? free.filter((p) => only.includes(p.id)) : fresh.length || free.length < all.length ? fresh : all
  useEffect(() => { chosen.forEach(check) }, [chosen.map((p) => p.id).join()])
  const here = useRef(false)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  if (!data) return null
  if (!data.doc || !all.length) return <Navigate to="/" replace />
  if (!chosen.length) return <Navigate to={`/ai/${id}/run`} replace />

  const redo = chosen.some((p) => p.ai)
  const n = chosen.length
  const what = only.length && n === 1 ? `page ${data.pages.indexOf(chosen[0]) + 1}` : `${n} ${n === 1 ? 'page' : 'pages'}`
  const ready = keyWorks()
  const send = (list) => {
    addPages(id, list.map((p) => ({ id: p.id, n: data.pages.indexOf(p) + 1 })), { paper, model, matchFonts: fonts, keepImages: images })
    go(`/ai/${id}/run`, { replace: true })
  }
  const start = async () => {
    setBusy(true)
    const words = await Promise.all(chosen.map(check))
    if (!here.current) return // went back meanwhile
    setBusy(false)
    const none = chosen.filter((p, i) => !words[i])
    if (none.length) setBlank(none)
    else send(chosen)
  }
  if (blank) {
    const rest = chosen.filter((p) => !blank.includes(p))
    return <NoText pages={blank} names={blank.map((p) => all.indexOf(p) + 1)} onBack={() => setBlank(null)} onAll={() => send(chosen)}
      onSkip={rest.length ? () => send(rest) : null} onRetake={() => go(`/camera?doc=${id}&page=${blank[0].id}`)} onCancel={() => go(`/doc/${id}`, { replace: true })} />
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar to={from} title="Scan with AI" onBack={() => go(-1)} />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pt-3 pb-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-[26px] leading-tight font-extrabold tracking-tight">Pick your <span className="bg-marker px-1 text-[#12192b]">paper size</span></h2>
          <p className="text-[15px] leading-normal text-muted">AI rebuilds the page as real text, laid out like the original paper.</p>
        </div>
        <PaperPicker papers={getPaper() === 'a5' ? { a5, ...USUAL } : USUAL} value={paper} onChange={setPaper} />
        <div className="divide-y divide-line rounded-2xl border border-line bg-surface">
          <Toggle title="Match fonts" text="Uses the closest font. Off: Arial style for everything" on={fonts} onChange={setFonts} />
          <Toggle title="Keep logos and signatures" text="Copied from your scan, never redrawn" on={images} onChange={setImages} />
        </div>
        <Select label="Model" value={model} onChange={(v) => { pickModel(v); setModel(v) }}>
          {getModels().map((m) => <option key={m}>{m}</option>)}
        </Select>
        <div className="flex items-start gap-3 text-muted">
          <Icon name="lock" />
          <p className="text-sm leading-normal">{n === 1 ? 'This page is' : 'These pages are'} sent to Google Gemini. Use a normal scan for IDs and private papers.</p>
        </div>
        {redo && <p className="text-sm leading-normal font-semibold">This replaces the current AI {n === 1 ? 'page' : 'pages'}, including your edits.</p>}
      </main>
      <div className="safe-bottom sticky bottom-0 bg-ground px-5 pt-3">
        <div className="mx-auto flex max-w-xl flex-col gap-3">
          {!ready && <KeyNotice from={`/ai/${id}${only.length ? `?pages=${only.join()}` : ''}`} />}
          <Button look="marker" icon="marker" className={ready ? '' : OFF} busy={busy} disabled={!ready || busy} onClick={start}>{`${redo ? 'Redo' : 'Scan'} ${what} with AI`}</Button>
        </div>
      </div>
    </div>
  )
}

// Asks before a page without text uses up a Gemini scan.
function NoText({ pages, names, onBack, onAll, onSkip, onRetake, onCancel }) {
  const one = pages.length === 1
  return (
    <div className="flex h-dvh flex-col">
      <TopBar title="Scan with AI" onBack={onBack} />
      {one ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-5"><BlobImage blob={pages[0].result} alt="" className="max-h-full max-w-full shadow-[0_8px_28px_rgba(18,25,43,0.14)]" /></div>
      ) : (
        <ul className="mx-auto grid min-h-0 w-full max-w-xl flex-1 auto-rows-min grid-cols-3 gap-3 overflow-y-auto p-5">
          {pages.map((p, i) => <li key={p.id} className="flex flex-col gap-1 text-sm font-bold"><span className="flex aspect-[1/1.414] items-center justify-center overflow-hidden bg-mat"><BlobImage blob={p.thumb} alt="" className="size-full object-contain" /></span>Page {names[i]}</li>)}
        </ul>
      )}
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-5">
        <div className="mx-auto flex max-w-xl flex-col gap-3">
          <h2 className="text-[22px] font-extrabold tracking-tight">No text found on {one ? 'page' : 'pages'} {names.join(', ')}</h2>
          <p className="text-[15px] leading-normal text-muted">{one ? 'This does not look like a page with words. Scanning it with AI would use one of your Gemini scans.' : `These do not look like pages with words. Scanning them with AI would use ${pages.length} of your Gemini scans.`}</p>
          {onSkip ? <Button onClick={onSkip}>{one ? 'Skip this page' : 'Skip these pages'}</Button> : one && <Button onClick={onRetake}>Retake photo</Button>}
          <Button look="plain" onClick={onAll}>{one ? 'Scan it anyway' : 'Scan them anyway'}</Button>
          <button type="button" onClick={onCancel} className="h-11 font-bold text-muted">Cancel</button>
        </div>
      </div>
    </div>
  )
}
