import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveAi } from '../db'
import { FONTS, allText, bounds, fold, parse, plain } from '../ai/layout'
import { useReading } from '../ai/job'
import { firstStop, headerStops, nearestStop, pageParts } from '../ai/parts'
import { useZoom } from '../zoom'
import AiPage, { useFonts } from '../components/AiPage'
import RichText from '../components/RichText'
import { Colors, Panel, Repeat, SizeBox, Tool } from '../components/edit'
import { Button, Icon, IconButton, Notice, Spinner } from '../components/ui'

const NAMES = { image: 'picture', line: 'line', box: 'box', text: 'text' }
const RANK = { text: 0, image: 1, line: 2, box: 3 }

export default function AiEdit() {
  const pageId = Number(useParams().pageId)
  const page = useLiveQuery(async () => (await db.pages.get(pageId)) || null, [pageId])
  const reading = useReading()
  if (page === undefined) return null
  if (!page?.ai) return <Navigate to={page ? `/doc/${page.docId}` : '/'} replace />
  if (reading.has(pageId)) return <Navigate to={`/ai/${page.docId}/run`} replace />
  return <Editor key={`${pageId}-${page.ai.made}`} page={page} />
}

function Editor({ page }) {
  const go = useNavigate()
  const first = useSearchParams()[0].get('item')
  // Every version, for undo and redo. top = the line under the header, 0 = no header.
  const [past, setPast] = useState(() => ({ list: [{ items: page.ai.items, top: pageParts(page.ai).top }], at: 0 }))
  const [pick, setPick] = useState(first)
  const [live, setLive] = useState(null) // { item, guides } while something is dragged
  const [open, setOpen] = useState(true) // the edit panel
  const [colors, setColors] = useState(false)
  const [wordStyle, setWordStyle] = useState(null) // styles of the highlighted words
  const [error, setError] = useState('')
  const last = useRef({ key: '', time: 0 })
  const waiting = useRef(null) // changes not saved yet
  const flushNow = useRef()
  const rich = useRef()
  const { W, H } = page.ai
  const { items, top } = past.list[past.at]
  const [onHead, setOnHead] = useState(false) // the header is picked
  const [drag, setDrag] = useState(null) // where its line is while it is dragged
  const line = drag ?? top
  const fonts = useFonts(items)
  const item = items.find((t) => t.id === pick)
  const text = item?.type === 'text' ? item : null

  // Saved a moment after the last change, and always before leaving, so nothing is lost.
  const flush = async () => {
    const w = waiting.current
    if (!w) return
    clearTimeout(w.timer)
    waiting.current = null
    try { await saveAi(page.id, { ...page.ai, items: w.now.items, ...withTop(w.now.top) }, allText(w.now.items), true) } catch { setError('Your change could not be saved. This phone may be out of space.') }
  }
  flushNow.current = flush
  // What the user saw here is what Word gets, also when a word or a logo is gone now.
  const touched = useRef(!!page.ai.parts?.fixed || top > 0)
  const withTop = (to) => (touched.current ? { parts: { ...page.ai.parts, top: to, fixed: true } } : {})
  const save = (now) => {
    clearTimeout(waiting.current?.timer)
    waiting.current = { now, timer: setTimeout(() => flushNow.current(), 350) }
  }
  useEffect(() => {
    const hide = () => { flushNow.current() }
    document.addEventListener('visibilitychange', hide)
    return () => { document.removeEventListener('visibilitychange', hide); hide() }
  }, [])
  const leave = async () => { await flush(); go(-1) }

  const commit = (next, key) => keep({ items: next, top }, key)
  function keep(next, key) {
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
  const change = (part, key) => commit(items.map((t) => (t.id === pick ? { ...t, ...part } : t)), key && key + pick)

  const zoom = useZoom({ size: (b) => { const w = Math.max(0, Math.min(b.w - 24, 760)); return { w, h: (w * H) / W } }, pad: 12, grab, onTap: tap })
  const unit = zoom.w / W || 1 // screen pixels for one point, at normal size
  const px = 1 / (unit * zoom.k) // one screen pixel, in points

  // Bring the picked text into view, also when the panel opens over it
  useEffect(() => {
    if (!item || !fonts || !zoom.w) return
    const b = bounds(item)
    zoom.show({ x: b.x * unit, y: b.y * unit, w: b.w * unit, h: b.h * unit })
  }, [pick, fonts > 0, zoom.w, zoom.box.h])

  // The line jumps to the nearest place where it does not cut through anything.
  const stops = onHead ? headerStops({ ...page.ai, items }) : []
  const setTop = (y, key) => { touched.current = true; if (y !== top) keep({ items, top: y }, key) }
  const pickHead = () => { setPick(null); setOnHead(true); setOpen(true) }
  const addHead = () => { setTop(firstStop({ ...page.ai, items })); pickHead() }
  const nextStop = (d) => { const to = d > 0 ? stops.find((s) => s > top + 0.1) : stops.findLast((s) => s < top - 0.1); if (to) setTop(to, 'head') }
  useEffect(() => { if (onHead && !top) setOnHead(false) }, [top]) // undone
  useEffect(() => { if (onHead && zoom.w) zoom.show({ x: 0, y: 0, w: 1, h: top * unit }) }, [onHead, zoom.box.h])

  const covers = (t, p, slack) => { const b = bounds(t); return p.x > b.x - slack && p.x < b.x + b.w + slack && p.y > b.y - slack && p.y < b.y + b.h + slack }
  function tap(at, e) {
    if (!fonts) return
    if (e.target.closest('[data-head]')) return pickHead()
    setOnHead(false)
    const p = { x: at.x / unit, y: at.y / unit }
    const found = items.filter((t) => covers(t, p, 8 * px)).reverse().sort((a, b) => RANK[a.type] - RANK[b.type])
    // Tapping again picks what lies under it, such as a signature under a name.
    const i = found.findIndex((t) => t.id === pick)
    setPick(found.length ? found[(i + 1) % found.length].id : null)
  }

  // One finger on the picked item or its handles moves it. Anywhere else moves the page.
  function grab(e) {
    const grip = e.target.closest('[data-grip]')?.dataset.grip
    if (grip === 'head') {
      let y = top
      return {
        move({ dy }) { y = Math.max(0, Math.min(stops.at(-1) ?? 0, top + dy * px)); setDrag(y) },
        end(done) { setDrag(null); if (done && stops.length) setTop(nearestStop(stops, y)) },
      }
    }
    if (!item || !fonts) return null
    const at = zoom.inside(e)
    // An item bigger than the view, when zoomed in, only moves by its handle. Otherwise the page could not be moved.
    const inView = zoom.x + b.x / px > -4 && zoom.y + b.y / px > -4 && right < zoom.box.w + 4 && bottom < zoom.box.h + 4
    if (!grip && !(inView && covers(item, { x: at.x / unit, y: at.y / unit }, 10 * px))) return null
    let result = null
    return {
      move({ dx, dy }) {
        const d = { dx: dx * px, dy: dy * px }
        result = grip === 'size' ? { item: resized(item, d), guides: [] } : snapped(item, d, items, W, 6 * px)
        setLive(result)
      },
      end(done) {
        setLive(null)
        if (done && result) commit(items.map((t) => (t.id === pick ? result.item : t)))
      },
    }
  }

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
  const setSize = (n, key) => {
    const s = Math.min(120, Math.max(4, Math.round(n * 2) / 2))
    change({ size: s, lh: (text.lh * s) / text.size }, key)
  }
  const nudge = (dx, dy) => change(moved(item, { dx, dy }), 'nudge')
  const write = (part, key) => change({ ...part, unsure: (text.unsure || []).filter((w) => plain(part.text).includes(w)) }, key)
  // Highlighted words only, or the whole text when nothing is highlighted
  const style = (name) => {
    if (rich.current?.style(name)) return
    const on = !text[name]
    write(fold(parse(text).map((l) => l.map((r) => ({ ...r, [name]: on })))))
  }
  const keys = (e) => {
    zoom.area.onKeyDown(e)
    if (onHead && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && (e.target === e.currentTarget || e.target.closest('[data-grip=head]'))) { e.preventDefault(); return nextStop(e.key === 'ArrowDown' ? 1 : -1) }
    if (e.target !== e.currentTarget || !item) return
    const d = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, -0.5], ArrowDown: [0, 0.5] }[e.key]
    if (d) { e.preventDefault(); nudge(...d) }
    if (e.key === 'Delete') remove()
  }

  const shown = live ? items.map((t) => (t.id === pick ? live.item : t)) : items
  const now = live?.item || item
  const b = now && fonts > 0 && bounds(now)
  const right = b && zoom.x + (b.x + b.w) / px
  const bottom = b && zoom.y + (b.y + b.h) / px
  const reach = (v, room) => Math.min(room - 26, Math.max(26, v)) - 24 // handles stay reachable at the edge
  const styles = wordStyle || text || {}
  const title = text ? plain(text.text).replace(/\s+/g, ' ') : item ? NAMES[item.type].replace(/^./, (c) => c.toUpperCase()) : onHead ? 'Header' : 'Tap a text to edit it'

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col overflow-hidden">
      <header className="safe-top flex shrink-0 items-center px-3 pb-2">
        <IconButton icon="back" label="Back" onClick={leave} />
        <h1 className="flex-1 truncate pl-1 text-lg font-bold">Edit page</h1>
        <IconButton icon="left" label="Undo" disabled={!past.at} onClick={() => step(-1)} />
        <IconButton icon="right" label="Redo" disabled={past.at >= past.list.length - 1} onClick={() => step(1)} />
        <button type="button" onClick={leave} className="ml-1.5 h-11 rounded-[14px] bg-pen px-4.5 text-[15px] font-bold text-white">Done</button>
      </header>

      <div {...zoom.area} onKeyDown={keys} aria-label="Page. Tap a text to edit it. Pinch to zoom." className="relative min-h-0 flex-1 overflow-hidden bg-mat select-none">
        {!fonts ? <div className="flex h-full items-center justify-center"><Spinner /></div> : (
          <>
            <div {...zoom.content} className="bg-white shadow-[0_8px_28px_rgba(18,25,43,0.14)]">
              <AiPage ai={{ ...page.ai, items: shown }} stamp={fonts} role="img" aria-label="AI page">
                {line > 0 && (
                  <g pointerEvents="none">
                    <rect width={W} height={line} fill="#2340E0" opacity={onHead ? 0.1 : 0.06} />
                    <line x2={W} y1={line} y2={line} stroke="#2340E0" strokeWidth={(onHead ? 2.5 : 1.5) * px} strokeDasharray={`${7 * px} ${5 * px}`} />
                  </g>
                )}
                {live?.guides.map((g, i) => (
                  <line key={i} x1={g.x ?? 0} x2={g.x ?? W} y1={g.y ?? 0} y2={g.y ?? H} stroke="#E0218A" strokeWidth={1.5 * px} strokeDasharray={`${6 * px} ${4 * px}`} />
                ))}
                {b && <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="#2340E0" strokeWidth={2 * px} />}
              </AiPage>
              {line > 0 && (
                <button type="button" data-head onClick={(e) => { if (e.detail === 0) pickHead() /* keyboard */ }} aria-pressed={onHead} style={{ transform: `scale(${1 / zoom.k})` }} className="absolute top-0 left-0 flex h-11 origin-top-left items-start pr-3">
                  <span className="rounded-br-[10px] bg-pen px-2.5 py-1 text-xs font-bold text-white">Header</span>
                </button>
              )}
            </div>
            {onHead && line > 0 && (
              <span data-grip="head" role="slider" tabIndex={0} aria-label="End of the header" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={Math.round(stops.at(-1) || 0)} aria-valuenow={Math.round(line)}
                className="absolute flex size-14 cursor-ns-resize items-center justify-center" style={{ left: Math.min(zoom.box.w, zoom.x + W / px) - 66, top: Math.min(zoom.box.h - 24, Math.max(24, zoom.y + line / px)) - 28 }}>
                <span className="flex size-9 items-center justify-center rounded-full border-2 border-white bg-pen text-white shadow-lg"><Icon name="updown" size={18} /></span>
              </span>
            )}
            {b && (
              <span data-grip="move" title="Drag to move" className="absolute flex size-12 cursor-move items-center justify-center"
                style={{ left: reach(zoom.x + (b.x + b.w / 2) / px, zoom.box.w), top: reach(bottom + 24, zoom.box.h) }}>
                <span className="flex size-9 items-center justify-center rounded-full border-2 border-white bg-pen text-white shadow-lg"><Icon name="move" size={18} /></span>
              </span>
            )}
            {b && (now.type === 'image' || now.type === 'box') && (
              <span data-grip="size" title="Drag to resize" className="absolute flex size-12 cursor-nwse-resize items-center justify-center" style={{ left: reach(right, zoom.box.w), top: reach(bottom, zoom.box.h) }}>
                <span className="size-5 rounded-full border-4 border-pen bg-white shadow" />
              </span>
            )}
          </>
        )}
      </div>

      <Panel open={open} setOpen={setOpen} title={title}>
        {!item && onHead && (
          <>
            <h2 className="text-lg font-bold">Header</h2>
            <p className="text-[15px] text-muted">Everything above the line goes in the header of your Word file. Drag the line to change it.</p>
            <div className="flex gap-2.5 pt-1.5 pb-1">
              <Button look="plain" className="flex-1" onClick={() => { setTop(0); setOnHead(false) }}>No header</Button>
              <Button className="flex-1" onClick={() => setOnHead(false)}>OK</Button>
            </div>
          </>
        )}
        {!item && !onHead && (
          <>
            <p className="py-3 text-center text-[15px] text-muted">{top ? <>Tap a text to edit it. Tap <b className="text-accent">Header</b> to change what is in it.</> : 'Tap a text to edit it. Pinch the page to zoom.'}</p>
            {!top && fonts > 0 && headerStops({ ...page.ai, items }).length > 0 && <Button icon="plus" className="bg-tint! text-accent!" onClick={addHead}>Add header</Button>}
          </>
        )}
        {item && (
          <>
            <div className="flex items-start gap-2">
              {text
                ? <RichText api={rich} item={text} onChange={(part) => write(part, 'text')} onStyle={setWordStyle} />
                : <p className="flex min-h-12 flex-1 items-center text-[15px] font-semibold">{item.type === 'line' ? 'Line' : `Drag the white dot to resize this ${NAMES[item.type]}`}</p>}
              <IconButton icon="trash" label={`Delete ${NAMES[item.type]}`} className="text-danger" onClick={remove} />
            </div>
            {text && (
              <div className="flex gap-2">
                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">Font</span>
                  <select value={text.font} onChange={(e) => change({ font: e.target.value })} className="h-12 w-full appearance-none truncate rounded-xl border border-edge bg-surface pr-9 pl-3.5 text-[15px] font-semibold">
                    {Object.entries(FONTS).map(([id, f]) => <option key={id} value={id}>{f.name} (like {f.like})</option>)}
                  </select>
                  <Icon name="chevron" size={18} className="pointer-events-none absolute top-3.75 right-2.5 text-muted" />
                </label>
                <div className="flex shrink-0 items-center rounded-xl border border-edge focus-within:border-accent">
                  <Repeat label="Smaller text" className="h-11 w-11 text-xl font-semibold" onPress={() => setSize(text.size - 0.5, 'size')}>−</Repeat>
                  <SizeBox key={pick} value={text.size} onSet={setSize} />
                  <Repeat label="Bigger text" className="h-11 w-11 text-xl font-semibold" onPress={() => setSize(text.size + 0.5, 'size')}>+</Repeat>
                </div>
              </div>
            )}
            {item.type !== 'image' && (
              <div className="flex gap-1.5">
                <Tool label="Color" on={colors} onClick={() => setColors(!colors)}>
                  <span className="size-6 rounded-full border-2 border-white shadow-[0_0_0_1px_var(--edge)]" style={{ background: item.type === 'box' ? item.fill || item.stroke : item.color }} />
                </Tool>
                {text && (
                  <>
                    <Tool label="Bold" on={styles.bold} onClick={() => style('bold')}>B</Tool>
                    <Tool label="Italic" on={styles.italic} onClick={() => style('italic')}><i>I</i></Tool>
                    <Tool label="Underline" on={styles.underline} onClick={() => style('underline')}><u>U</u></Tool>
                    {['left', 'center', 'right'].map((a) => <Tool key={a} label={`Align ${a}`} on={text.align === a} onClick={() => align(a)}><Icon name={`align${a}`} /></Tool>)}
                  </>
                )}
              </div>
            )}
            {colors && item.type !== 'image' && <Colors item={item} items={items} onChange={change} />}
            <div className="flex gap-1.5">
              {[['prev', 'left', -0.5, 0], ['up1', 'up', 0, -0.5], ['down1', 'down', 0, 0.5], ['next', 'right', 0.5, 0]].map(([icon, name, x, y]) => (
                <Repeat key={name} label={`Move ${name} a little`} className="flex h-11 flex-1 items-center justify-center rounded-xl bg-ground" onPress={() => nudge(x, y)}><Icon name={icon} size={20} /></Repeat>
              ))}
            </div>
          </>
        )}
      </Panel>
      <Notice onClose={() => setError('')}>{error}</Notice>
    </div>
  )
}

function moved(t, { dx, dy }) {
  if (t.type === 'line') return { ...t, x1: t.x1 + dx, x2: t.x2 + dx, y1: t.y1 + dy, y2: t.y2 + dy }
  if (t.type === 'text') return { ...t, x: t.x + dx, base: t.base + dy, cell: undefined }
  return { ...t, x: t.x + dx, y: t.y + dy }
}
// Pictures keep their shape, boxes are free.
function resized(t, { dx, dy }) {
  if (t.type === 'box') return { ...t, w: Math.max(6, t.w + dx), h: Math.max(6, t.h + dy) }
  const k = Math.max(10 / Math.min(t.w, t.h), ((t.w + dx) * t.w + (t.h + dy) * t.h) / (t.w * t.w + t.h * t.h))
  return { ...t, w: t.w * k, h: t.h * k }
}

// The places where things usually line up: left, center, right, and the line the letters stand on.
function edges(t) {
  const b = bounds(t)
  const p = t.type === 'text' || t.type === 'line' ? 3 : 0
  return { x: [b.x + p, b.x + b.w / 2, b.x + b.w - p], y: t.type === 'text' ? [t.base] : [b.y + p, b.y + b.h - p] }
}
function snapped(t, d, items, W, near) {
  const me = edges(moved(t, d))
  const best = { x: null, y: null }
  const check = (axis, mine, other) => {
    const off = other - mine
    if (Math.abs(off) < near && (!best[axis] || Math.abs(off) < Math.abs(best[axis].off))) best[axis] = { off, at: other }
  }
  check('x', me.x[1], W / 2)
  for (const o of items) {
    if (o.id === t.id) continue
    const e = edges(o)
    e.x.forEach((v, i) => check('x', me.x[i], v))
    for (const v of e.y) for (const m of me.y) check('y', m, v)
  }
  return {
    item: moved(t, { dx: d.dx + (best.x?.off || 0), dy: d.dy + (best.y?.off || 0) }),
    guides: [best.x && { x: best.x.at }, best.y && { y: best.y.at }].filter(Boolean),
  }
}
