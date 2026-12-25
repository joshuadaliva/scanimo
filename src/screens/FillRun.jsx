import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { db, saveMade } from '../db'
import { PAPERS, getModel, getModels, setModel } from '../prefs'
import { AiError, placeWords } from '../ai/gemini'
import { buildFilled, outline } from '../ai/fill'
import { STARTERS, starter } from '../ai/formats'
import { loadFonts } from '../ai/layout'
import { aiJpg } from '../ai/files'
import { drawPage } from '../ai/made'
import { readPhoto, toBlob } from '../cv'
import { bag } from '../bag'
import { Button, Icon, Select, Spinner, TopBar } from '../components/ui'

const STEPS = ['Getting your words ready', 'Placing your words', 'Making the page']

// Sends the words and the list of places to the AI, then builds the pages here.
export default function FillRun() {
  const [q] = useSearchParams()
  const go = useNavigate()
  const typed = useLocation().state?.text || ''
  const [step, setStep] = useState(0)
  const [error, setError] = useState(null)
  const [model, pickModel] = useState(getModel)
  const [round, setRound] = useState(0)
  const [lost, setLost] = useState(false) // nothing to work with, such as photos after a refresh
  const formatId = q.get('format') || ''
  const into = Number(q.get('into')) || 0
  const docId = Number(q.get('doc')) || 0
  const pageIds = (q.get('pages') || '').split(',').map(Number).filter(Boolean)

  useEffect(() => {
    const stop = new AbortController()
    const off = () => stop.signal.aborted
    ;(async () => {
      try {
        setStep(0)
        const format = STARTERS[formatId] ? starter(formatId, PAPERS[q.get('paper')] ? q.get('paper') : 'a4') : await db.formats.get(Number(formatId))
        const before = into ? await db.docs.get(into) : null
        const text = typed || before?.made?.note || ''
        let photos = []
        if (!text) {
          if (q.get('by') === 'photo') photos = bag.photos
          else for (const p of await db.pages.bulkGet(pageIds)) if (p) photos.push(p.made ? await aiJpg(p.ai) : await toBlob(await readPhoto(p.result, 2200), 0.88))
        }
        if (off()) return
        if (!format || (!text && !photos.length)) return setLost(true)
        await loadFonts(format.items)
        if (off()) return
        setStep(1)
        const reply = await placeWords({ photos, text, blocks: outline(format), model, signal: stop.signal })
        if (off()) return
        setStep(2)
        const made = buildFilled(reply, format, text, typed ? [] : before?.made?.unsure)
        if (!made) throw new AiError(text ? 'Gemini could not place this text. Try again, or try another model.' : 'No words were found in the photo. Take it again, closer and with more light.', text ? 'busy' : 'empty')
        const pages = []
        for (const ai of made.pages) { const page = { ...ai, model }; pages.push({ ai: page, ...(await drawPage(page)) }) }
        const home = docId ? await db.docs.get(docId) : null
        if (off()) return
        const saved = await saveMade({
          docId: into, name: format.name, folderId: home?.folderId, pages,
          made: { kind: 'words', by: typed ? 'type' : before?.made?.by || (q.get('by') === 'photo' ? 'photo' : 'pages'), look: format.starter ? '' : format.name, note: made.note, unsure: made.unsure, left: made.left, kept: made.kept },
        })
        bag.photos = []
        go(`/made/${saved.ids[0]}`, { replace: true })
      } catch (e) {
        if (!off()) setError(e.name === 'QuotaExceededError' ? new AiError('This phone is out of space, so the page could not be saved.') : e)
      }
    })()
    return () => stop.abort(new DOMException('Stopped', 'AbortError'))
  }, [round])

  if (lost) return <Navigate to={Number(formatId) && !pageIds.length ? `/write/${formatId}` : docId ? `/doc/${docId}` : '/'} replace />
  const leave = () => go(-1)
  const again = () => { setModel(model); setError(null); setRound(round + 1) }
  return (
    <div className="flex h-dvh flex-col">
      <TopBar title="Scan with AI" onBack={leave} />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-end gap-4 px-5 pb-0 sm:justify-center">
        {error ? (
          <>
            <div className="flex flex-col gap-1" role="alert">
              <h2 className="text-[22px] font-extrabold tracking-tight">Your page was not finished</h2>
              <p className="text-[15px] leading-normal text-muted">{error.message}</p>
            </div>
            {error.kind === 'key' && !/not allowed/.test(error.message)
              ? <Button onClick={() => go('/settings')}>Open Settings</Button>
              : (
                <>
                  <Select label="Model" value={model} onChange={pickModel}>{getModels().map((m) => <option key={m}>{m}</option>)}</Select>
                  <Button look="marker" icon="marker" onClick={again}>Try again</Button>
                </>
              )}
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <h2 className="text-[26px] leading-tight font-extrabold tracking-tight">Placing your words</h2>
              <p className="text-[15px] leading-normal text-muted">Nothing is added to what you wrote.</p>
            </div>
            <ol aria-live="polite" className="flex flex-col gap-3">
              {STEPS.map((s, i) => (
                <li key={s} className={`flex items-center gap-3 text-[15px] ${i === step ? 'font-bold' : i > step ? 'text-muted' : ''}`}>
                  {i < step ? <span className="flex size-6.5 items-center justify-center rounded-full bg-pen text-white"><Icon name="check" size={16} width={3} /></span>
                    : i === step ? <Spinner size={26} /> : <span className="size-6.5 rounded-full border-2 border-edge" />}
                  {s}
                </li>
              ))}
            </ol>
          </>
        )}
        <div className="safe-bottom flex flex-col"><Button look="plain" onClick={leave}>{error ? 'Go back' : 'Cancel'}</Button></div>
      </main>
    </div>
  )
}
