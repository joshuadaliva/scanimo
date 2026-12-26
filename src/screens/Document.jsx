import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { db, deleteDoc, deletePages, pagesOf, reorderPages, updateDoc } from '../db'
import { getDraft, openPage } from '../draft'
import { useSavingPages } from '../saving'
import ToTop from '../components/ToTop'
import { Mark, SelectHeader, useSelection } from '../select'
import { stopPages, useJob, useReading } from '../ai/job'
import { getKey, keyWorks } from '../prefs'
import AiButton, { useAiButton } from '../components/AiButton'
import ExportSheet from '../components/ExportSheet'
import { AiTag, BlobImage, BottomNav, Button, ConfirmSheet, Dropdown, Icon, IconButton, KeyNotice, MenuItem, NameSheet, Notice, OFF, ReadingNote, Sheet, Spinner, TopBar } from '../components/ui'

export default function Document() {
  const id = Number(useParams().id)
  const go = useNavigate()
  const data = useLiveQuery(async () => ({ doc: await db.docs.get(id), pages: await pagesOf(id) }), [id])
  const [order, setOrder] = useState(null) // keeps the new order on screen while it saves
  const [sheet, setSheet] = useState(null)
  const [note, setNote] = useState(useLocation().state?.note) // pages the AI scan skipped
  const sel = useSelection()
  const working = useAiButton()
  const saving = useSavingPages(id)
  const reading = useReading()
  const { items: queue } = useJob()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] } }),
  )
  useEffect(() => setOrder(null), [data])
  if (!data) return null
  if (!data.doc) return <Navigate to="/" replace />

  const { doc } = data
  const pages = order ? order.map((k) => data.pages.find((p) => p.id === k)).filter(Boolean) : data.pages
  const ids = pages.map((p) => p.id)
  const close = () => setSheet(null)
  const at = sheet?.pageId ? ids.indexOf(sheet.pageId) : -1
  const page = pages[at]
  const chosen = ids.filter((x) => sel.ids.includes(x))
  const aiReady = keyWorks()
  const run = `/ai/${id}/run`
  const locked = page && reading.has(page.id)
  // Nothing left to scan: then the button shows how the scan is doing.
  const allSent = sel.on ? chosen.length > 0 && chosen.every((x) => reading.has(x)) : pages.some((p) => reading.has(p.id)) && !pages.some((p) => !p.ai && !reading.has(p.id))
  const aiPath = `/ai/${id}${sel.on ? `?pages=${chosen.join()}` : ''}`

  const scanAi = () => (allSent ? go(run) : go(aiPath, { state: { from: 'Pages' } }))
  const arrange = (from, to) => {
    const next = arrayMove(ids, from, to)
    setOrder(next)
    reorderPages(id, next)
  }
  function edit(p, n, erase) {
    openPage(p, n)
    if (erase) getDraft().only = 'erase'
    go(erase ? '/erase' : p.check === 'corners' ? '/crop' : '/filters', { state: { from: 'Pages' } })
  }

  const remove = async (list) => {
    close()
    if (sel.on) sel.stop()
    stopPages(list)
    if (list.length === ids.length) await deleteDoc(id)
    else await deletePages(id, list)
  }

  return (
    <div className="flex min-h-dvh flex-col">
      {sel.on ? <SelectHeader count={chosen.length} all={chosen.length === ids.length} onAll={() => sel.set(chosen.length === ids.length ? [] : ids)} onClose={sel.stop} /> : <TopBar to={doc.folderId ? 'Folder' : 'Home'} onBack={() => go(doc.folderId ? `/?folder=${doc.folderId}` : '/')}>
        <IconButton icon="dots" label="Scan options" aria-expanded={sheet?.kind === 'options'} className={sheet?.kind === 'options' ? 'bg-mat' : ''} onClick={() => setSheet({ kind: 'options' })} />
      </TopBar>}
      <main className={`mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3.5 px-5 pt-3 ${sel.on && !aiReady ? 'pb-64' : 'pb-32'}`}>
        {!sel.on && <h1 className="sr-only">{doc.name}</h1>}
        <p className="min-h-10 text-sm text-muted">{sel.on ? 'Tap pages to add or remove them.' : 'Hold a page to select it, or hold and drag to change the order.'}</p>
        <DndContext sensors={sensors} collisionDetection={closestCenter}
          onDragStart={() => navigator.vibrate?.(8)}
          onDragEnd={({ active, over, delta }) => {
            // Held in its own place, even with a shaky finger: that is selecting, not sorting.
            if (inPlace(delta)) sel.toggle(active.id)
            else if (over && active.id !== over.id) arrange(ids.indexOf(active.id), ids.indexOf(over.id))
          }}>
          <SortableContext items={ids} strategy={rectSortingStrategy}>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-2">
              {pages.map((p, i) => <PageCard key={p.id} page={p} n={i + 1} mark={sel.on ? chosen.includes(p.id) : null} reading={reading.has(p.id) && (queue.find((q) => q.id === p.id && q.status === 'wait') ? 'Waiting for AI' : 'AI is reading it')} onOpen={() => (sel.on ? sel.toggle(p.id) : reading.has(p.id) ? go(run) : ['blur', 'text'].includes(p.check) ? setSheet({ kind: p.check, pageId: p.id }) : p.check ? edit(p, i + 1) : go(`/view/${p.id}`))} onMenu={() => setSheet({ kind: 'page', pageId: p.id })} />)}
              {Array.from({ length: saving }, (_, i) => <li key={`s${i}`} className="flex aspect-[1/1.414] flex-col items-center justify-center gap-2 bg-mat text-sm font-bold text-muted"><Spinner />Saving page</li>)}
              <li hidden={sel.on}>
                <button type="button" onClick={() => go(`/camera?doc=${id}`)}
                  className="flex min-h-38 w-full flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed border-edge text-[15px] font-bold">
                  <Icon name="plus" size={26} />Add page
                </button>
              </li>
            </ul>
          </SortableContext>
        </DndContext>
        {working && !sel.on && <div className="h-16" />}
      </main>
      {sel.on ? (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface px-5 pt-3.5">
          {!aiReady && <div className="mx-auto mb-3 max-w-xl"><KeyNotice from={chosen.length ? aiPath : `/doc/${id}`} /></div>}
          <div className="mx-auto flex max-w-xl gap-2">
            <Button icon="marker" look="marker" className={`flex-[1.4] gap-1.5 px-2 text-[15px] ${aiReady ? '' : OFF}`} disabled={!aiReady || !chosen.length} onClick={scanAi}>{allSent ? 'See progress' : 'Scan with AI'}</Button>
            <Button icon="share" className="flex-1 gap-1.5 px-2 text-[15px]" disabled={!chosen.length} onClick={() => setSheet({ kind: 'export', chosen })}>Export</Button>
            <IconButton icon="trash" label="Delete selected pages" disabled={!chosen.length} className="h-14 w-12 bg-[#b42318] text-white" onClick={() => setSheet({ kind: 'deleteMany' })} />
          </div>
        </div>
      ) : (
        <>
          <AiButton className="fixed bottom-[calc(94px+env(safe-area-inset-bottom))]" />
          <ToTop high={working} />
          <BottomNav folderId={doc.folderId} />
        </>
      )}

      {sheet?.kind === 'options' && (
        <Dropdown label="Scan options" title={doc.name} onClose={close}>
          <MenuItem icon={allSent ? 'spark' : 'marker'} disabled={!aiReady} onClick={scanAi}>{allSent ? 'See progress' : 'Scan with AI'}</MenuItem>
          {!aiReady && (
            <button type="button" onClick={() => go(`/settings?from=${encodeURIComponent(`/doc/${id}`)}`)} className="-mt-1.5 mb-1 flex min-h-11 w-full items-center gap-1.5 rounded-xl pr-2 pl-12 text-left text-sm font-bold text-accent">
              {getKey() ? 'Test your Gemini key first' : 'Add a Gemini key first'}<Icon name="next" size={16} />
            </button>
          )}
          <MenuItem icon="share" onClick={() => setSheet({ kind: 'export', chosen: ids })}>Export</MenuItem>
          <MenuItem icon="pen" onClick={() => setSheet({ kind: 'rename' })}>Rename</MenuItem>
        </Dropdown>
      )}

      {sheet?.kind === 'export' && <ExportSheet doc={doc} pages={pages} start={sheet.chosen} onClose={close} />}
      {sheet?.kind === 'rename' && (
        <NameSheet title="Rename scan" label="Name" value={doc.name} onClose={close} onSave={async (name) => { await updateDoc(id, { name }); close() }} />
      )}
      {sheet?.kind === 'page' && page && (
        <Sheet title={`Page ${at + 1}`} onClose={close}>
          {locked && <ReadingNote />}
          <div>
            {!sel.on && <MenuItem icon="select" onClick={() => { close(); sel.toggle(page.id) }}>Select</MenuItem>}
            {locked && <><MenuItem icon="spark" onClick={() => go(run)}>See AI progress</MenuItem><MenuItem icon="stop" onClick={() => { close(); stopPages([page.id]) }}>Stop the AI scan</MenuItem></>}
            {!locked && (page.ai
              ? <MenuItem icon="marker" onClick={() => go(`/compare/${page.id}`)}>Open AI page</MenuItem>
              : <MenuItem icon="marker" disabled={!aiReady} onClick={() => go(`/ai/${id}?pages=${page.id}`, { state: { from: 'Pages' } })}>Scan this page with AI</MenuItem>)}
            <MenuItem icon="share" disabled={locked} onClick={() => setSheet({ kind: 'export', chosen: [page.id] })}>Export this page</MenuItem>
            <MenuItem icon="eraser" disabled={locked} onClick={() => edit(page, at + 1, true)}>Erase marks</MenuItem>
            <MenuItem icon="crop" disabled={locked} onClick={() => edit(page, at + 1)}>Edit corners, filter or rotation</MenuItem>
            <MenuItem icon="camera" disabled={locked} onClick={() => go(`/camera?doc=${id}&page=${page.id}`)}>{page.ai ? 'Retake (removes the AI page)' : 'Retake'}</MenuItem>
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
      {sheet?.kind === 'text' && page && (
        <Sheet title={`No text on page ${at + 1}`} onClose={close}>
          <p className="text-base leading-normal text-muted">This does not look like a page with words. You can scan it again, or keep it as a photo.</p>
          <div>
            <MenuItem icon="camera" onClick={() => go(`/camera?doc=${id}&page=${page.id}`)}>{page.ai ? 'Retake (removes the AI page)' : 'Retake'}</MenuItem>
            <MenuItem icon="check" onClick={() => { close(); db.pages.update(page.id, { check: undefined, textOk: 'kept' }) }}>Keep it</MenuItem>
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
      <Notice onClose={() => setNote('')}>{note}</Notice>
    </div>
  )
}

const CHECK = { corners: 'Check corners', blur: 'Looks blurry', text: 'No text' }

// Moved less than this: the page was only held, not dragged to another place.
const inPlace = (d) => !d || Math.hypot(d.x, d.y) < 36

function PageCard({ page, n, mark: chosen, reading, onOpen, onMenu }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: page.id })
  const mark = isDragging && inPlace(transform) ? !chosen : chosen // shows while it is still held
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={`flex flex-col gap-1 ${isDragging ? 'relative z-10 opacity-90' : ''}`}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} onClick={onOpen} aria-label={`${mark === null ? 'Open' : 'Select'} page ${n}${reading ? `. ${reading}` : page.check ? `. ${CHECK[page.check]}` : ''}`} aria-pressed={mark === null ? undefined : mark}
        className={`relative flex aspect-[1/1.414] w-full touch-manipulation items-center justify-center overflow-hidden bg-mat shadow-[0_4px_16px_rgba(18,25,43,0.12)] select-none [-webkit-touch-callout:none] ${mark ? 'ring-4 ring-accent' : ''}`}>
        <BlobImage blob={page.thumb} alt="" className="pointer-events-none size-full object-contain" />
        {reading && <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0c111d]/62 text-sm font-bold text-white"><Spinner size={28} />{reading}</span>}
        {page.ai && !reading && <AiTag className="absolute bottom-2 left-2" />}
        {page.check && !reading && mark === null && <span className="absolute inset-x-2 top-2 flex items-center justify-center gap-1.5 rounded-lg bg-marker px-2 py-1.5 text-[13px] font-bold text-[#12192b]"><Icon name="alert" size={16} />{CHECK[page.check]}</span>}
        {mark !== null && <Mark on={mark} />}
      </button>
      <div className="flex items-center justify-between text-sm font-bold">
        <span>Page {n}</span>
        <IconButton icon="dots" label={`Page ${n} options`} className={`-mr-3 text-muted ${mark === null ? '' : 'invisible'}`} onClick={onMenu} />
      </div>
    </li>
  )
}
