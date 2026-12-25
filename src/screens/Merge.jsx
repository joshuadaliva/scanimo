import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, saveMade } from '../db'
import { plain } from '../ai/layout'
import { rangeBoxes, wordBoxes } from '../ai/fit'
import { MAX_COPIES, alsoAt, hasHeading, hasSignature, isCount, makeCopy, mergeBase, parseList } from '../ai/merge'
import { drawPage } from '../ai/made'
import { recall, remember } from '../bag'
import { useFonts } from '../components/AiPage'
import { Pager, Paper } from '../components/Paper'
import { Button, Icon, Notice, Select, Spinner, Tabs, TopBar } from '../components/ui'

const EMPTY = { fields: [], text: '', map: {}, heading: null }
const sortFields = (base, list) => {
  const at = (f) => { const t = base.items.find((x) => x.id === f.item); return t ? t.base * 10000 + t.x + f.s : 0 }
  return [...list].sort((a, b) => at(a) - at(b))
}

// Three steps in one address, so the phone's back button goes one step back: pick, list, check.
export default function Merge() {
  const pageId = Number(useParams().pageId)
  const go = useNavigate()
  const step = useSearchParams()[0].get('step') || 'pick'
  const data = useLiveQuery(async () => {
    const page = (await db.pages.get(pageId)) || null
    return { page, doc: page && (await db.docs.get(page.docId)) }
  }, [pageId])
  const [work, setWork] = useState(() => ({ ...EMPTY, ...recall(`merge-${pageId}`) }))
  useEffect(() => { remember(`merge-${pageId}`, work) }, [work])
  const ai = data?.page?.ai
  const fonts = useFonts(ai?.items)
  const base = useMemo(() => (ai && fonts ? mergeBase(ai, work.fields) : null), [ai, fonts > 0, work.fields])
  // The page may have been edited since the words were picked.
  const fields = useMemo(() => (base ? work.fields.filter((f) => { const t = base.items.find((x) => x.id === f.item && x.type === 'text'); return t && plain(t.text).slice(f.s, f.e) === f.sample }) : []), [base, work.fields])
  const list = useMemo(() => readList(work, fields.length), [work.text, work.heading, work.map, fields.length])

  if (!data) return null
  if (!data.page || !data.doc) return <Navigate to="/" replace />
  if (!ai) return <Navigate to={`/doc/${data.page.docId}`} replace />
  if (!base) return <div className="flex h-dvh items-center justify-center"><Spinner /></div>
  if (step !== 'pick' && !fields.length) return <Navigate to={`/merge/${pageId}`} replace />
  if (step === 'check' && !list.rows.length) return <Navigate to={`/merge/${pageId}?step=list`} replace />

  const props = { ai, base, fields, list, work, set: (part) => setWork((w) => ({ ...w, ...part })), next: (s) => go(`/merge/${pageId}?step=${s}`), back: () => go(-1), page: data.page, doc: data.doc }
  if (step === 'list') return <AddList {...props} />
  if (step === 'check') return <Copies {...props} />
  return <PickWords {...props} back={() => go(`/doc/${data.page.docId}`)} />
}

function readList(work, fieldCount) {
  const all = parseList(work.text, fieldCount)
  const guess = hasHeading(all)
  const heading = work.heading ?? guess
  const rows = heading ? all.slice(1) : all
  const columns = all.length ? Math.max(...all.map((r) => r.length)) : 0
  const first = columns > fieldCount && isCount(rows, 0) ? 1 : 0
  const from = Array.from({ length: fieldCount }, (_, i) => work.map[i] ?? (first + i < columns ? first + i : -1))
  return { all, rows, heading, columns, from, names: Array.from({ length: columns }, (_, i) => (heading && all[0][i]) || `Column ${i + 1}`) }
}

// ---- 1. Tap what changes ----

function PickWords({ ai, base, fields, set, next, back }) {
  const [note, setNote] = useState('')
  const hands = ai.items.filter((t) => t.type === 'image' && t.kind === 'handwriting' && !fields.some((f) => f.item === t.id))
  const shown = { ...base, items: [...hands, ...base.items] }

  function tap(p) {
    let best = null
    for (const t of base.items) {
      if (t.type !== 'text' || !t.text) continue
      for (const b of wordBoxes(t)) {
        const d = Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.w), Math.max(b.y - p.y, 0, p.y - b.y - b.h))
        if (d < 12 && (!best || d < best.d)) best = { t, b, d }
      }
    }
    if (!best) {
      const h = hands.find((t) => p.x > t.x && p.x < t.x + t.w && p.y > t.y && p.y < t.y + t.h)
      if (!h) return
      const field = { item: h.id, s: 0, e: 11, sample: 'Handwriting', all: false }
      return set({ fields: sortFields(mergeBase(ai, [...fields, field]), [...fields, field]), map: {} })
    }
    const { t, b } = best
    const old = fields.find((f) => f.item === t.id && b.s < f.e && b.e > f.s)
    if (old) return drop(old)
    if (fields.length >= 8) return setNote('Up to 8 things can change in one page.')
    const all = plain(t.text)
    // A short line, such as a name, is picked as a whole. In a sentence only the word is picked.
    const words = all.trim().split(/\s+/).length
    let range = { s: b.s, e: b.e }
    if (words > 1 && words <= 4 && !all.includes('\n')) range = lineOf(all, b)
    add(t, range, b)
  }
  function add(t, range, word) {
    const all = plain(t.text)
    let { s, e } = range
    // Next to words that were picked already: they become one, such as a first and a last name.
    const near = fields.filter((f) => f.item === t.id && ((f.e <= s && /^[\s.]*$/.test(all.slice(f.e, s))) || (f.s >= e && /^[\s.]*$/.test(all.slice(e, f.s)))))
    for (const f of near) { s = Math.min(s, f.s); e = Math.max(e, f.e) }
    const field = { item: t.id, s, e, sample: all.slice(s, e), all: true, word: { s: word.s, e: word.e } }
    set({ fields: sortFields(base, [...fields.filter((f) => !near.includes(f)), field]), map: {} })
  }
  const drop = (f) => set({ fields: fields.filter((x) => x !== f), map: {} })
  const change = (f, part) => set({ fields: fields.map((x) => (x === f ? { ...x, ...part } : x)) })

  const last = fields.length === 1 ? fields[0] : null
  const text = last && base.items.find((t) => t.id === last.item)
  const line = last?.word && text && !plain(text.text).includes('\n') && plain(text.text).trim().split(/\s+/).length > 1 ? lineOf(plain(text.text), last.word) : null
  const isLine = line && last.s === line.s && last.e === line.e
  const also = fields.map((f) => ({ f, n: alsoAt(base.items, f).length })).filter((x) => x.n)

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar title="Tap what changes" onBack={back} />
      <Paper ai={shown} marks={false} onTap={tap} label="Your page. Tap the words that change. Pinch to zoom.">
        {() => (
          <g style={{ mixBlendMode: 'multiply' }}>
            {hands.map((h) => <rect key={h.id} x={h.x} y={h.y} width={h.w} height={h.h} fill="none" stroke="#2340E0" strokeDasharray="4 3" />)}
            {fields.flatMap((f, i) => {
              const spots = [f, ...(f.all ? alsoAt(base.items, f) : [])]
              return spots.flatMap((p, k) => { const t = base.items.find((x) => x.id === p.item); return t ? rangeBoxes(t, p.s, p.e).map((b, j) => <rect key={`${i}-${k}-${j}`} data-field={i} x={b.x - 2} y={b.y - 1} width={b.w + 4} height={b.h + 2} rx="2" fill="#FFE45C" />) : [] })
            })}
          </g>
        )}
      </Paper>
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-4.5">
        <div className="mx-auto flex max-w-xl flex-col gap-3.5">
          <h2 className="text-xl font-extrabold tracking-tight">Changes in each copy</h2>
          {fields.length ? (
            <div className="-mx-5 -mt-1 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
              {fields.map((f, i) => (
                <button key={i} type="button" aria-label={`Remove ${f.sample}`} onClick={() => drop(f)} className="flex h-11 max-w-64 shrink-0 items-center gap-2 rounded-xl bg-marker pr-2.5 pl-3.5 text-[15px] font-bold text-[#12192b]"><span className="truncate">{f.sample}</span><Icon name="x" size={16} /></button>
              ))}
            </div>
          ) : <p className="-mt-1 text-[15px] leading-normal text-muted">Nothing chosen yet. Tap a name, an award or a date on the page.</p>}
          {line && <Tabs label="How much changes" value={isLine ? 'line' : 'word'} onChange={(v) => { const r = v === 'line' ? line : last.word; change(last, { ...r, sample: plain(text.text).slice(r.s, r.e) }) }} options={[['word', 'Only this word'], ['line', 'Whole line']]} />}
          {also.map(({ f, n }) => (
            <label key={f.sample} className="flex min-h-11 items-center gap-3 text-[15px] font-semibold">
              <input type="checkbox" checked={f.all} onChange={(e) => change(f, { all: e.target.checked })} className="size-6 shrink-0 accent-pen" />
              <span className="min-w-0">Also change “{f.sample}” in {n === 1 ? '1 more place' : `${n} more places`}</span>
            </label>
          ))}
          {hasSignature(ai) && <p className="text-sm leading-normal text-muted">Signatures, stamps and handwriting are left out of the copies.</p>}
          <Button disabled={!fields.length} onClick={() => next('list')}>Next</Button>
        </div>
      </div>
      <Notice onClose={() => setNote('')}>{note}</Notice>
    </div>
  )
}
// The whole line, but without a printed label such as "Name:"
function lineOf(all, b) {
  const colon = all.indexOf(':')
  const from = colon > 0 && b.s > colon && !/\d$/.test(all.slice(0, colon)) ? colon + 1 : 0
  const part = all.slice(from)
  const s = from + part.length - part.trimStart().length
  return { s, e: from + part.trimEnd().length }
}

// ---- 2. Add your list ----

function AddList({ fields, list, work, set, next, back }) {
  const { rows, all, from, names, columns, heading } = list
  const many = rows.length > MAX_COPIES
  const same = rows.length - new Set(rows.map((r) => r.join('\t').toLowerCase())).size
  const unset = from.some((c) => c < 0)
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar title="Add your list" onBack={back} />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-5 pt-2 pb-5">
        <p className="text-[15px] leading-normal text-muted">
          {fields.length === 1 ? 'One line for each copy. You can paste from Excel.' : `Paste from Excel, one row for each copy. When typing, put a comma between: ${fields.map((f) => f.sample).join(', ')}`}
        </p>
        <textarea value={work.text} onChange={(e) => set({ text: e.target.value, map: e.target.value ? work.map : {} })} wrap="off" spellCheck={false} aria-label="Your list" placeholder={fields.length === 1 ? fields[0].sample : fields.map((f) => f.sample).join(', ')}
          className="h-52 w-full resize-none rounded-2xl border border-edge bg-surface p-4 text-base leading-relaxed font-medium whitespace-pre placeholder:text-muted" />
        {all.length > 1 && (
          <label className="flex min-h-11 items-center gap-3 text-[15px] font-semibold">
            <input type="checkbox" checked={heading} onChange={(e) => set({ heading: e.target.checked })} className="size-6 shrink-0 accent-pen" />
            The first row is a heading
          </label>
        )}
        {columns > 1 && fields.map((f, i) => (
          <Select key={i} label={`“${f.sample}” becomes`} value={from[i]} onChange={(v) => set({ map: { ...Object.fromEntries(from.map((c, k) => [k, c])), [i]: Number(v) } })}>
            {from[i] < 0 && <option value={-1}>Choose a column</option>}
            {names.map((n, c) => <option key={c} value={c}>{n}{rows[0]?.[c] ? `: ${rows[0][c]}` : ''}</option>)}
          </Select>
        ))}
        {columns === 1 && fields.length > 1 && rows.length > 0 && <p role="alert" className="text-sm font-semibold text-danger">{fields.length} things change, but the list has only one column. Copy all the columns from Excel, or put a comma between them.</p>}
        {rows.length > 0 && !unset && (
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <thead><tr>{fields.map((f, i) => <th key={i} className="max-w-44 truncate border-b border-line px-3.5 py-2.5 font-bold">{f.sample}</th>)}</tr></thead>
              <tbody>{rows.slice(0, 5).map((r, n) => <tr key={n}>{fields.map((_, i) => <td key={i} className="max-w-44 truncate px-3.5 py-2">{r[from[i]] || <span className="rounded bg-marker px-1.5 font-bold text-[#12192b]">Empty</span>}</td>)}</tr>)}</tbody>
            </table>
            {rows.length > 5 && <p className="px-3.5 pb-2.5 text-sm text-muted">and {rows.length - 5} more</p>}
          </div>
        )}
      </main>
      <div className="safe-bottom sticky bottom-0 bg-surface px-5 pt-4">
        <div className="mx-auto flex max-w-xl flex-col gap-3">
          <div aria-live="polite">
            <h2 className="text-xl font-extrabold tracking-tight">{rows.length ? `${rows.length} ${rows.length === 1 ? 'copy' : 'copies'}` : 'No names yet'}</h2>
            <p className={`text-sm ${many ? 'font-semibold text-danger' : 'text-muted'}`}>
              {many ? `Up to ${MAX_COPIES} copies at a time. Remove some rows and do the rest after.` : same > 0 ? `${same} ${same === 1 ? 'row is' : 'rows are'} there more than once.` : 'One page for each row'}
            </p>
          </div>
          <Button disabled={!rows.length || many || unset} onClick={() => next('check')}>Make copies</Button>
        </div>
      </div>
    </div>
  )
}

// ---- 3. Check copies ----

function Copies({ ai, base, fields, list, page, doc, back }) {
  const go = useNavigate()
  const [at, setAt] = useState(0)
  const [part, setPart] = useState(null) // how many are saved
  const [error, setError] = useState('')
  const { rows, from } = list
  const copies = useMemo(() => rows.map((r) => makeCopy(base, fields, from.map((c) => r[c]))), [base, fields, rows, from.join()])
  const odd = copies.map((c, i) => [i, c.notes]).filter((x) => x[1].length)
  const now = Math.min(at, copies.length - 1)
  const show = (i) => setAt(Math.max(0, Math.min(copies.length - 1, i)))

  async function save() {
    setPart(0)
    try {
      const pages = []
      for (const c of copies) {
        pages.push({ ai: c.ai, ...(await drawPage(c.ai)) })
        setPart(pages.length)
      }
      const { docId } = await saveMade({ name: `${doc.name} copies`, folderId: doc.folderId, pages, made: { kind: 'merge' } })
      remember(`merge-${page.id}`, null)
      go(`/doc/${docId}`, { replace: true, state: { export: true, note: `${pages.length} ${pages.length === 1 ? 'page' : 'pages'} saved` } })
    } catch (e) {
      setPart(null)
      setError(e.name === 'QuotaExceededError' || e.inner?.name === 'QuotaExceededError' ? 'This phone is out of space, so nothing was saved. Make fewer copies.' : 'The copies could not be saved. Try again.')
    }
  }

  return (
    <div className="flex h-dvh touch-pan-x touch-pan-y flex-col">
      <TopBar title="Check copies" onBack={back} />
      <Paper ai={copies[now].ai} label={`Copy ${now + 1} of ${copies.length}. Swipe for the next one.`} onSwipe={(d) => show(now + d)} />
      <div className="safe-bottom shrink-0 rounded-t-[28px] bg-surface px-5 pt-4.5">
        <div className="mx-auto flex max-w-xl flex-col gap-3.5">
          <Pager at={now} count={copies.length} onGo={show}>
            <h2 aria-live="polite" className="text-xl font-extrabold tracking-tight">{now + 1} of {copies.length}</h2>
            <p className="text-sm text-muted">{hasSignature(ai) ? 'Sign each copy after you print.' : 'Swipe to see the next one.'}</p>
          </Pager>
          {odd.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold">{copies[now].notes.length ? `${copies[now].notes.join('. ')}.` : `${odd.length} ${odd.length === 1 ? 'copy needs' : 'copies need'} a look`}</p>
              <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
                {odd.slice(0, 40).map(([i]) => <button key={i} type="button" onClick={() => show(i)} aria-pressed={i === now} className={`h-11 shrink-0 rounded-xl bg-marker px-3.5 text-[15px] font-bold text-[#12192b] ${i === now ? 'ring-2 ring-accent' : ''}`}>Copy {i + 1}</button>)}
              </div>
            </div>
          )}
          <Button busy={part !== null} onClick={save}>{part !== null ? `Saving ${part} of ${copies.length}` : copies.length === 1 ? 'Save' : 'Save all'}</Button>
        </div>
      </div>
      <Notice onClose={() => setError('')}>{error}</Notice>
    </div>
  )
}
