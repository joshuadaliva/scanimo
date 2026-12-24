import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveAi } from '../db'
import { FONTS, allText, bounds, plain } from '../ai/layout'
import AiPage, { useFonts } from '../components/AiPage'
import { Icon, IconButton, Notice, Spinner } from '../components/ui'

export default function AiEdit() {
  const pageId = Number(useParams().pageId)
  const page = useLiveQuery(async () => (await db.pages.get(pageId)) || null, [pageId])
  if (page === undefined) return null
  if (!page?.ai) return <Navigate to={page ? `/doc/${page.docId}` : '/'} replace />
  return <Editor key={pageId} page={page} />
}

function Editor({ page }) {
  const go = useNavigate()
  const first = useSearchParams()[0].get('item')
  const [past, setPast] = useState({ list: [page.ai.items], at: 0 }) // every version, for undo and redo
  const [pick, setPick] = useState(first)
  const [zoom, setZoom] = useState(1)
  const [shift, setShift] = useState(null) // { dx, dy } while dragging
  const [width, setWidth] = useState(0)
  const [error, setError] = useState('')
  const last = useRef({ key: '', time: 0 })
  const drag = useRef(null)
  const area = useRef()
  const svg = useRef()
  const items = past.list[past.at]
  const ready = useFonts(items)
  const { W, H } = page.ai
  const item = items.find((t) => t.id === pick)
  const text = item?.type === 'text' ? item : null

  useEffect(() => {
    const fit = () => {
      if (!area.current) return
      const r = area.current.getBoundingClientRect()
      setWidth(Math.min(r.width - 24, 760))
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(area.current)
    return () => o.disconnect()
  }, [W, H])

  // Every change is saved right away, so nothing is lost when the app closes.
  const save = (list) => saveAi(page.id, { ...page.ai, items: list }, allText(list)).catch(() => setError('Your change could not be saved. This phone may be out of space.'))
  function commit(next, key) {
    const now = Date.now()
    // Typing in the same text counts as one step.
    const join = key && last.current.key === key && now - last.current.time < 1500
    last.current = { key, time: now }
    const kept = past.list.slice(0, past.at + (join ? 0 : 1))
    setPast({ list: [...kept, next].slice(-60), at: Math.min(59, kept.length) })
    save(next)
  }
  const step = (d) => {
    const at = past.at + d
    if (!past.list[at]) return
    last.current = { key: '', time: 0 }
    setPast({ ...past, at })
    save(past.list[at])
  }
  const change = (part, key) => commit(items.map((t) => (t.id === pick ? { ...t, ...part } : t)), key)

  // Bring the picked text into view
  useEffect(() => {
    if (!item || !ready || !width) return
    const b = bounds(item)
    const k = (width * zoom) / W
    area.current.scrollTo({ left: (b.x + b.w / 2) * k - area.current.clientWidth / 2, top: (b.y + b.h / 2) * k - area.current.clientHeight / 2, behavior: 'smooth' })
  }, [pick, zoom, ready, width > 0])

  const toPage = (e) => {
    const r = svg.current.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
  }
  const hit = (p) => {
    const slack = 6
    const found = items.filter((t) => { const b = bounds(t); return p.x > b.x - slack && p.x < b.x + b.w + slack && p.y > b.y - slack && p.y < b.y + b.h + slack })
    return found.filter((t) => t.type === 'text').at(-1) || found.filter((t) => t.type !== 'box').at(-1) || found.at(-1)
  }
  const down = (e) => {
    const p = toPage(e)
    // Only something already picked can be dragged, so a scroll never moves text by accident.
    if (item && hit(p)?.id === pick) {
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { p, moved: false }
    }
  }
  const moveTo = (e) => {
    if (!drag.current) return
    const p = toPage(e)
    const dx = p.x - drag.current.p.x
    const dy = p.y - drag.current.p.y
    if (!drag.current.moved && Math.hypot(dx, dy) * ((width * zoom) / W) < 5) return
    drag.current.moved = true
    setShift({ dx, dy })
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (d?.moved && shift) commit(items.map((t) => (t.id === pick ? moved(t, shift) : t)))
    if (d?.moved) {
      last.current.dragged = true // the click that follows a drag is not a tap
      setTimeout(() => { last.current.dragged = false }, 0)
    }
    setShift(null)
  }
  const tap = (e) => { if (!last.current.dragged) setPick(hit(toPage(e))?.id || null) }

  function align(a) {
    // A single line lines up with its table cell, or with the page's text margins.
    let place = {}
    if (!text.text.includes('\n')) {
      const all = items.filter((t) => t.type === 'text').map(bounds)
      const l = Math.min(...all.map((b) => b.x + 3))
      const r = Math.max(...all.map((b) => b.x + b.w - 3))
      place = text.cell || { x: l, w: r - l }
    }
    change({ align: a, ...place })
  }
  const remove = () => { commit(items.filter((t) => t.id !== pick)); setPick(null) }
  const size = (d) => {
    const s = Math.min(120, Math.max(4, text.size + d))
    change({ size: s, lh: (text.lh * s) / text.size }, `size${pick}`)
  }

  const shown = shift ? items.map((t) => (t.id === pick ? moved(t, shift) : t)) : items
  const now = shown.find((t) => t.id === pick)
  const b = now && ready && bounds(now)
  const line = W / Math.max(1, width * zoom) // one screen pixel in page units

  const tool = (label, on, onClick, child) => (
    <button key={label} type="button" aria-label={label} title={label} aria-pressed={on} onClick={onClick}
      className={`flex h-11 flex-1 items-center justify-center rounded-xl text-[17px] font-bold ${on ? 'bg-tint text-accent' : 'bg-ground'}`}>{child}</button>
  )

  return (
    <div className="flex h-dvh flex-col">
      <header className="safe-top flex shrink-0 items-center px-3 pb-2">
        <IconButton icon="back" label="Back" onClick={() => go(-1)} />
        <h1 className="flex-1 truncate pl-1 text-lg font-bold">Edit page</h1>
        <IconButton icon="zoom" label={zoom > 1 ? 'Zoom out' : 'Zoom in'} aria-pressed={zoom > 1} className={zoom > 1 ? 'bg-tint text-accent' : ''} onClick={() => setZoom(zoom > 1 ? 1 : 2)} />
        <IconButton icon="left" label="Undo" disabled={!past.at} onClick={() => step(-1)} />
        <IconButton icon="right" label="Redo" disabled={past.at >= past.list.length - 1} onClick={() => step(1)} />
        <button type="button" onClick={() => go(-1)} className="ml-1.5 h-11 rounded-[14px] bg-pen px-4.5 text-[15px] font-bold text-white">Done</button>
      </header>
      <div ref={area} className="min-h-0 flex-1 overflow-auto bg-mat p-3">
        {!ready ? <div className="flex h-full items-center justify-center"><Spinner /></div> : (
          <div ref={svg} className="mx-auto bg-white shadow-[0_8px_28px_rgba(18,25,43,0.14)]" style={{ width: width * zoom, height: (width * zoom * H) / W }}
            onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={() => { drag.current = null; setShift(null) }} onClick={tap}>
            <AiPage ai={{ ...page.ai, items: shown }} role="img" aria-label="AI page. Tap a text to edit it.">
              {b && <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="transparent" stroke="#2340E0" strokeWidth={line * 2} style={{ touchAction: 'none', cursor: 'move' }} />}
            </AiPage>
          </div>
        )}
      </div>
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-4 pt-4">
        <div className="mx-auto flex max-w-xl flex-col gap-2.5">
          {!item && <p className="py-3 text-center text-[15px] text-muted">Tap a text to edit it. Drag a picked text to move it.</p>}
          {item && !text && (
            <button type="button" onClick={remove} className="flex h-13 items-center justify-center gap-2 rounded-xl font-bold text-danger">
              <Icon name="trash" />Delete this {item.type === 'image' ? 'picture' : item.type}
            </button>
          )}
          {text && (
            <>
              <div className="flex items-start gap-2">
                <textarea aria-label="Text" value={text.text} rows={Math.min(4, text.text.split('\n').length)} spellCheck={false}
                  onChange={(e) => { const v = e.target.value; change({ text: v, unsure: (text.unsure || []).filter((w) => plain(v).includes(w)) }, `text${pick}`) }}
                  className="min-h-12 min-w-0 flex-1 resize-none rounded-xl border border-edge bg-surface px-3.5 py-2.5 text-base leading-snug font-medium" />
                <IconButton icon="trash" label="Delete text" className="text-danger" onClick={remove} />
              </div>
              {/<[biu]>/.test(text.text) && <p className="text-[13px] text-muted">Words inside {'<b> </b>'} are bold, {'<i> </i>'} italic, {'<u> </u>'} underlined.</p>}
              <div className="flex gap-2">
                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">Font</span>
                  <select value={text.font} onChange={(e) => change({ font: e.target.value })} className="h-12 w-full appearance-none truncate rounded-xl border border-edge bg-surface pr-9 pl-3.5 text-[15px] font-semibold">
                    {Object.entries(FONTS).map(([id, f]) => <option key={id} value={id}>{f.name} (like {f.like})</option>)}
                  </select>
                  <Icon name="chevron" size={18} className="pointer-events-none absolute top-3.75 right-2.5 text-muted" />
                </label>
                <div className="flex shrink-0 items-center rounded-xl border border-edge">
                  <button type="button" aria-label="Smaller text" onClick={() => size(-0.5)} className="h-11 w-11 text-xl font-semibold">−</button>
                  <span className="min-w-8 text-center text-[15px] font-bold tabular-nums">{text.size}</span>
                  <button type="button" aria-label="Bigger text" onClick={() => size(0.5)} className="h-11 w-11 text-xl font-semibold">+</button>
                </div>
              </div>
              <div className="flex gap-1.5">
                {tool('Bold', text.bold, () => change({ bold: !text.bold }), 'B')}
                {tool('Italic', text.italic, () => change({ italic: !text.italic }), <i>I</i>)}
                {tool('Underline', text.underline, () => change({ underline: !text.underline }), <u>U</u>)}
                {['left', 'center', 'right'].map((a) => tool(`Align ${a}`, text.align === a, () => align(a), <Icon name={`align${a}`} />))}
              </div>
            </>
          )}
        </div>
      </div>
      <Notice onClose={() => setError('')}>{error}</Notice>
    </div>
  )
}

function moved(t, { dx, dy }) {
  if (t.type === 'line') return { ...t, x1: t.x1 + dx, x2: t.x2 + dx, y1: t.y1 + dy, y2: t.y2 + dy }
  if (t.type === 'text') return { ...t, x: t.x + dx, base: t.base + dy, cell: undefined }
  return { ...t, x: t.x + dx, y: t.y + dy }
}
