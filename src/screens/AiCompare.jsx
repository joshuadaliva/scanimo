import { useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, markChecked, pagesOf } from '../db'
import { useReading } from '../ai/job'
import { PAPERS } from '../prefs'
import AiPage, { useFonts } from '../components/AiPage'
import { contain, useZoom } from '../zoom'
import { backName, Button, IconButton, Notice, Spinner, TopBar, useBlobUrl } from '../components/ui'

export default function AiCompare() {
  const pageId = Number(useParams().pageId)
  const go = useNavigate()
  const data = useLiveQuery(async () => {
    const page = await db.pages.get(pageId)
    return { page, all: page ? await pagesOf(page.docId) : [] }
  }, [pageId])
  const page = data?.page?.id === pageId ? data.page : null
  const ready = useFonts(page?.ai?.items)
  const scan = useBlobUrl(page?.ai?.scan || page?.result)
  const [split, setSplit] = useState(50)
  const { note, back } = useLocation().state || {}
  const [closed, setClosed] = useState(false)
  const ai = page?.ai
  const reading = useReading()

  if (!data) return null
  if (data.page?.id === pageId && !ai) return <Navigate to={`/doc/${data.page.docId}`} replace />
  if (!page) return data.page ? null : <Navigate to="/" replace />

  if (reading.has(pageId)) return <Navigate to={`/ai/${page.docId}/run`} replace />

  const unsure = ai.checked ? [] : ai.items.flatMap((t) => (t.unsure || []).map((word) => ({ word, id: t.id })))
  const n = data.all.findIndex((p) => p.id === pageId) + 1
  const next = data.all.find((p) => p.id !== pageId && p.ai && !p.ai.checked)
  async function good() {
    await markChecked(pageId, ai)
    if (next) { setSplit(50); go(`/compare/${next.id}`, { replace: true }) } else go(back || `/doc/${page.docId}`)
  }

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar to={backName(back)} title={ai.checked ? `Page ${n}` : `Check page ${n}`} onBack={() => go(back || `/doc/${page.docId}`)}>
        <IconButton icon="right" label="Redo with AI" onClick={() => go(`/ai/${page.docId}?page=${pageId}`, { state: { from: 'AI page' } })} />
      </TopBar>
      <div className="flex justify-between px-5 pb-1 text-sm font-bold">
        <span className="text-muted">Your scan</span><span>AI page, {PAPERS[ai.paper].name}</span>
      </div>
      {ready ? <Slider key={pageId} ai={ai} scan={scan} stamp={ready} split={split} setSplit={setSplit} /> : <div className="flex min-h-0 flex-1 items-center justify-center"><Spinner /></div>}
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
              ? <Button className="flex-1" onClick={() => go(back || `/doc/${page.docId}`)}>Done</Button>
              : <Button icon="check" className="flex-1" onClick={good}>Looks right</Button>}
          </div>
        </div>
      </div>
      <Notice onClose={() => setClosed(true)}>{!closed && note}</Notice>
    </div>
  )
}

// Zoomed out, a finger anywhere moves the slider. Zoomed in, it moves the page and only the round handle slides.
function Slider({ ai, scan, stamp, split, setSplit }) {
  const zoom = useZoom({
    size: contain(ai.W, ai.H, 14),
    pad: 14,
    grab: (e) => {
      if (zoom.k > 1.02 && !e.target.closest('[role=slider]')) return null
      const from = split
      return { move: ({ dx }) => setSplit(limit(from + (dx / (zoom.w * zoom.k)) * 100)), end: (done) => { if (!done) setSplit(from) } }
    },
    onTap: (p) => { if (zoom.k <= 1.02) setSplit(limit((p.x / zoom.w) * 100)) },
  })
  const line = zoom.x + (split / 100) * zoom.w * zoom.k
  const handle = Math.min(zoom.box.w - 28, Math.max(28, line)) // stays reachable when the line is off screen
  return (
    <div {...zoom.area} aria-label="Your scan and the AI page. Pinch to zoom." className="relative min-h-0 flex-1 overflow-hidden select-none">
      <div {...zoom.content} className="shadow-[0_8px_28px_rgba(18,25,43,0.14)]">
        <AiPage ai={ai} stamp={stamp} role="img" aria-label="AI page" />
        <svg aria-hidden="true" viewBox={`0 0 ${ai.W} ${ai.H}`} className="absolute inset-0 size-full bg-white" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
          {scan && <image href={scan} x={ai.map.x} y={ai.map.y} width={ai.map.w} height={ai.map.h} preserveAspectRatio="none" />}
        </svg>
      </div>
      <span aria-hidden="true" className="absolute w-1 bg-pen" style={{ left: line - 2, top: Math.max(0, zoom.y), height: Math.min(zoom.box.h, zoom.y + zoom.h * zoom.k) - Math.max(0, zoom.y) }} />
      <button type="button" role="slider" aria-label="Compare scan and AI page" aria-valuenow={Math.round(split)} aria-valuemin={0} aria-valuemax={100}
        onKeyDown={(e) => { const d = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (d) setSplit(limit(split + d)) }}
        className="absolute top-2/3 flex size-12 cursor-ew-resize items-center justify-center rounded-full border-4 border-white bg-pen text-white shadow-lg" style={{ left: handle - 24 }}>
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5" /></svg>
      </button>
    </div>
  )
}
const limit = (n) => Math.min(100, Math.max(0, n))
