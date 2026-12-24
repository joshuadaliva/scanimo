import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { db, saveAi } from '../db'
import { PAPERS, getModel, getModels, setModel } from '../prefs'
import { readPage } from '../ai/gemini'
import { buildPage } from '../ai/build'
import { allText } from '../ai/layout'
import { readPhoto, toBlob } from '../cv'
import { BlobImage, Button, Icon, Select, Spinner, TopBar } from '../components/ui'

export default function AiRun() {
  const id = Number(useParams().id)
  const [q] = useSearchParams()
  const go = useNavigate()
  const ids = (q.get('pages') || '').split(',').map(Number).filter(Boolean)
  const paper = PAPERS[q.get('paper')] ? q.get('paper') : 'a4'
  const [at, setAt] = useState(0)
  const [step, setStep] = useState(0)
  const [page, setPage] = useState(null)
  const [error, setError] = useState(null)
  const [model, pickModel] = useState(getModel)
  const [round, setRound] = useState(0) // goes up on "Try again"
  const done = useRef([])
  const steps = ['Getting the page ready', 'Gemini is reading it', `Building the ${PAPERS[paper].name} page`]

  useEffect(() => {
    const stop = new AbortController()
    ;(async () => {
      try {
        for (let i = 0; i < ids.length; i++) {
          if (done.current.includes(ids[i])) continue
          const p = await db.pages.get(ids[i])
          if (stop.signal.aborted) return
          if (!p) continue
          setAt(i)
          setPage(p)
          setStep(0)
          const jpg = await toBlob(await readPhoto(p.result, 2200), 0.88)
          if (stop.signal.aborted) return
          setStep(1)
          const reply = await readPage(jpg, model, stop.signal)
          if (stop.signal.aborted) return
          setStep(2)
          const ai = await buildPage(reply, p, { paper, model, matchFonts: q.get('fonts') !== '0', keepImages: q.get('images') !== '0' })
          if (stop.signal.aborted) return
          await saveAi(p.id, ai, allText(ai.items))
          done.current.push(p.id)
        }
        go(done.current.length ? `/compare/${done.current[0]}` : `/doc/${id}`, { replace: true })
      } catch (e) {
        if (stop.signal.aborted) return
        setError(e)
      }
    })()
    return () => stop.abort(new DOMException('Stopped', 'AbortError'))
  }, [round])

  const leave = () => go(`/doc/${id}`, { replace: true })
  const again = () => { setModel(model); setError(null); setRound(round + 1) }

  return (
    <div className="flex h-dvh flex-col">
      <TopBar title="Scan with AI" onBack={leave} />
      <div className="flex min-h-0 flex-1 items-center justify-center p-5">
        {page && (
          <div className="relative h-full max-w-full shadow-[0_8px_28px_rgba(18,25,43,0.14)]" style={{ aspectRatio: `${page.w} / ${page.h}` }}>
            <BlobImage blob={page.result} alt="" className="size-full object-contain" />
            {!error && step === 1 && <span aria-hidden="true" className="beam absolute -inset-x-3 top-0 h-1 rounded-full bg-pen" />}
          </div>
        )}
      </div>
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-6">
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          {error ? (
            <>
              <div className="flex flex-col gap-1" role="alert">
                <h2 className="text-[22px] font-extrabold tracking-tight">Page {at + 1} was not finished</h2>
                <p className="text-[15px] leading-normal text-muted">{error.message}</p>
              </div>
              {error.kind === 'key' && !/not allowed/.test(error.message)
                ? <Button onClick={() => go(`/settings?from=${encodeURIComponent(`/ai/${id}`)}`)}>Open Settings</Button>
                : (
                  <>
                    <Select label="Model" value={model} onChange={pickModel}>{getModels().map((m) => <option key={m}>{m}</option>)}</Select>
                    <Button look="marker" icon="marker" onClick={again}>Try again</Button>
                  </>
                )}
              <Button look="plain" onClick={leave}>{done.current.length ? 'Stop here and keep finished pages' : 'Go back'}</Button>
            </>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[22px] font-extrabold tracking-tight">Reading page {at + 1}</h2>
                {ids.length > 1 && <span className="text-sm text-muted">{at + 1} of {ids.length}</span>}
              </div>
              <ol aria-live="polite" className="flex flex-col gap-3">
                {steps.map((s, i) => (
                  <li key={s} className={`flex items-center gap-3 text-[15px] ${i === step ? 'font-bold' : i > step ? 'text-muted' : ''}`}>
                    {i < step ? <span className="flex size-6.5 items-center justify-center rounded-full bg-pen text-white"><Icon name="check" size={16} width={3} /></span>
                      : i === step ? <Spinner size={26} /> : <span className="size-6.5 rounded-full border-2 border-edge" />}
                    {s}
                  </li>
                ))}
              </ol>
              <p className="text-sm text-muted">Full pages can take a minute. Keep the app open.</p>
              <Button look="plain" onClick={leave}>Cancel</Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
