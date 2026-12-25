import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { db, deleteDoc, deletePages, pagesOf, reorderPages, updateDoc } from '../db'
import { readPhoto } from '../cv'
import { openDraft } from '../draft'
import { Mark, SelectHeader, useSelection } from '../select'
import { canShare, makeFiles, saveFiles } from '../export'
import { keyWorks } from '../prefs'
import { AiTag, BlobImage, Button, ConfirmSheet, Field, Icon, IconButton, KeyNotice, MenuItem, NameSheet, Notice, OFF, Sheet, TopBar } from '../components/ui'

export default function Document() {
  const id = Number(useParams().id)
  const go = useNavigate()
  const data = useLiveQuery(async () => ({ doc: await db.docs.get(id), pages: await pagesOf(id) }), [id])
  const [order, setOrder] = useState(null) // keeps the new order on screen while it saves
  const arrived = useLocation().state
  const [sheet, setSheet] = useState(arrived?.export ? { kind: 'export' } : null)
  const [error, setError] = useState('')
  const [note, setNote] = useState(arrived?.note) // such as pages the AI scan skipped
  const sel = useSelection()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] } }),
  )
  useEffect(() => setOrder(null), [data])
  if (!data) return null
  if (!data.doc) return <Navigate to="/" replace />

  const { doc } = data
  const pages = order ? order.map((k) => data.pages.find((p) => p.id === k)).filter(Boolean) : data.pages
  const ids = pages.map((p) => p.id)
  const close = () => {
    setSheet(null)
    if (arrived?.export) go(`/doc/${id}`, { replace: true, state: null }) // so it does not open again after a refresh
  }
  const at = sheet?.pageId ? ids.indexOf(sheet.pageId) : -1
  const page = pages[at]
  const chosen = ids.filter((x) => sel.ids.includes(x))
  const aiReady = keyWorks()
  const target = pages.filter((p) => !sel.on || chosen.includes(p.id)) // the pages "Scan with AI" is for
  const scans = target.filter((p) => !p.made)
  const aiPath = `/ai/${id}${sel.on || scans.length < pages.length ? `?pages=${scans.map((p) => p.id).join()}` : ''}`

  const arrange = (from, to) => {
    const next = arrayMove(ids, from, to)
    setOrder(next)
    reorderPages(id, next)
  }
  async function edit(p, n) {
    const corners = p.check === 'corners'
    try {
      openDraft({ photo: await readPhoto(p.original), corners: p.corners, rotation: p.rotation, filter: p.filter, docId: id, pageId: p.id, number: n, editing: true, hasAi: !!p.ai, realShape: p.realShape, found: !corners })
      go(corners ? '/crop' : '/filters')
    } catch (e) { setError(e.message) }
  }

  const remove = async (list) => {
    close()
    if (sel.on) sel.stop()
    if (list.length === ids.length) await deleteDoc(id)
    else await deletePages(id, list)
  }

  return (
    <div className="flex min-h-dvh flex-col">
      {sel.on ? <SelectHeader count={chosen.length} all={chosen.length === ids.length} onAll={() => sel.set(chosen.length === ids.length ? [] : ids)} onClose={sel.stop} /> : <TopBar title={doc.name} onBack={() => go(doc.folderId ? `/?folder=${doc.folderId}` : '/')}>
        <IconButton icon="pen" label="Rename" onClick={() => setSheet({ kind: 'rename' })} />
      </TopBar>}
      <main className={`mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3.5 px-5 pt-3 ${aiReady ? 'pb-32' : 'pb-64'}`}>
        <p className="text-sm text-muted">{sel.on ? 'Tap pages to add or remove them.' : 'Hold a page to select it, or hold and drag to change the order.'}</p>
        <DndContext sensors={sensors} collisionDetection={closestCenter}
          onDragStart={() => navigator.vibrate?.(8)}
          onDragEnd={({ active, over, delta }) => {
            // Held without moving: that is selecting, not sorting.
            if (Math.hypot(delta.x, delta.y) < 12) sel.toggle(active.id)
            else if (over && active.id !== over.id) arrange(ids.indexOf(active.id), ids.indexOf(over.id))
          }}>
          <SortableContext items={ids} strategy={rectSortingStrategy}>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-2">
              {pages.map((p, i) => <PageCard key={p.id} page={p} n={i + 1} mark={sel.on ? chosen.includes(p.id) : null} onOpen={() => (sel.on ? sel.toggle(p.id) : p.ai && !p.check ? go(`/compare/${p.id}`) : p.check === 'blur' ? setSheet({ kind: 'blur', pageId: p.id }) : edit(p, i + 1))} onMenu={() => setSheet({ kind: 'page', pageId: p.id })} />)}
              <li hidden={sel.on}>
                <button type="button" onClick={() => go(`/camera?doc=${id}`)}
                  className="flex min-h-38 w-full flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed border-edge text-[15px] font-bold">
                  <Icon name="plus" size={26} />Add page
                </button>
              </li>
            </ul>
          </SortableContext>
        </DndContext>
      </main>
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface px-5 pt-3.5">
        {!aiReady && <div className="mx-auto mb-3 max-w-xl"><KeyNotice from={sel.on && chosen.length ? aiPath : `/doc/${id}`} /></div>}
        <div className={`mx-auto flex max-w-xl ${sel.on ? 'gap-2' : 'gap-2.5'}`}>
          <Button icon="marker" look="marker" className={`${sel.on ? 'flex-[1.4] gap-1.5 px-2 text-[15px]' : 'flex-[1.4]'} ${aiReady ? '' : OFF}`} disabled={!aiReady || (sel.on ? !chosen.length : !pages.length)} onClick={() => setSheet({ kind: 'ai' })}>Scan with AI</Button>
          <Button icon="share" className={sel.on ? 'flex-1 gap-1.5 px-2 text-[15px]' : 'flex-1'} disabled={sel.on ? !chosen.length : !pages.length} onClick={() => setSheet({ kind: 'export', chosen: sel.on ? chosen : ids })}>Export</Button>
          {sel.on && <IconButton icon="trash" label="Delete selected pages" disabled={!chosen.length} className="h-14 w-12 bg-[#b42318] text-white" onClick={() => setSheet({ kind: 'deleteMany' })} />}
        </div>
      </div>

      {sheet?.kind === 'export' && <ExportSheet doc={doc} pages={pages} start={sheet.chosen || ids} onClose={close} />}
      {sheet?.kind === 'ai' && <AiSheet docId={id} pages={pages} target={target} rebuild={scans.length ? aiPath : ''} onClose={close} />}
      {sheet?.kind === 'rename' && (
        <NameSheet title="Rename scan" label="Name" value={doc.name} onClose={close} onSave={async (name) => { await updateDoc(id, { name }); close() }} />
      )}
      {sheet?.kind === 'page' && page && (
        <Sheet title={`Page ${at + 1}`} onClose={close}>
          <div>
            {!sel.on && <MenuItem icon="select" onClick={() => { close(); sel.toggle(page.id) }}>Select</MenuItem>}
            {page.ai
              ? <MenuItem icon="marker" onClick={() => go(`/compare/${page.id}`)}>Open AI page</MenuItem>
              : <MenuItem icon="marker" disabled={!aiReady} onClick={() => go(`/ai/${id}?pages=${page.id}`)}>Scan this page with AI</MenuItem>}
            {!page.made && <MenuItem icon="crop" onClick={() => { close(); edit(page, at + 1) }}>Edit corners, filter or rotation</MenuItem>}
            {!page.made && <MenuItem icon="camera" onClick={() => go(`/camera?doc=${id}&page=${page.id}`)}>{page.ai ? 'Retake (removes the AI page)' : 'Retake'}</MenuItem>}
            <MenuItem icon="prev" disabled={at === 0} onClick={() => { arrange(at, at - 1); close() }}>Move earlier</MenuItem>
            <MenuItem icon="next" disabled={at === pages.length - 1} onClick={() => { arrange(at, at + 1); close() }}>Move later</MenuItem>
            <MenuItem icon="trash" danger onClick={() => setSheet({ kind: 'delete', pageId: page.id })}>Delete page</MenuItem>
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'blur' && page && (
        <Sheet title={`Page ${at + 1} looks blurry`} onClose={close}>
          <div>
            <MenuItem icon="camera" onClick={() => go(`/camera?doc=${id}&page=${page.id}`)}>{page.ai ? 'Retake (removes the AI page)' : 'Retake'}</MenuItem>
            <MenuItem icon="check" onClick={() => { close(); db.pages.update(page.id, { check: undefined }) }}>Keep it, it is easy to read</MenuItem>
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'delete' && page && (
        <ConfirmSheet title={`Delete page ${at + 1}?`} action="Delete" onClose={close}
          text={pages.length === 1 ? 'This is the only page, so the whole scan will be deleted.' : 'This page will be gone for good.'}
          onYes={() => remove([page.id])} />
      )}
      {sheet?.kind === 'deleteMany' && (
        <ConfirmSheet title={`Delete ${chosen.length} ${chosen.length === 1 ? 'page' : 'pages'}?`} action="Delete" onClose={close} onYes={() => remove(chosen)}
          text={chosen.length === ids.length ? 'These are all the pages, so the whole scan will be deleted.' : 'They will be gone for good.'} />
      )}
      <Notice onClose={() => { setError(''); setNote('') }}>{error || note}</Notice>
    </div>
  )
}

// "What should AI do?" and, when it needs one page of many, which one.
function AiSheet({ docId, pages, target, rebuild, onClose }) {
  const go = useNavigate()
  const [task, setTask] = useState('') // waiting for a page: 'format' | 'merge'
  const start = (what, page) => {
    // A page the AI has read already does not go to the AI again.
    if (!page.ai) return go(`/ai/${docId}?pages=${page.id}&next=${what}`)
    const unsure = !page.ai.checked && page.ai.items.some((t) => t.unsure?.length || t.blank)
    if (what === 'merge' && unsure && !page.made) return go(`/compare/${page.id}?next=merge`)
    go(`/${what}/${page.id}`)
  }
  const one = (what) => (target.length === 1 ? start(what, target[0]) : setTask(what))
  const row = (icon, title, text, onClick, off) => (
    <button key={title} type="button" disabled={off} onClick={onClick} className="flex min-h-17 w-full items-center gap-3.5 rounded-2xl px-1 text-left disabled:opacity-45">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-tint text-accent"><Icon name={icon} /></span>
      <span className="flex min-w-0 flex-col gap-0.5"><strong className="text-base">{title}</strong><span className="text-sm text-muted">{text}</span></span>
    </button>
  )
  if (task) {
    return (
      <Sheet title={task === 'merge' ? 'Which page gets copies?' : 'Copy the format of which page?'} onClose={onClose}>
        <div className="grid max-h-[60dvh] grid-cols-3 gap-3 overflow-y-auto p-1">
          {target.map((p) => {
            const n = pages.indexOf(p) + 1
            return (
              <button key={p.id} type="button" aria-label={`Page ${n}`} onClick={() => start(task, p)} className="flex flex-col gap-1.5 text-sm font-bold">
                <span className="flex aspect-[1/1.3] w-full items-center justify-center overflow-hidden rounded-lg bg-mat ring-1 ring-line"><BlobImage blob={p.thumb} alt="" className="size-full object-contain" /></span>
                Page {n}
              </button>
            )
          })}
        </div>
      </Sheet>
    )
  }
  return (
    <Sheet title="What should AI do?" onClose={onClose}>
      <div className="flex flex-col gap-1">
        {row('scan', target.length > 1 ? 'Rebuild these pages' : 'Rebuild this page', rebuild ? 'Same text, same look' : 'This page is not a scan', () => go(rebuild), !rebuild)}
        {row('tpl', 'Put it in a template', 'Letter, report, list and more', () => go(`/template/${docId}?pages=${target.map((p) => p.id).join()}`))}
        {row('look', 'Copy its format', 'Use the look for your own text', () => one('format'))}
        {row('copies', 'Make copies', 'One page, a list of names', () => one('merge'))}
      </div>
    </Sheet>
  )
}

const CHECK = { corners: 'Check corners', blur: 'Looks blurry' }

function PageCard({ page, n, mark, onOpen, onMenu }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: page.id })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={`flex flex-col gap-1 ${isDragging ? 'relative z-10 opacity-90' : ''}`}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} onClick={onOpen} aria-label={`${mark === null ? 'Open' : 'Select'} page ${n}${page.check ? `. ${CHECK[page.check]}` : ''}`} aria-pressed={mark === null ? undefined : mark}
        className={`relative flex aspect-[1/1.414] w-full touch-manipulation items-center justify-center overflow-hidden bg-mat shadow-[0_4px_16px_rgba(18,25,43,0.12)] select-none [-webkit-touch-callout:none] ${mark ? 'ring-4 ring-accent' : ''}`}>
        <BlobImage blob={page.thumb} alt="" className="pointer-events-none size-full object-contain" />
        {page.ai && <AiTag className="absolute bottom-2 left-2" />}
        {page.check && mark === null && <span className="absolute inset-x-2 top-2 flex items-center justify-center gap-1.5 rounded-lg bg-marker px-2 py-1.5 text-[13px] font-bold text-[#12192b]"><Icon name="alert" size={16} />{CHECK[page.check]}</span>}
        {mark !== null && <Mark on={mark} />}
      </button>
      <div className="flex items-center justify-between text-sm font-bold">
        <span>Page {n}</span>
        <IconButton icon="dots" label={`Page ${n} options`} className={`-mr-3 text-muted ${mark === null ? '' : 'invisible'}`} onClick={onMenu} />
      </div>
    </li>
  )
}

const list = (n) => `${n.length > 1 ? 'pages' : 'page'} ${n.join(', ')}`

function ExportSheet({ doc, pages, start, onClose }) {
  const [ids, setIds] = useState(start)
  const [choose, setChoose] = useState(start.length < pages.length)
  const [typed, setTyped] = useState(null) // the user's own file name
  const [wish, setFormat] = useState('pdf')
  const [files, setFiles] = useState(null)
  const [useAi, setUseAi] = useState(true)
  const [missing, setMissing] = useState([])
  const [error, setError] = useState('')

  const chosen = useMemo(() => pages.map((p, i) => ({ ...p, n: i + 1 })).filter((p) => !choose || ids.includes(p.id)), [pages, ids, choose])
  const some = chosen.length < pages.length
  const hasAi = chosen.some((p) => p.ai)
  const format = wish === 'docx' && !hasAi ? 'pdf' : wish
  const name = typed ?? doc.name + (some && chosen.length ? ` - ${list(chosen.map((p) => p.n))}` : '')
  const noAi = chosen.filter((p) => !p.ai).map((p) => p.n)

  // Made ahead of time: phones only allow sharing right after a tap.
  useEffect(() => {
    let off = false
    setFiles(null)
    setError('')
    if (!chosen.length) return
    const wait = setTimeout(async () => {
      try {
        const r = await makeFiles(chosen, format, name, useAi, typed ?? doc.name)
        if (!off) { setFiles(r.files); setMissing(r.missing) }
      } catch { if (!off) setError('The file could not be made. Try again.') }
    }, 250)
    return () => { off = true; clearTimeout(wait) }
  }, [chosen, format, name, useAi])

  const share = async () => {
    try { await navigator.share({ files, title: name }) } catch (e) { if (e.name !== 'AbortError') setError('Sharing did not work. Use Save instead.') }
  }
  const count = some && chosen.length ? ` ${chosen.length} ${chosen.length === 1 ? 'page' : 'pages'}` : ''
  const tabs = (label, options, now, pick) => (
    <div role="group" aria-label={label} className="flex gap-1 rounded-2xl border border-line p-[5px]">
      {options.map(([v, text, off]) => (
        <button key={text} type="button" disabled={off} aria-pressed={now === v} onClick={() => pick(v)}
          className={`h-11 flex-1 rounded-[11px] text-[15px] disabled:opacity-45 ${now === v ? 'bg-ink font-bold text-surface' : 'font-semibold'}`}>{text}</button>
      ))}
    </div>
  )
  return (
    <Sheet title="Export" onClose={onClose}>
      <Field label="File name" value={name} onChange={setTyped} />
      {tabs('File type', [['pdf', 'PDF'], ['jpg', 'JPG'], ['docx', 'Word', !hasAi]], format, setFormat)}
      {!hasAi && <p className="-mt-2 text-sm text-muted">For Word, use Scan with AI first.</p>}
      {pages.length > 1 && (
        <div className="flex flex-col gap-2.5">
          {tabs('Pages', [[false, `All pages (${pages.length})`], [true, 'Choose pages']], choose, setChoose)}
          {choose && (
            <div className="-mx-5 flex gap-3 overflow-x-auto px-5 py-1.5 [scrollbar-width:none]">
              {pages.map((p, i) => {
                const on = ids.includes(p.id)
                return (
                  <button key={p.id} type="button" aria-pressed={on} aria-label={`Page ${i + 1}`} onClick={() => setIds(on ? ids.filter((x) => x !== p.id) : [...ids, p.id])}
                    className={`relative h-28 w-20 shrink-0 overflow-hidden rounded-md bg-mat ${on ? 'ring-3 ring-accent' : 'opacity-60 ring-1 ring-line'}`}>
                    <BlobImage blob={p.thumb} alt="" className="size-full object-contain" />
                    <Mark on={on} />
                    <span className="absolute bottom-1 left-1 rounded bg-night2 px-1.5 text-xs font-bold text-white">{i + 1}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
      {chosen.some((p) => p.ai && !p.made) && format !== 'docx' && tabs('Version', [[true, 'AI page'], [false, 'Original scan']], useAi, setUseAi)}
      {hasAi && (useAi || format === 'docx') && noAi.length > 0 && (
        <p className="text-sm leading-normal text-muted">{list(noAi).replace('p', 'P')} {noAi.length > 1 ? 'have no AI version, so their scans are' : 'has no AI version, so its scan is'} used{format === 'docx' ? ' as a picture' : ''}.</p>
      )}
      {useAi && format === 'pdf' && missing.length > 0 && (
        <p role="alert" className="text-sm font-semibold text-danger">These characters are not in the PDF fonts and show as “?”: {missing.slice(0, 12).join(' ')}. Use JPG or Original scan instead.</p>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
      <div className="flex gap-2.5">
        <Button icon="down" className="min-w-0 flex-1" look={files && canShare(files) ? 'plain' : 'primary'} disabled={!files} onClick={() => saveFiles(files)}>{chosen.length ? `Save${files && canShare(files) ? '' : count}` : 'Choose a page'}</Button>
        {files && canShare(files) && <Button icon="share" className="min-w-0 flex-1" onClick={share}>Share{count}</Button>}
      </div>
    </Sheet>
  )
}
