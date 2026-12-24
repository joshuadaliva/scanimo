import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { db, deleteDoc, deletePage, pagesOf, reorderPages, updateDoc } from '../db'
import { readPhoto } from '../cv'
import { openDraft } from '../draft'
import { canShare, makeFiles, saveFiles } from '../export'
import { AiTag, BlobImage, Button, ConfirmSheet, Field, Icon, IconButton, MenuItem, NameSheet, Notice, Sheet, TopBar } from '../components/ui'

export default function Document() {
  const id = Number(useParams().id)
  const go = useNavigate()
  const data = useLiveQuery(async () => ({ doc: await db.docs.get(id), pages: await pagesOf(id) }), [id])
  const [order, setOrder] = useState(null) // keeps the new order on screen while it saves
  const [sheet, setSheet] = useState(null)
  const [error, setError] = useState('')
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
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

  const arrange = (from, to) => {
    const next = arrayMove(ids, from, to)
    setOrder(next)
    reorderPages(id, next)
  }
  async function edit(p, n) {
    try {
      openDraft({ photo: await readPhoto(p.original), corners: p.corners, rotation: p.rotation, filter: p.filter, docId: id, pageId: p.id, number: n, editing: true, hasAi: !!p.ai })
      go('/filters')
    } catch (e) { setError(e.message) }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar title={doc.name} onBack={() => go(doc.folderId ? `/?folder=${doc.folderId}` : '/')}>
        <IconButton icon="pen" label="Rename" onClick={() => setSheet({ kind: 'rename' })} />
      </TopBar>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3.5 px-5 pt-3 pb-32">
        {pages.length > 1 && <p className="text-sm text-muted">Hold and drag a page to change the order.</p>}
        <DndContext sensors={sensors} collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => { if (over && active.id !== over.id) arrange(ids.indexOf(active.id), ids.indexOf(over.id)) }}>
          <SortableContext items={ids} strategy={rectSortingStrategy}>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-2">
              {pages.map((p, i) => <PageCard key={p.id} page={p} n={i + 1} onOpen={() => (p.ai ? go(`/compare/${p.id}`) : edit(p, i + 1))} onMenu={() => setSheet({ kind: 'page', pageId: p.id })} />)}
              <li>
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
        <div className="mx-auto flex max-w-xl gap-2.5">
          <Button icon="marker" look="marker" className="flex-[1.4]" disabled={!pages.length} onClick={() => go(`/ai/${id}`)}>Scan with AI</Button>
          <Button icon="share" className="flex-1" disabled={!pages.length} onClick={() => setSheet({ kind: 'export' })}>Export</Button>
        </div>
      </div>

      {sheet?.kind === 'export' && <ExportSheet doc={doc} pages={pages} onClose={close} />}
      {sheet?.kind === 'rename' && (
        <NameSheet title="Rename scan" label="Name" value={doc.name} onClose={close} onSave={async (name) => { await updateDoc(id, { name }); close() }} />
      )}
      {sheet?.kind === 'page' && page && (
        <Sheet title={`Page ${at + 1}`} onClose={close}>
          <div>
            {page.ai && <MenuItem icon="marker" onClick={() => go(`/compare/${page.id}`)}>Open AI page</MenuItem>}
            <MenuItem icon="crop" onClick={() => { close(); edit(page, at + 1) }}>Edit corners, filter or rotation</MenuItem>
            <MenuItem icon="camera" onClick={() => go(`/camera?doc=${id}&page=${page.id}`)}>{page.ai ? 'Retake (removes the AI page)' : 'Retake'}</MenuItem>
            <MenuItem icon="prev" disabled={at === 0} onClick={() => { arrange(at, at - 1); close() }}>Move earlier</MenuItem>
            <MenuItem icon="next" disabled={at === pages.length - 1} onClick={() => { arrange(at, at + 1); close() }}>Move later</MenuItem>
            <MenuItem icon="trash" danger onClick={() => setSheet({ kind: 'delete', pageId: page.id })}>Delete page</MenuItem>
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'delete' && page && (
        <ConfirmSheet title={`Delete page ${at + 1}?`} action="Delete" onClose={close}
          text={pages.length === 1 ? 'This is the only page, so the whole scan will be deleted.' : 'This page will be gone for good.'}
          onYes={async () => { close(); if (pages.length === 1) await deleteDoc(id); else await deletePage(page) }} />
      )}
      <Notice onClose={() => setError('')}>{error}</Notice>
    </div>
  )
}

function PageCard({ page, n, onOpen, onMenu }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: page.id })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={`flex flex-col gap-1 ${isDragging ? 'relative z-10 opacity-90' : ''}`}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} onClick={onOpen} aria-label={`Open page ${n}`}
        className="relative flex aspect-[1/1.414] w-full touch-manipulation items-center justify-center overflow-hidden bg-mat shadow-[0_4px_16px_rgba(18,25,43,0.12)] select-none [-webkit-touch-callout:none]">
        <BlobImage blob={page.thumb} alt="" className="pointer-events-none size-full object-contain" />
        {page.ai && <AiTag className="absolute bottom-2 left-2" />}
      </button>
      <div className="flex items-center justify-between text-sm font-bold">
        <span>Page {n}</span>
        <IconButton icon="dots" label={`Page ${n} options`} className="-mr-3 text-muted" onClick={onMenu} />
      </div>
    </li>
  )
}

function ExportSheet({ doc, pages, onClose }) {
  const [name, setName] = useState(doc.name)
  const [format, setFormat] = useState('pdf')
  const [files, setFiles] = useState(null)
  const hasAi = pages.some((p) => p.ai)
  const [useAi, setUseAi] = useState(hasAi)
  const [missing, setMissing] = useState([])
  const [error, setError] = useState('')

  // Made ahead of time: phones only allow sharing right after a tap.
  useEffect(() => {
    let off = false
    setFiles(null)
    const wait = setTimeout(async () => {
      try {
        const r = await makeFiles(pages, format, name, useAi)
        if (!off) { setFiles(r.files); setMissing(r.missing) }
      } catch { if (!off) setError('The file could not be made. Try again.') }
    }, 250)
    return () => { off = true; clearTimeout(wait) }
  }, [pages, format, name, useAi])

  const share = async () => {
    try { await navigator.share({ files, title: name }) } catch (e) { if (e.name !== 'AbortError') setError('Sharing did not work. Use Save instead.') }
  }
  const many = pages.length > 1
  return (
    <Sheet title="Export" onClose={onClose}>
      <Field label="File name" value={name} onChange={setName} />
      <div className="flex flex-col gap-2.5">
        {[['pdf', 'PDF', many ? 'All pages in one file' : 'Ready to print'], ['jpg', 'JPG', many ? 'One picture for each page' : 'A picture of the page'], ['docx', 'Word', hasAi ? 'Text and tables you can edit' : 'Use Scan with AI first']].map(([id, title, text]) => (
          <button key={id} type="button" disabled={id === 'docx' && !hasAi} aria-pressed={format === id} onClick={() => setFormat(id)}
            className={`flex min-h-16 items-center gap-3.5 rounded-2xl px-4 text-left disabled:opacity-55 ${format === id ? 'bg-tint ring-2 ring-accent' : 'ring-1 ring-line'}`}>
            <strong className="w-12 text-base font-extrabold">{title}</strong>
            <span className="flex-1 text-sm text-muted">{text}</span>
            {format === id && <Icon name="check" width={2.6} className="text-accent" />}
          </button>
        ))}
      </div>
      {hasAi && format !== 'docx' && (
        <div role="group" aria-label="Which pages" className="flex gap-1 rounded-2xl border border-line p-[5px]">
          {[[true, 'AI page'], [false, 'Original scan']].map(([v, text]) => (
            <button key={text} type="button" aria-pressed={useAi === v} onClick={() => setUseAi(v)}
              className={`h-11 flex-1 rounded-[11px] text-sm ${useAi === v ? 'bg-ink font-bold text-surface' : 'font-semibold'}`}>{text}</button>
          ))}
        </div>
      )}
      {format === 'docx' && pages.some((p) => !p.ai) && <p className="text-sm leading-normal text-muted">Pages without an AI version go in as pictures.</p>}
      {useAi && format === 'pdf' && missing.length > 0 && (
        <p role="alert" className="text-sm font-semibold text-danger">These characters are not in the PDF fonts and show as “?”: {missing.slice(0, 12).join(' ')}. Use JPG or Original scan instead.</p>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
      <div className="flex gap-2.5">
        <Button icon="down" className="flex-1" look={files && canShare(files) ? 'plain' : 'primary'} disabled={!files} onClick={() => saveFiles(files)}>Save</Button>
        {files && canShare(files) && <Button icon="share" className="flex-1" onClick={share}>Share</Button>}
      </div>
    </Sheet>
  )
}
