import { useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, renameFormat } from '../db'
import { STARTERS, starter } from '../ai/formats'
import { PAPERS, getPaper, keyWorks } from '../prefs'
import { recall, remember } from '../bag'
import { FormatPicture } from '../components/Paper'
import { Button, ConfirmSheet, Heading, Icon, IconButton, KeyNotice, Marked, MenuItem, NameSheet, OFF, Select, Sheet, TopBar } from '../components/ui'

// With an id: pick a template for the pages of that scan. Without: the user's own templates.
export default function Templates() {
  const { id } = useParams()
  const [q] = useSearchParams()
  const go = useNavigate()
  const into = Number(q.get('into')) || 0 // a page that was already made: use its words again
  const pick = !!id
  const doc = useLiveQuery(async () => (pick ? (await db.docs.get(Number(id))) || null : null), [id])
  const formats = useLiveQuery(() => db.formats.orderBy('createdAt').reverse().toArray())
  const [on, setOn] = useState(q.get('pick') || '')
  const [paper, setPaper] = useState(getPaper)
  const [sheet, setSheet] = useState(null)
  const starters = useMemo(() => Object.keys(STARTERS).map((k) => starter(k, paper)), [paper])
  if (!formats || doc === undefined) return null
  if (pick && !doc) return <Navigate to="/" replace />

  const pages = q.get('pages') || ''
  const all = [...formats, ...(pick ? starters : [])]
  const chosen = all.find((f) => String(f.id) === on)
  const ready = keyWorks()
  const here = `/template/${id}?${new URLSearchParams({ ...(pages && { pages }), ...(into && { into }) })}`
  const close = () => setSheet(null)
  const use = () => go(`/fill?${new URLSearchParams({ format: chosen.id, paper: chosen.paper, doc: id, ...(pages && { pages }), ...(into && { into }) })}`)

  const card = (f) => {
    const picked = String(f.id) === on
    return (
      <li key={f.id} className="relative">
        <button type="button" aria-pressed={pick ? picked : undefined} onClick={() => (pick ? setOn(String(f.id)) : go(`/write/${f.id}`))}
          className={`flex h-52 w-full flex-col items-center justify-center gap-2.5 rounded-2xl px-3 ${picked ? 'bg-tint ring-2 ring-accent' : 'bg-surface ring-1 ring-line'}`}>
          <span className="flex h-38 w-full items-center justify-center overflow-hidden"><FormatPicture format={f} /></span>
          <strong className="max-w-full truncate text-[15px]">{f.name}</strong>
        </button>
        {!f.starter && <IconButton icon="dots" label={`Options for ${f.name}`} className="absolute top-1 right-1 text-muted" onClick={() => setSheet({ kind: 'menu', f })} />}
      </li>
    )
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar title={pick ? doc.name : 'My templates'} onBack={() => (pick ? go(-1) : go('/settings'))} />
      <main className={`mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pt-3 ${pick ? 'pb-6' : 'pb-10'}`}>
        {pick
          ? <Heading text="AI puts your words in the right places.">Pick a <Marked>template</Marked></Heading>
          : <Heading text={formats.length ? 'Tap one to use it for your own text.' : undefined}>Your saved <Marked>formats</Marked></Heading>}
        {!pick && !formats.length && <p className="text-[15px] leading-normal text-muted">Nothing here yet. Scan a paper you like, tap Scan with AI, then Copy its format.</p>}
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
          {pick && (
            <li>
              <button type="button" onClick={() => setSheet({ kind: 'own' })} className="flex h-52 w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-edge text-[15px] font-bold">
                <Icon name="scan" size={28} />Scan your own
              </button>
            </li>
          )}
          {all.map(card)}
        </ul>
        {pick && (
          <>
            {(!chosen || chosen.starter) && (
              <Select label="Paper size" value={paper} onChange={setPaper}>
                {Object.entries(PAPERS).map(([k, p]) => <option key={k} value={k}>{p.name} ({p.note})</option>)}
              </Select>
            )}
            <div className="flex items-start gap-3 text-muted"><Icon name="lock" /><p className="text-sm leading-normal">{into ? 'Your words are' : 'Your page is'} sent to Google Gemini. Do not use it for IDs and private papers.</p></div>
          </>
        )}
      </main>
      {pick && (
        <div className="safe-bottom sticky bottom-0 bg-ground px-5 pt-3">
          <div className="mx-auto flex max-w-xl flex-col gap-3">
            {!ready && <KeyNotice from={here} />}
            <Button look="marker" icon="marker" className={ready && chosen ? '' : OFF} disabled={!ready || !chosen} onClick={use}><span className="block max-w-[70vw] truncate sm:max-w-sm">{chosen ? `Use ${chosen.name}` : 'Pick a template'}</span></Button>
          </div>
        </div>
      )}

      {sheet?.kind === 'own' && (
        <Sheet title="Scan your own template" onClose={close}>
          <p className="text-base leading-normal text-muted">Scan a paper with the look you want. Then tap Scan with AI and Copy its format. After you save it, you come back here with your writing.</p>
          <Button icon="scan" onClick={() => { remember('waiting-note', { path: here, at: Date.now() }); go('/camera') }}>Scan a sample</Button>
        </Sheet>
      )}
      {sheet?.kind === 'menu' && (
        <Sheet title={sheet.f.name} onClose={close}>
          <div>
            <MenuItem icon="file" onClick={() => go(`/write/${sheet.f.id}`)}>Use it for typed text</MenuItem>
            <MenuItem icon="pen" onClick={() => setSheet({ ...sheet, kind: 'rename' })}>Rename</MenuItem>
            <MenuItem icon="trash" danger onClick={() => setSheet({ ...sheet, kind: 'delete' })}>Delete</MenuItem>
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'rename' && <NameSheet title="Rename template" label="Name" value={sheet.f.name} onClose={close} onSave={async (name) => { await renameFormat(sheet.f.id, name); close() }} />}
      {sheet?.kind === 'delete' && (
        <ConfirmSheet title={`Delete “${sheet.f.name}”?`} text="Pages you already made with it stay." action="Delete" onClose={close}
          onYes={async () => { await db.formats.delete(sheet.f.id); if (on === String(sheet.f.id)) setOn(''); close() }} />
      )}
    </div>
  )
}

// The note that was waiting while the user scanned a template of their own.
export function waitingNote() {
  const w = recall('waiting-note')
  return w && Date.now() - w.at < 60 * 60 * 1000 ? w.path : ''
}
