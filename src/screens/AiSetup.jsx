import { useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, pagesOf } from '../db'
import { PAPERS, getModel, getModels, getPaper, keyWorks, setModel } from '../prefs'
import { Button, Icon, KeyNotice, OFF, Select, PaperPicker, TopBar } from '../components/ui'

function Toggle({ title, text, on, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left">
      <span className="flex flex-1 flex-col gap-0.5"><strong className="text-[15px]">{title}</strong><span className="text-[13px] leading-snug text-muted">{text}</span></span>
      <span className={`flex h-8 w-13 shrink-0 rounded-full p-1 ${on ? 'justify-end bg-pen' : 'bg-edge'}`}><span className="size-6 rounded-full bg-white" /></span>
    </button>
  )
}

// AI reads the page first, then the person goes on with one of these.
const NEXT = {
  format: 'AI reads the page once to learn its look. Then you add your own text.',
  merge: 'AI reads the page once. Then you tap the words that change in each copy.',
}

export default function AiSetup() {
  const id = Number(useParams().id)
  const q = useSearchParams()[0]
  const only = (q.get('pages') || q.get('page') || '').split(',').map(Number).filter(Boolean) // chosen pages
  const go = useNavigate()
  const data = useLiveQuery(async () => ({ doc: await db.docs.get(id), pages: await pagesOf(id) }), [id])
  const [paper, setPaper] = useState(getPaper)
  const [model, pickModel] = useState(getModel)
  const [fonts, setFonts] = useState(true)
  const [images, setImages] = useState(true)
  if (!data) return null
  if (!data.doc || !data.pages.length) return <Navigate to="/" replace />

  const fresh = data.pages.filter((p) => !p.ai)
  const chosen = only.length ? data.pages.filter((p) => only.includes(p.id)) : fresh.length ? fresh : data.pages
  const redo = chosen.some((p) => p.ai)
  const n = chosen.length
  const what = only.length && n === 1 ? `page ${data.pages.indexOf(chosen[0]) + 1}` : `${n} ${n === 1 ? 'page' : 'pages'}`
  const ready = keyWorks()
  const next = NEXT[q.get('next')] ? q.get('next') : ''
  const start = () => {
    const q = new URLSearchParams({ paper, fonts: fonts ? 1 : 0, images: images ? 1 : 0, pages: chosen.map((p) => p.id).join(), ...(next && { next }) })
    go(`/ai/${id}/run?${q}`, { replace: true })
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar title="Scan with AI" onBack={() => go(-1)} />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pt-3 pb-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-[26px] leading-tight font-extrabold tracking-tight">Pick your <span className="bg-marker px-1 text-[#12192b]">paper size</span></h2>
          <p className="text-[15px] leading-normal text-muted">{NEXT[next] || 'AI rebuilds the page as real text, laid out like the original paper.'}</p>
        </div>
        <PaperPicker papers={PAPERS} value={paper} onChange={setPaper} />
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
          {!ready && <KeyNotice from={`/ai/${id}${only.length ? `?pages=${only.join()}${next && `&next=${next}`}` : ''}`} />}
          <Button look="marker" icon="marker" className={ready ? '' : OFF} disabled={!ready} onClick={start}>{`${redo ? 'Redo' : 'Scan'} ${what} with AI`}</Button>
        </div>
      </div>
    </div>
  )
}
