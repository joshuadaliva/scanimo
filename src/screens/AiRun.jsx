import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { cancel, retry, skipFailed, stopResting, summary, useJob } from '../ai/job'
import { skipNote } from '../ai/skipped'
import { db } from '../db'
import { PAPERS, getModel, getModels, setModel } from '../prefs'
import { play as sound, setSound, soundOn, wake } from '../sound'
import PaperStack from '../components/PaperStack'
import { BlobImage, Button, Icon, IconButton, OFF, Select, Spinner, TopBar } from '../components/ui'

const STEPS = ['prep', 'read', 'build']
const SAY = { wait: 'Waiting', prep: 'Getting the page ready', read: 'Gemini is reading it', build: 'Building the page', rest: 'Waiting for Gemini', done: 'Ready to check', empty: 'No text on this page', skipped: 'Skipped', failed: 'Not finished' }
const Tick = () => <span className="flex size-6.5 shrink-0 items-center justify-center rounded-full bg-pen text-white"><Icon name="check" size={16} width={3} /></span>
const Ring = () => <span className="size-6.5 shrink-0 rounded-full border-2 border-edge" />

const at = (status) => STEPS.indexOf(status === 'rest' ? 'read' : status) // a rest does not undo the steps before it
// The time until a moment, like 0:24. Nothing when it is over.
function useLeft(until) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!until) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [until])
  const s = Math.ceil((until - now) / 1000)
  return s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''
}

export default function AiRun() {
  const id = Number(useParams().id)
  const go = useNavigate()
  const job = useJob()
  const [model, pickModel] = useState(getModel)
  const [play, setPlay] = useState(false)
  const leaving = useRef(false) // already on the way to another screen
  const { items } = job
  const s = summary(job)
  const key = items.map((i) => i.id).join()
  const pages = useLiveQuery(async () => new Map((await db.pages.bulkGet(items.map((i) => i.id))).filter(Boolean).map((p) => [p.id, p])), [key])

  const resting = items.some((i) => i.status === 'rest')
  const left = useLeft(resting ? job.rest : 0)
  const end = () => { leaving.current = true; cancel() }
  useEffect(() => {
    if (!s.finished || play) return // a game is not interrupted
    const first = s.done[0]
    const note = skipNote(items)
    end()
    go(first ? `/compare/${first.id}` : `/doc/${id}`, { replace: true, state: { note } })
  }, [s.finished, play])

  if (!items.length) return leaving.current ? null : <Navigate to={`/doc/${id}`} replace />

  const leave = () => go(`/doc/${id}`, { replace: true })
  const stop = () => { end(); leave() }
  const one = items.length === 1 && items[0]
  const page = one && pages?.get(one.id)
  const stuck = s.failed.length > 0 && !s.active
  const error = s.failed[0]?.error
  const undone = [...s.failed, ...s.open].map((i) => i.id)
  const ready = s.total - s.open.length - s.failed.length
  const playButton = !stuck && !s.finished && (
    <button type="button" onClick={() => { wake(); setPlay(true) }} className="flex h-12 shrink-0 items-center gap-2.5 self-center rounded-2xl bg-tint px-5.5 text-[15px] font-bold text-accent"><Icon name="play" size={18} />Play while you wait</button>
  )
  if (play) return <Game s={s} one={one} stuck={stuck} rest={resting ? left || 'soon' : ''} onBack={() => setPlay(false)} />

  return (
    <div className="flex h-dvh flex-col">
      <TopBar title="Scan with AI" onBack={leave} />
      {one ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-5">
          {page && (
            <div className="relative min-h-0 max-w-full flex-1 shadow-[0_8px_28px_rgba(18,25,43,0.14)]" style={{ aspectRatio: `${page.w} / ${page.h}` }}>
              <BlobImage blob={page.result} alt="" className="size-full object-contain" />
              {one.status === 'read' && <span aria-hidden="true" className="beam absolute -inset-x-3 top-0 h-1 rounded-full bg-pen" />}
            </div>
          )}
          {playButton}
        </div>
      ) : (
        <main className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col gap-3.5 px-5 pt-3">
          <h2 aria-live="polite" className="text-[22px] font-extrabold tracking-tight">{ready} of {s.total} pages ready</h2>
          <div role="progressbar" aria-label="Pages ready" aria-valuemin={0} aria-valuemax={s.total} aria-valuenow={ready} className="h-2 shrink-0 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-pen transition-[width] duration-300" style={{ width: `${(ready / s.total) * 100}%` }} />
          </div>
          <ul className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pb-4">
            {items.map((i) => (
              <li key={i.key} className="flex shrink-0 items-center gap-3.5 rounded-2xl border border-line bg-surface px-3.5 py-2.5">
                <span className="h-13 w-10 shrink-0 overflow-hidden rounded bg-mat ring-1 ring-line"><BlobImage blob={pages?.get(i.id)?.thumb} alt="" className="size-full object-contain" /></span>
                <span className="flex min-w-0 flex-1 flex-col"><strong className="text-[15px]">Page {i.n}</strong><span className={`text-sm ${i.status === 'failed' ? 'font-semibold text-danger' : 'text-muted'}`}>{SAY[i.status]}</span></span>
                {i.status === 'done' ? <Tick /> : at(i.status) >= 0 ? <Spinner size={26} /> : i.status === 'wait' ? <Ring /> : <Icon name="alert" size={26} className={i.status === 'failed' ? 'text-danger' : 'text-muted'} />}
              </li>
            ))}
          </ul>
          {playButton && <div className="flex shrink-0 justify-center pb-4">{playButton}</div>}
        </main>
      )}
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-5">
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          {stuck ? (
            <>
              <div className="flex flex-col gap-1" role="alert">
                <h2 className="text-[22px] font-extrabold tracking-tight">{s.failed.length > 1 ? 'Pages' : 'Page'} {s.failed.map((i) => i.n).join(', ')} {s.failed.length > 1 ? 'were' : 'was'} not finished</h2>
                <p className="text-[15px] leading-normal text-muted">{error.message}</p>
              </div>
              {error.kind === 'key' && !/not allowed/.test(error.message)
                ? <Button onClick={() => { end(); go(`/settings?from=${encodeURIComponent(`/ai/${id}?pages=${undone.join()}`)}`) }}>Open Settings</Button>
                : (
                  <>
                    <Select label="Model" value={model} onChange={pickModel}>{getModels().map((m) => <option key={m}>{m}</option>)}</Select>
                    <Button look="marker" icon="marker" onClick={() => { setModel(model); retry(model) }}>Try again</Button>
                    {!one && <Button look="plain" onClick={skipFailed}>{s.failed.length > 1 ? 'Skip these pages' : 'Skip this page'}</Button>}
                  </>
                )}
              <Button look="plain" onClick={stop}>{s.done.length ? 'Stop here and keep finished pages' : 'Go back'}</Button>
            </>
          ) : (
            <>
              {one && (
                <>
                  <h2 className="text-[22px] font-extrabold tracking-tight">Reading page {one.n}</h2>
                  <ol aria-live="polite" className="flex flex-col gap-3">
                    {['Getting the page ready', 'Gemini is reading it', `Building the ${PAPERS[one.opts.paper].name} page`].map((text, i) => {
                      const step = at(one.status)
                      return <li key={text} className={`flex items-center gap-3 text-[15px] ${i === step ? 'font-bold' : i > step ? 'text-muted' : ''}`}>{i < step ? <Tick /> : i === step ? <Spinner size={26} /> : <Ring />}{text}</li>
                    })}
                  </ol>
                </>
              )}
              {resting
                ? <p role="timer" className="rounded-[14px] bg-[#fff6cc] px-3.5 py-3 text-[15px] leading-snug font-semibold text-[#12192b]">Gemini needs a short break. <span className="block">{left ? `Trying again in ${left}` : 'Trying again soon'}</span></p>
                : <p className="text-sm text-muted">You can use other screens while this runs. Closing the app stops it.</p>}
              <div className="flex gap-2.5">
                {resting && getModels().length > 1
                  ? <Button look="plain" className="flex-1 px-2 text-[15px]" onClick={stopResting}>Use another model</Button>
                  : <Button look="plain" className="flex-1" onClick={stop}>Cancel</Button>}
                <Button className={resting ? 'flex-1 px-2 text-[15px]' : 'flex-1'} onClick={leave}>Keep using app</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// The game, with the progress of the scan below it. When the pages are ready, the user decides when to go on.
function Game({ s, one, stuck, rest, onBack }) {
  const done = s.finished || stuck
  const [loud, setLoud] = useState(soundOn)
  const [armed, setArmed] = useState(false) // a tap that was meant for the game must not press the new button
  useEffect(() => {
    if (!done) return setArmed(false)
    const t = setTimeout(() => setArmed(true), 300)
    return () => clearTimeout(t)
  }, [done])
  useEffect(() => { if (s.finished && s.done.length) sound('ready') }, [s.finished])
  const turn = () => { setSound(!loud); setLoud(!loud); wake(); if (!loud) sound('drop') }
  const n = one ? one.n : 0
  const count = s.done.length
  const text = stuck ? (s.failed.length === 1 ? `Page ${s.failed[0].n} was not finished` : `${s.failed.length} pages were not finished`)
    : s.finished ? (!count ? 'No text was found' : count === 1 ? `Page ${s.done[0].n} is ready` : `${count} pages are ready`)
      : rest ? `Gemini needs a short break${rest === 'soon' ? '' : `, ${rest}`}`
        : !one ? `${s.total - s.open.length - s.failed.length} of ${s.total} pages ready` : { wait: `Page ${n} is waiting`, prep: `Getting page ${n} ready`, read: `Gemini is reading page ${n}`, build: `Building page ${n}` }[one.status]
  return (
    <div className="flex h-dvh flex-col">
      <TopBar title="Paper Stack" onBack={onBack}><IconButton icon={loud ? 'sound' : 'mute'} label="Sound" aria-pressed={loud} onClick={turn} className={loud ? 'bg-tint text-accent' : 'text-muted'} /></TopBar>
      <PaperStack />
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-5">
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          <p role="status" className="flex items-center gap-3 text-[15px] font-bold">{stuck || (s.finished && !count) ? <Icon name="alert" size={26} className="text-danger" /> : done ? <Tick /> : <Spinner size={26} />}{text}</p>
          {/* Always there, so nothing on the screen moves when the page is ready */}
          <Button disabled={!armed} className={armed ? '' : `${OFF} opacity-100!`} onClick={onBack}>{stuck ? 'See why' : s.finished && !count ? 'Go back' : (s.finished ? count : s.total) === 1 ? 'Check page' : 'Check pages'}</Button>
        </div>
      </div>
    </div>
  )
}
