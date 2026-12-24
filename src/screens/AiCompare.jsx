import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, pagesOf } from '../db'
import { PAPERS } from '../prefs'
import AiPage, { useFonts } from '../components/AiPage'
import { Button, IconButton, Spinner, TopBar, useBlobUrl } from '../components/ui'

export default function AiCompare() {
  const pageId = Number(useParams().pageId)
  const go = useNavigate()
  const data = useLiveQuery(async () => {
    const page = await db.pages.get(pageId)
    return { page, all: page ? await pagesOf(page.docId) : [] }
  }, [pageId])
  const page = data?.page?.id === pageId ? data.page : null
  const ready = useFonts(page?.ai?.items)
  const scan = useBlobUrl(page?.result)
  const [split, setSplit] = useState(50)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const space = useRef()
  const paper = useRef()
  const ai = page?.ai

  useEffect(() => {
    if (!ai) return
    const fit = () => {
      if (!space.current) return
      const r = space.current.getBoundingClientRect()
      const k = Math.min(r.width / ai.W, r.height / ai.H)
      setSize({ w: ai.W * k, h: ai.H * k })
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(space.current)
    return () => o.disconnect()
  }, [ai?.W, ai?.H])

  if (!data) return null
  if (data.page?.id === pageId && !ai) return <Navigate to={`/doc/${data.page.docId}`} replace />
  if (!page) return data.page ? null : <Navigate to="/" replace />

  const unsure = ai.checked ? [] : ai.items.flatMap((t) => (t.unsure || []).map((word) => ({ word, id: t.id })))
  const n = data.all.findIndex((p) => p.id === pageId) + 1
  const next = data.all.find((p) => p.id !== pageId && p.ai && !p.ai.checked)
  const slide = (e) => {
    if (e.type === 'pointermove' && !e.buttons) return
    const r = paper.current.getBoundingClientRect()
    setSplit(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
  }
  async function good() {
    await db.pages.update(pageId, { ai: { ...ai, checked: true, items: ai.items.map((t) => (t.unsure ? { ...t, unsure: [] } : t)) } })
    if (next) { setSplit(50); go(`/compare/${next.id}`, { replace: true }) } else go(`/doc/${page.docId}`)
  }

  return (
    <div className="flex h-dvh flex-col">
      <TopBar title={ai.checked ? `Page ${n}` : `Check page ${n}`} onBack={() => go(`/doc/${page.docId}`)}>
        <IconButton icon="right" label="Redo with AI" onClick={() => go(`/ai/${page.docId}?page=${pageId}`)} />
      </TopBar>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 px-5 pt-1 pb-5">
        <div className="mx-auto flex justify-between text-sm font-bold" style={{ width: size.w || '100%' }}>
          <span className="text-muted">Your scan</span><span>AI page, {PAPERS[ai.paper].name}</span>
        </div>
        <div ref={space} className="flex min-h-0 flex-1 justify-center">
          {!ready ? <span className="self-center"><Spinner /></span> : (
            <div ref={paper} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); slide(e) }} onPointerMove={slide}
              className="relative cursor-ew-resize touch-none shadow-[0_8px_28px_rgba(18,25,43,0.14)] select-none" style={{ width: size.w, height: size.h }}>
              <AiPage ai={ai} role="img" aria-label="AI page" />
              <svg aria-hidden="true" viewBox={`0 0 ${ai.W} ${ai.H}`} className="absolute inset-0 size-full bg-white" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
                {scan && <image href={scan} x={ai.map.x} y={ai.map.y} width={ai.map.w} height={ai.map.h} preserveAspectRatio="none" />}
              </svg>
              <span aria-hidden="true" className="absolute inset-y-0 -ml-0.5 w-1 bg-pen" style={{ left: `${split}%` }} />
              <button type="button" role="slider" aria-label="Compare scan and AI page" aria-valuenow={Math.round(split)} aria-valuemin={0} aria-valuemax={100}
                onKeyDown={(e) => { const d = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (d) setSplit(Math.min(100, Math.max(0, split + d))) }}
                className="absolute top-2/3 -ml-6 flex size-12 items-center justify-center rounded-full border-4 border-white bg-pen text-white shadow-lg" style={{ left: `${split}%` }}>
                <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5" /></svg>
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-4.5">
        <div className="mx-auto flex max-w-xl flex-col gap-3.5">
          {!ai.checked && (
            <div className="flex flex-col gap-2">
              <h2 className="text-xl font-extrabold tracking-tight">{unsure.length ? `${unsure.length} ${unsure.length === 1 ? 'spot' : 'spots'} to check` : 'Slide to compare'}</h2>
              {unsure.length ? (
                <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
                  {unsure.map((u, i) => (
                    <button key={i} type="button" onClick={() => go(`/edit/${pageId}?item=${u.id}`)} className="h-11 max-w-60 shrink-0 truncate rounded-xl bg-marker px-3.5 text-[15px] font-bold text-[#12192b]">{u.word}</button>
                  ))}
                </div>
              ) : <p className="text-[15px] leading-normal text-muted">AI can still make mistakes. Check names, dates and amounts.</p>}
            </div>
          )}
          <div className="flex gap-2.5">
            <Button look="plain" icon="pen" className="flex-1" onClick={() => go(`/edit/${pageId}${unsure[0] ? `?item=${unsure[0].id}` : ''}`)}>{unsure.length ? 'Fix text' : 'Edit text'}</Button>
            {ai.checked
              ? <Button className="flex-1" onClick={() => go(`/doc/${page.docId}`)}>Done</Button>
              : <Button icon="check" className="flex-1" onClick={good}>Looks right</Button>}
          </div>
        </div>
      </div>
    </div>
  )
}
