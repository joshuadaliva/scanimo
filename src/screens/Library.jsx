import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteDoc, deleteFolder, pagesOf, updateDoc } from '../db'
import { usePhotoUpload } from '../upload'
import { Mark, SelectHeader, useHold, useSelection } from '../select'
import AiButton, { useAiButton } from '../components/AiButton'
import ToTop from '../components/ToTop'
import News from '../components/News'
import { AiTag, BlobImage, BottomNav, Button, ConfirmSheet, Icon, IconButton, MenuItem, NameSheet, Notice, Sheet } from '../components/ui'

const pagesText = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`
function dayText(t) {
  const d = new Date(t)
  if (d.toDateString() === new Date().toDateString()) return 'today'
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year })
}

export default function Library() {
  const go = useNavigate()
  const [params, setParams] = useSearchParams()
  const folderId = Number(params.get('folder')) || 0
  const [find, setFind] = useState('')
  const [sheet, setSheet] = useState(null) // { kind, doc }
  const fileRef = useRef()
  const upload = usePhotoUpload({ folderId }, folderId ? 'Folder' : 'Home')
  const sel = useSelection()
  const working = useAiButton()
  const hold = useHold(sel.toggle)

  const folders = useLiveQuery(() => db.folders.orderBy('name').toArray())
  const docs = useLiveQuery(async () => {
    const all = await db.docs.orderBy('updatedAt').reverse().toArray()
    return Promise.all(all.map(async (d) => {
      const pages = await pagesOf(d.id)
      return { ...d, count: pages.length, cover: pages[0]?.thumb, ai: pages.some((p) => p.ai), words: pages.map((p) => p.aiText || '').join(' ').toLowerCase() }
    }))
  })
  if (!docs || !folders) return null

  const close = () => setSheet(null)
  const folder = folders.find((f) => f.id === folderId)
  const word = find.trim().toLowerCase()
  const shown = docs.filter((d) => (!folder || d.folderId === folder.id) && (d.name.toLowerCase().includes(word) || d.words.includes(word)))
  const doc = sheet?.doc
  const chosen = shown.filter((d) => sel.ids.includes(d.id))
  const finish = () => { close(); if (sel.on) sel.stop() }

  const picker = (
    <input ref={fileRef} type="file" accept="image/*" multiple hidden
      onChange={(e) => { upload.start([...e.target.files]); e.target.value = '' }} />
  )
  const actions = (
    <div className="flex w-full max-w-sm flex-col gap-2.5">
      <Button icon="scan" className="h-12! text-[15px]!" onClick={() => go(`/camera${folder ? `?folder=${folder.id}` : ''}`)}>Scan a document</Button>
      <Button icon="image" look="plain" className="h-12! text-[15px]!" busy={upload.busy} onClick={() => fileRef.current.click()}>Upload a photo</Button>
    </div>
  )

  if (!docs.length && !folders.length) {
    return (
      <>
        <main className="flex min-h-dvh flex-col px-5 pt-6 pb-28">
          <h1 className="mx-auto w-full max-w-3xl text-[26px] leading-8 font-extrabold tracking-tight">My scans</h1>
          <div className="mt-4 empty:hidden"><News used={false} /></div>
          <div className="flex flex-1 flex-col items-center justify-center gap-5">
            <EmptyArt />
            <div className="flex flex-col gap-1 text-center">
              <h2 className="text-xl font-extrabold tracking-tight">No scans yet</h2>
              <p className="max-w-[19rem] text-[15px] leading-normal text-balance text-muted">Point your camera at a paper and the app finds the edges for you.</p>
            </div>
            {actions}
          </div>
        </main>
        {picker}
        <Notice onClose={upload.clear}>{upload.error}</Notice>
        <BottomNav on="/" />
      </>
    )
  }

  const chip = (on) => `h-11 shrink-0 rounded-[14px] border px-4 text-sm font-semibold ${on ? 'border-ink bg-ink text-ground' : 'border-line bg-surface'}`

  return (
    <>
      {sel.on && <SelectHeader over count={chosen.length} all={chosen.length === shown.length} onAll={() => sel.set(chosen.length === shown.length ? [] : shown.map((d) => d.id))} onClose={sel.stop} />}
      <main className="mx-auto flex max-w-3xl flex-col gap-4 px-5 pt-6 pb-32">
        {/* Nothing above the scans goes away while selecting, so they stay under the finger. */}
        <div inert={sel.on} className={`flex items-center justify-between ${sel.on ? 'invisible' : ''}`}>
          <h1 className="text-3xl font-extrabold tracking-tight">My scans</h1>
          <IconButton icon="image" label="Upload a photo" className="-mr-2" disabled={upload.busy} onClick={() => fileRef.current.click()} />
        </div>
        <News used />
        <label className="flex h-[50px] items-center gap-2.5 rounded-[14px] border border-line bg-surface px-3.5 focus-within:border-accent">
          <Icon name="search" size={20} className="text-muted" />
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search scans" placeholder="Search names or text inside"
            className="min-w-0 flex-1 bg-transparent text-base font-medium outline-none" />
        </label>
        <div inert={sel.on} className={`-mx-5 flex gap-2 overflow-x-auto px-5 py-1 [scrollbar-width:none] ${sel.on ? 'opacity-40' : ''}`}>
          <button type="button" aria-pressed={!folder} className={chip(!folder)} onClick={() => setParams({}, { replace: true })}>All</button>
          {folders.map((f) => (
            <button key={f.id} type="button" aria-pressed={folder?.id === f.id} className={chip(folder?.id === f.id)}
              onClick={() => setParams({ folder: f.id }, { replace: true })}>{f.name}</button>
          ))}
          <button type="button" className="flex h-11 shrink-0 items-center gap-1.5 rounded-[14px] border border-dashed border-edge px-3.5 text-sm font-semibold"
            onClick={() => setSheet({ kind: 'newFolder' })}><Icon name="plus" size={18} />Folder</button>
        </div>
        {folder && (
          <div className="flex items-center justify-between">
            <h2 className="min-w-0 truncate text-lg font-bold">{folder.name}</h2>
            <IconButton icon="dots" label="Folder options" className="-mr-3" onClick={() => setSheet({ kind: 'folder' })} />
          </div>
        )}

        {shown.length ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-3.5 gap-y-4">
            {shown.map((d) => (
              <li key={d.id} className="relative min-w-0">
                <Link to={`/doc/${d.id}`} {...hold(d.id)} onClick={(e) => { if (sel.on) { e.preventDefault(); sel.toggle(d.id) } }} aria-label={sel.on ? `${sel.ids.includes(d.id) ? 'Unselect' : 'Select'} ${d.name}` : undefined}
                  className="flex flex-col gap-2 select-none [-webkit-touch-callout:none]">
                  <span className={`relative block h-41 overflow-hidden rounded-[14px] bg-mat px-6 pt-4 ${sel.ids.includes(d.id) ? 'ring-4 ring-accent' : ''}`}>
                    {sel.on && <Mark on={sel.ids.includes(d.id)} />}
                    <BlobImage blob={d.cover} alt="" className="w-full shadow-[0_4px_14px_rgba(18,25,43,0.16)]" />
                    {d.ai && <AiTag className="absolute bottom-2 left-2" />}
                  </span>
                  <span className="flex flex-col gap-0.5 pr-9">
                    <strong className="truncate text-[15px] font-bold">{d.name}</strong>
                    <span className="truncate text-[13px] text-muted">{pagesText(d.count)}, {dayText(d.updatedAt)}</span>
                  </span>
                </Link>
                <IconButton icon="dots" label={`Options for ${d.name}`} className={`absolute -right-2.5 bottom-0 text-muted ${sel.on ? 'invisible' : ''}`} onClick={() => setSheet({ kind: 'doc', doc: d })} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-5 pt-14 text-center">
            <p className="text-base text-muted">{word ? `Nothing found for “${find.trim()}”.` : 'No scans here yet.'}</p>
            {!word && actions}
          </div>
        )}
        {working && !sel.on && <div className="h-12" />}
      </main>
      {!sel.on && <ToTop high={working} />}
      {!sel.on && <AiButton className="fixed bottom-[calc(94px+env(safe-area-inset-bottom))]" />}
      {picker}
      <Notice onClose={upload.clear}>{upload.error}</Notice>
      {sel.on ? (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface px-5 pt-3.5">
          <div className="mx-auto flex max-w-xl gap-2.5">
            <Button icon="folder" className="flex-1" disabled={!chosen.length} onClick={() => setSheet({ kind: 'move', docs: chosen })}>Move to folder</Button>
            <IconButton icon="trash" label="Delete selected scans" disabled={!chosen.length} className="size-14 bg-[#b42318] text-white" onClick={() => setSheet({ kind: 'delete', docs: chosen })} />
          </div>
        </div>
      ) : <BottomNav on="/" folderId={folder?.id} />}

      {sheet?.kind === 'newFolder' && (
        <NameSheet title="New folder" label="Folder name" action="Create folder" onClose={close}
          onSave={async (name) => { const id = await db.folders.add({ name }); close(); setParams({ folder: id }, { replace: true }) }} />
      )}
      {sheet?.kind === 'folder' && folder && (
        <Sheet title={folder.name} onClose={close}>
          <div>
            <MenuItem icon="pen" onClick={() => setSheet({ kind: 'renameFolder' })}>Rename folder</MenuItem>
            <MenuItem icon="trash" danger onClick={() => setSheet({ kind: 'deleteFolder' })}>Delete folder</MenuItem>
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'renameFolder' && folder && (
        <NameSheet title="Rename folder" label="Folder name" value={folder.name} onClose={close}
          onSave={async (name) => { await db.folders.update(folder.id, { name }); close() }} />
      )}
      {sheet?.kind === 'deleteFolder' && folder && (
        <ConfirmSheet title={`Delete “${folder.name}”?`} text="Only the folder is deleted. Its scans stay in All." action="Delete" onClose={close}
          onYes={async () => { await deleteFolder(folder.id); close(); setParams({}, { replace: true }) }} />
      )}
      {sheet?.kind === 'doc' && (
        <Sheet title={doc.name} onClose={close}>
          <div>
            {!sel.on && <MenuItem icon="select" onClick={() => { close(); sel.toggle(doc.id) }}>Select</MenuItem>}
            <MenuItem icon="pen" onClick={() => setSheet({ kind: 'rename', doc })}>Rename</MenuItem>
            <MenuItem icon="folder" onClick={() => setSheet({ kind: 'move', docs: [doc] })}>Move to folder</MenuItem>
            <MenuItem icon="trash" danger onClick={() => setSheet({ kind: 'delete', docs: [doc] })}>Delete</MenuItem>
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'rename' && (
        <NameSheet title="Rename scan" label="Name" value={doc.name} onClose={close}
          onSave={async (name) => { await updateDoc(doc.id, { name }); close() }} />
      )}
      {sheet?.kind === 'move' && (
        <Sheet title="Move to folder" onClose={close}>
          <div className="max-h-[50dvh] overflow-y-auto">
            {[{ id: 0, name: 'No folder' }, ...folders].map((f) => (
              <MenuItem key={f.id} icon={sheet.docs.every((d) => (d.folderId || 0) === f.id) ? 'check' : 'folder'}
                onClick={async () => { finish(); for (const d of sheet.docs) await updateDoc(d.id, { folderId: f.id }) }}>{f.name}</MenuItem>
            ))}
            {!folders.length && <p className="px-2 pt-2 text-sm text-muted">Tap “+ Folder” on the main screen to make one first.</p>}
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'delete' && (
        <ConfirmSheet title={sheet.docs.length > 1 ? `Delete ${sheet.docs.length} scans?` : 'Delete this scan?'}
          text={sheet.docs.length > 1 ? `All their pages (${sheet.docs.reduce((n, d) => n + d.count, 0)}) will be gone for good.` : `“${sheet.docs[0].name}” and its ${pagesText(sheet.docs[0].count)} will be gone for good.`} action="Delete" onClose={close}
          onYes={async () => { finish(); for (const d of sheet.docs) await deleteDoc(d.id) }} />
      )}
    </>
  )
}

function EmptyArt() {
  return (
    <svg aria-hidden="true" className="h-[min(150px,21dvh)] w-auto" viewBox="0 0 240 300">
      <path className="stroke-accent" fill="none" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"
        d="M10 44V18a8 8 0 0 1 8-8h26M196 10h26a8 8 0 0 1 8 8v26M230 256v26a8 8 0 0 1-8 8h-26M44 290H18a8 8 0 0 1-8-8v-26" />
      <g transform="rotate(-4 120 150)">
        <rect x="52" y="48" width="136" height="196" rx="4" fill="#fff" stroke="#DFE4EE" strokeWidth="2" />
        <path d="M72 76h64" stroke="#12192B" strokeWidth="8" />
        <rect x="66" y="108" width="108" height="18" fill="#FFE45C" />
        <path d="M72 100h92M72 117h96M72 134h84M72 151h92M72 168h50" stroke="#8790A5" strokeWidth="5" />
        <path d="M112 218c8-18 14-14 12-4s8 2 12-4 4 10 12 4 8-4 16-4" stroke="#2340E0" strokeWidth="4" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  )
}
