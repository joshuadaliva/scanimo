import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteDoc, deletePages, pagesOf } from '../db'
import { getDraft, openPage } from '../draft'
import { stopPages, useReading } from '../ai/job'
import { contain, useZoom } from '../zoom'
import AiPage, { useFonts } from '../components/AiPage'
import ExportSheet from '../components/ExportSheet'
import { BlobImage, Button, ConfirmSheet, Icon, IconButton, MenuItem, ReadingNote, Sheet, Spinner, TopBar } from '../components/ui'

// One page, big. Swipe or use the arrows for the others.
export default function Viewer() {
  const id = Number(useParams().pageId)
  const go = useNavigate()
  const fresh = useSearchParams()[0].has('new') ? '?new' : '' // just scanned: shows Save, also after an edit
  const [scan, setScan] = useState(!!useLocation().state?.scan) // show the scan, not the AI page
  const [sheet, setSheet] = useState(null)
  const [pull, setPull] = useState({ dx: 0, ease: false })
  const strip = useRef()
  const reading = useReading()
  const turning = useRef(0)
  const data = useLiveQuery(async () => {
    const page = await db.pages.get(id)
    return { id, doc: page && await db.docs.get(page.docId), pages: page ? await pagesOf(page.docId) : [] }
  }, [id])
  const last = useRef() // the pages stay on screen while the next one is looked up
  if (data?.doc) last.current = data
  const now = data?.id === id ? data : last.current
  const pages = now?.pages || []
  const at = pages.findIndex((p) => p.id === id)

  const open = (n) => {
    if (pages[n]) go(`/view/${pages[n].id}${fresh}`, { replace: true })
  }
  // Slides the page out first, then opens the other one in the same place.
  const turn = (by) => {
    if (turning.current || !pages[at + by]) return setPull({ dx: 0, ease: true })
    setPull({ dx: -by * innerWidth, ease: true })
    turning.current = setTimeout(() => { turning.current = 0; setPull({ dx: 0, ease: false }); open(at + by) }, 190)
  }
  useEffect(() => () => clearTimeout(turning.current), [])
  useEffect(() => {
    const key = (e) => {
      if (sheet || e.target.closest?.('input, select, dialog')) return
      if (e.key === 'ArrowLeft') turn(-1)
      if (e.key === 'ArrowRight') turn(1)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  useEffect(() => { strip.current?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [id, !!now])

  if (!now) return data ? <Navigate to="/" replace /> : null
  const page = pages[at]
  if (!page) return <Navigate to={now.doc ? `/doc/${now.doc.id}` : '/'} replace />

  const back = `/view/${id}${fresh}`
  const close = () => setSheet(null)
  const locked = reading.has(id) // the AI reads it right now
  const edit = (erase) => {
    openPage(page, at + 1, back)
    if (erase) getDraft().only = 'erase'
    go(erase ? '/erase' : '/filters')
  }
  async function remove() {
    close()
    stopPages([id])
    const next = pages[at + 1] || pages[at - 1]
    if (!next) { await deleteDoc(page.docId); return go('/', { replace: true }) }
    go(`/view/${next.id}${fresh}`, { replace: true })
    await deletePages(page.docId, [id])
  }
  const tool = (icon, text, onClick, mark, off) => (
    <button type="button" disabled={off} onClick={onClick} className="disabled:opacity-40 flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[13px] font-bold">
      <span className={mark ? 'rounded-lg bg-marker px-2 text-[#12192b]' : ''}><Icon name={icon} /></span>{text}
    </button>
  )
  const arrow = (by, label, where) => pages[at + by] && (
    <IconButton icon={by < 0 ? 'before' : 'after'} label={label} onClick={() => turn(by)} className={`absolute top-1/2 -mt-5.5 rounded-full! bg-surface/90 shadow-[0_3px_12px_rgba(18,25,43,0.25)] ${where}`} />
  )

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar to="Pages" title={<span aria-live="polite">{pages.length > 1 ? `Page ${at + 1} of ${pages.length}` : 'Page 1'}</span>} onBack={() => go(`/doc/${page.docId}`)}>
        <IconButton icon="dots" label="Page options" onClick={() => setSheet('menu')} />
      </TopBar>
      {page.ai && (
        <div role="group" aria-label="Version" className="mx-auto mb-1 flex w-60 gap-1 rounded-2xl border border-line bg-surface p-1">
          {[[false, 'AI page'], [true, 'Scan']].map(([v, text]) => (
            <button key={text} type="button" aria-pressed={scan === v} onClick={() => setScan(v)} className={`h-9 flex-1 rounded-[11px] text-sm ${scan === v ? 'bg-ink font-bold text-surface' : 'font-semibold'}`}>{text}</button>
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* The pages next to this one are ready too, so turning is instant. */}
        {pages.map((p, i) => Math.abs(i - at) <= 1 && (
          <Slide key={p.id} page={p} n={i + 1} ai={!!p.ai && !scan} on={i === at}
            style={{ transform: `translateX(calc(${(i - at) * 100}% + ${pull.dx}px))`, transition: pull.ease ? 'transform .19s ease-out' : 'none' }}
            onPull={(dx) => setPull({ dx: pages[at - Math.sign(dx)] ? dx : dx / 4, ease: false })}
            onDrop={(dx) => (Math.abs(dx) > 55 ? turn(-Math.sign(dx)) : setPull({ dx: 0, ease: true }))} />
        ))}
        {arrow(-1, 'Previous page', 'left-2.5')}
        {arrow(1, 'Next page', 'right-2.5')}
      </div>
      <div className="safe-bottom shrink-0 border-t border-line bg-surface pt-3">
        {pages.length > 1 && (
          <div ref={strip} className="mb-2 flex gap-2.5 overflow-x-auto px-5 py-1 [scrollbar-width:none]">
            {pages.map((p, i) => (
              <button key={p.id} type="button" aria-label={`Go to page ${i + 1}`} aria-current={i === at ? 'page' : undefined} onClick={() => open(i)}
                className={`h-16 w-12 shrink-0 overflow-hidden rounded bg-mat first:ml-auto last:mr-auto ${i === at ? 'ring-3 ring-accent' : 'ring-1 ring-line'}`}>
                <BlobImage blob={p.thumb} alt="" className="size-full object-contain" />
              </button>
            ))}
          </div>
        )}
        <div className="mx-auto flex max-w-xl px-3">
          {tool('crop', 'Edit', () => edit(), false, locked)}
          {tool('eraser', 'Erase', () => edit(true), false, locked)}
          {locked ? tool('spark', 'Progress', () => go(`/ai/${page.docId}/run`), true) : page.ai ? tool('marker', page.ai.checked ? 'AI' : 'Check AI', () => go(`/compare/${id}`, { state: { back } }), !page.ai.checked) : tool('marker', 'AI', () => go(`/ai/${page.docId}?pages=${id}`, { state: { from: 'Page' } }))}
          {tool('share', 'Export', () => setSheet('export'), false, locked)}
        </div>
        {/* The page is already kept. This goes to the whole scan. */}
        {fresh && <div className="mx-auto mt-2 flex max-w-xl px-5"><Button className="flex-1" onClick={() => go(`/doc/${page.docId}`, { replace: true })}>Save</Button></div>}
      </div>
      {sheet === 'export' && <ExportSheet doc={now.doc} pages={pages} start={[id]} onClose={close} />}
      {sheet === 'menu' && (
        <Sheet title={`Page ${at + 1}`} onClose={close}>
          {locked && <ReadingNote />}
          <div>
            <MenuItem icon="camera" disabled={locked} onClick={() => go(`/camera?doc=${page.docId}&page=${id}`)}>{page.ai ? 'Retake (removes the AI page)' : 'Retake'}</MenuItem>
            <MenuItem icon="trash" danger onClick={() => setSheet('delete')}>Delete page</MenuItem>
          </div>
        </Sheet>
      )}
      {sheet === 'delete' && (
        <ConfirmSheet title={`Delete page ${at + 1}?`} action="Delete" onClose={close} onYes={remove}
          text={pages.length === 1 ? 'This is the only page, so the whole scan will be deleted.' : 'This page will be gone for good.'} />
      )}
    </div>
  )
}

function Slide({ page, n, ai, on, style, onPull, onDrop }) {
  const ready = useFonts(ai ? page.ai.items : null)
  const [w, h] = ai ? [page.ai.W, page.ai.H] : [page.w, page.h]
  const zoom = useZoom({
    size: contain(w, h, 14),
    pad: 14,
    // Zoomed in, a finger moves the page. Otherwise it turns to the next one.
    grab: () => {
      if (zoom.k > 1.02) return null
      let dx = 0
      return { move(d) { dx = d.dx; onPull(dx) }, end(done) { onDrop(done ? dx : 0) } }
    },
  })
  useEffect(() => { if (!on) zoom.reset() }, [on])
  return (
    <div aria-hidden={!on} inert={!on} className="absolute inset-0" style={style}>
      <div {...zoom.area} aria-label={`Page ${n}. Pinch to zoom.`} className="relative size-full overflow-hidden select-none">
        <div {...zoom.content} className="bg-white shadow-[0_8px_28px_rgba(18,25,43,0.14)]">
          {ai ? (ready ? <AiPage ai={page.ai} stamp={ready} role="img" aria-label={`AI page ${n}`} /> : <div className="flex size-full items-center justify-center text-[#12192b]"><Spinner /></div>)
            : <BlobImage blob={page.result} alt={`Scan of page ${n}`} className="size-full" />}
        </div>
      </div>
    </div>
  )
}
