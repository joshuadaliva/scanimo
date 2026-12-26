import { useEffect, useReducer, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { listModels } from '../ai/gemini'
import { makeBackup, restoreBackup } from '../backup'
import { db, nextName } from '../db'
import { canShare, saveFiles } from '../export'
import { FILTERS } from '../look'
import * as prefs from '../prefs'
import { BottomNav, Button, Icon, Sheet, Spinner } from '../components/ui'
import { getTheme, setTheme } from '../theme'
import { summary, useJob } from '../ai/job'
import { builtAt, openNews, timeText, versionName } from '../updates'

const { PAPERS } = prefs
const LISTS = {
  quality: {
    title: 'Scan quality', note: 'Applies to new scans.', ...prefs.qualityPref,
    options: [['small', 'Small file', 'Easiest to send, less detail'], ['balanced', 'Balanced', 'Clear text at a normal file size'], ['best', 'Best', 'Most detail, largest files']],
  },
  export: {
    title: 'Default export', note: 'You can still pick another format when you export.', ...prefs.exportPref,
    options: [['pdf', 'PDF', 'Best for sending and printing'], ['docx', 'Word', 'Text you can edit. Needs Scan with AI first'], ['jpg', 'Image', 'One JPG picture for each page']],
  },
  theme: { title: 'Theme', get: getTheme, set: setTheme, options: [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto', 'Follows your phone']] },
}
const label = (list) => list.options.find((o) => o[0] === list.get())[1]
const paperName = (id) => PAPERS[id].full || PAPERS[id].name

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`)
function dayText(t) {
  if (!t) return 'Never'
  const d = new Date(t)
  return d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

const Group = ({ title, children }) => (
  <section>
    <h2 className="mx-1 mt-7 mb-2.5 text-[15px] font-bold text-muted">{title}</h2>
    <div className="overflow-hidden rounded-[18px] border border-line bg-surface">{children}</div>
  </section>
)
// A row opens something when it has onClick. Without it, it only tells.
function Row({ icon, name, value, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag {...(onClick && { type: 'button', onClick })}
      className="relative flex min-h-15 w-full items-center gap-3.5 px-4 py-2.5 text-left before:absolute before:top-0 before:right-0 before:left-[54px] before:border-t before:border-line first:before:hidden focus-visible:rounded-[18px] focus-visible:-outline-offset-4 [button&]:active:bg-ground">
      <Icon name={icon} size={24} width={1.8} className="text-muted" />
      <span className="shrink-0 font-semibold">{name}</span>
      <span className="min-w-0 flex-1 truncate text-right text-[15px] text-muted">{value}</span>
      {onClick && <Icon name="after" size={18} width={1.8} className="text-edge" />}
    </Tag>
  )
}
const Option = ({ on, title, text, before, onClick }) => (
  <button type="button" aria-pressed={on} onClick={onClick}
    className={`flex min-h-15 w-full items-center gap-3.5 rounded-[14px] border-[1.5px] px-3 py-2.5 text-left ${on ? 'border-accent bg-tint' : 'border-transparent'}`}>
    {before}
    <span className="min-w-0 flex-1"><strong className="block font-semibold break-words">{title}</strong>{text && <span className="block text-sm text-muted">{text}</span>}</span>
    <Icon name="check" size={24} className={on ? 'text-accent' : 'invisible'} />
  </button>
)
const Note = ({ children }) => <p className="-mt-2 text-[15px] leading-normal text-muted">{children}</p>
const TONES = { good: ['bg-goodsoft text-good', 'check'], bad: ['bg-dangersoft text-danger', 'alert'], plain: ['bg-ground text-muted', 'info'] }
const State = ({ tone = 'plain', children }) => (
  <p role="status" className={`flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 text-[15px] leading-snug font-semibold ${TONES[tone][0]}`}>
    <Icon name={TONES[tone][1]} size={21} /><span className="min-w-0 break-words">{children}</span>
  </p>
)
// A small drawing of a page with each filter.
function FilterArt({ id }) {
  const [table, paper, words, red] = {
    original: ['#cdbfa6', '#eee4d1', '#6d6558', '#8a5f55'], magic: ['#dfe6f5', '#ffffff', '#1c2740', '#d23b3b'],
    gray: ['#d5d5d5', '#f7f7f7', '#3d3d3d', '#7a7a7a'], bw: ['#dcdcdc', '#ffffff', '#000000', '#000000'],
  }[id]
  return (
    <svg aria-hidden="true" viewBox="0 0 90 112" className="w-full rounded-[9px]">
      <path fill={table} d="M0 0h90v112H0z" /><path fill={paper} d="M11 10h68v92H11z" />
      {id === 'original' && <path d="M79 10v92H34z" fill="#b8a78a" opacity=".35" />}
      <path fill={red} d="M20 21h32v6H20zM71 88a7 7 0 1 1-14 0 7 7 0 0 1 14 0" />
      <path fill={words} d="M20 36h50v3H20zM20 45h46v3H20zM20 54h50v3H20zM20 63h42v3H20zM20 72h28v3H20z" />
    </svg>
  )
}

const CARD = {
  ok: ['bg-goodsoft text-good', 'check', 'AI scan is on'],
  bad: ['bg-dangersoft text-danger', 'alert', 'AI scan is off', 'Your API key didn’t work. Tap to fix it.'],
  none: ['bg-tint text-accent', 'spark', 'Set up AI scan', 'Add a free Gemini key to rebuild pages as editable text.'],
  untested: ['bg-tint text-accent', 'spark', 'Finish setting up AI scan', 'Test your key to turn it on.'],
}

export default function Settings() {
  const job = useJob()
  const reading = summary(job).active // the key is locked meanwhile, or the scan would stop halfway
  const go = useNavigate()
  const from = useSearchParams()[0].get('from') // the AI screen that sent the user here
  const [sheet, setSheet] = useState(from ? 'ai' : '')
  const [toast, setToast] = useState('')
  const changed = useReducer((n) => n + 1, 0)[1] // the settings themselves live in prefs
  const files = useFiles((text) => { if (!shown.current) setToast(text) })
  const shown = useRef('')
  shown.current = sheet

  const name = useLiveQuery(() => nextName(), [prefs.getPrefix(), prefs.namePref.get()], '')
  const used = useLiveQuery(async () => {
    let bytes = 0
    await db.pages.each((p) => { bytes += (p.original?.size || 0) + (p.result?.size || 0) + (p.thumb?.size || 0) + (p.ai?.scan?.size || 0) })
    return { count: await db.docs.count(), bytes }
  })
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(t)
  }, [toast])

  const close = () => setSheet('')
  // The tick moves first, then the sheet closes.
  const pick = (setter) => (v) => { setter(v); changed(); setTimeout(close, 160) }
  const state = prefs.keyState()
  const [look, icon, title, text] = reading ? ['bg-marker text-[#12192b]', 'lock', 'AI is reading your pages', 'You can change your key when it is done.'] : CARD[state]
  const back = from && state === 'ok' && (
    <Button look="marker" icon="marker" onClick={() => go(from, { replace: true })}>{from.startsWith('/doc/') ? 'Back to your scan' : 'Back to Scan with AI'}</Button>
  )
  const list = LISTS[sheet]

  return (
    <>
      <main className="mx-auto max-w-xl px-5 pt-7 pb-36">
        <h1 className="mb-5 text-[32px] leading-tight font-extrabold tracking-tight">Settings</h1>
        <button type="button" onClick={() => setSheet('ai')} className="flex w-full items-center gap-3.5 rounded-[18px] border border-line bg-surface px-4 py-4.5 text-left active:bg-ground">
          <span className={`flex size-11.5 shrink-0 items-center justify-center rounded-[14px] ${look}`}><Icon name={icon} size={24} /></span>
          <span className="min-w-0 flex-1"><strong className="block text-lg leading-snug font-bold">{title}</strong><span className="block text-sm break-words text-muted">{text || prefs.getModel()}</span></span>
          <Icon name="after" size={18} width={1.8} className="text-edge" />
        </button>
        {back && <div className="mt-3 flex flex-col">{back}</div>}

        <Group title="Scanning">
          <Row icon="paper" name="Paper size" value={paperName(prefs.getPaper())} onClick={() => setSheet('paper')} />
          <Row icon="filter" name="Default filter" value={FILTERS.find((f) => f[0] === prefs.filterPref.get())[1]} onClick={() => setSheet('filter')} />
          <Row icon="quality" name="Scan quality" value={label(LISTS.quality)} onClick={() => setSheet('quality')} />
        </Group>
        <Group title="Export">
          <Row icon="share" name="Default export" value={label(LISTS.export)} onClick={() => setSheet('export')} />
          <Row icon="name" name="File name" value={name.replace(/ \(\d+\)$/, '')} onClick={() => setSheet('name')} />
        </Group>
        <Group title="Backup and storage">
          <Row icon="disk" name="Storage used" value={!used ? '' : used.count ? `${plural(used.count, 'scan')}, ${size(used.bytes)}` : 'No scans yet'} />
          <Row icon="down" name="Back up scans" value={files.busy === 'backup' ? `Packing ${Math.round(files.part * 100)}%` : dayText(files.last)} onClick={() => { setSheet('backup'); files.backup() }} />
          <Row icon="left" name="Restore a backup" value={files.busy === 'restore' ? 'Restoring' : ''} onClick={() => { files.clear(); setSheet('restore') }} />
        </Group>
        <Group title="App">
          <Row icon="moon" name="Theme" value={label(LISTS.theme)} onClick={() => setSheet('theme')} />
          <Row icon="info" name="Version" value={`${versionName} · ${timeText(builtAt)}`} onClick={() => { openNews(); go('/') }} />
          <Row icon="shield" name="Privacy & Terms" value="" onClick={() => go('/privacy')} />
        </Group>
      </main>
      <div role="status" className={`pointer-events-none fixed inset-x-5 bottom-[calc(122px+env(safe-area-inset-bottom))] z-20 mx-auto w-max max-w-[calc(100%-40px)] rounded-[14px] bg-ink px-4.5 py-3 text-[15px] font-semibold text-ground transition-opacity ${toast ? '' : 'opacity-0'}`}>{toast}</div>
      <BottomNav on="/settings" />

      {reading && ['ai', 'remove'].includes(sheet) && (
        <Sheet title="Your key is in use" onClose={close}>
          <Note>AI is still reading your pages. Changing or removing the key now would stop it halfway.</Note>
          <Button onClick={() => go(`/ai/${job.items[0].docId}/run`)}>See progress</Button>
        </Sheet>
      )}
      {sheet === 'ai' && !reading && <AiSheet onChange={changed} onClose={close} onRemove={() => setSheet('remove')} back={back} />}
      {sheet === 'remove' && !reading && (
        <Sheet key="remove" title="Remove API key?" onClose={close}>
          <Note>AI scan will turn off. Your scans stay on this phone, and normal scanning still works.</Note>
          <div className="flex flex-col gap-2.5">
            <Button look="danger" onClick={() => { prefs.setKey(''); close(); setToast('API key removed') }}>Remove key</Button>
            <Button look="plain" onClick={() => setSheet('ai')}>Keep key</Button>
          </div>
        </Sheet>
      )}
      {sheet === 'paper' && (
        <Sheet title="Paper size" onClose={close}>
          <Note>Used first when you scan with AI. You can still change it there.</Note>
          <div className="flex flex-col gap-1.5">
            {Object.entries(PAPERS).map(([id, p]) => (
              <Option key={id} on={id === prefs.getPaper()} title={paperName(id)} text={`${p.note} ${p.unit}`} onClick={() => pick(prefs.setPaper)(id)}
                before={<span className="flex h-11 w-10 shrink-0 items-end justify-center"><span className="rounded-[3px] border-[1.8px] border-muted" style={{ width: p.w / 24.4, height: p.h / 24.4 }} /></span>} />
            ))}
          </div>
        </Sheet>
      )}
      {sheet === 'filter' && (
        <Sheet title="Default filter" onClose={close}>
          <Note>Applies to new scans. You can change it on any page.</Note>
          <div className="grid grid-cols-4 gap-2">
            {FILTERS.map(([id, text]) => {
              const on = id === prefs.filterPref.get()
              return (
                <button key={id} type="button" aria-pressed={on} onClick={() => pick(prefs.filterPref.set)(id)}
                  className={`flex min-w-0 flex-col items-center gap-2 rounded-2xl border-[1.5px] px-1.5 pt-1.5 pb-2.5 text-center text-[13px] leading-tight font-semibold ${on ? 'border-accent bg-tint text-accent' : 'border-line'}`}><FilterArt id={id} />{text}</button>
              )
            })}
          </div>
        </Sheet>
      )}
      {list && (
        <Sheet key={sheet} title={list.title} onClose={close}>
          {list.note && <Note>{list.note}</Note>}
          <div className="flex flex-col gap-1.5">
            {list.options.map(([id, title, text]) => <Option key={id} on={id === list.get()} title={title} text={text} onClick={() => pick(list.set)(id)} />)}
          </div>
        </Sheet>
      )}
      {sheet === 'name' && <NameSheet onChange={changed} onClose={close} />}
      {sheet === 'backup' && <BackupSheet files={files} count={used?.count} onClose={close} />}
      {sheet === 'restore' && <RestoreSheet files={files} onClose={close} />}
    </>
  )
}

function AiSheet({ onChange, onClose, onRemove, back }) {
  const input = useRef()
  const [key, typeKey] = useState(prefs.getKey)
  const [show, setShow] = useState(false)
  const [test, setTest] = useState(null) // { busy } | { tone, text }
  const state = prefs.keyState()
  const model = prefs.getModel()

  async function check() {
    const tested = key.trim()
    if (!tested) return input.current.focus()
    setTest({ busy: true })
    try {
      const list = await listModels(tested)
      if (prefs.getKey() !== tested) return // the key was changed while Google was answering
      prefs.setKeyWorks(list.length > 0)
      if (!list.length) setTest({ tone: 'bad', text: 'Google accepted this key, but it has no model that can read pages.' })
      else {
        prefs.setModels(list)
        setTest(list.includes(model) ? null : { tone: 'bad', text: `This key works, but ${model} is not available for it. Pick another model.` })
      }
    } catch (e) {
      if (prefs.getKey() !== tested) return
      // A refused key gets the usual text. Anything else, such as no internet, says nothing about the key.
      setTest(prefs.keyState() === 'bad' ? null : { tone: 'bad', text: e.name === 'TimeoutError' ? 'Google did not answer. Try again.' : e.message })
    }
    onChange()
  }
  const [tone, said] = test?.busy ? ['plain', 'Testing your key…'] : test ? [test.tone, test.text] : {
    ok: ['good', 'This key works. AI scan is on.'],
    bad: ['bad', 'This key didn’t work. Check that you copied all of it, then test again.'],
    none: ['plain', 'No key yet. Paste one above, then test it.'],
    untested: ['plain', 'Not tested yet.'],
  }[state]

  return (
    <Sheet title="AI scan" onClose={onClose}>
      <div className="flex flex-col gap-2">
        <label htmlFor="key" className="text-[15px] font-bold">Gemini API key</label>
        <div className="flex items-center rounded-[14px] border-[1.5px] border-edge focus-within:border-accent">
          <input id="key" ref={input} type={show ? 'text' : 'password'} value={key} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Paste your key"
            onChange={(e) => { typeKey(e.target.value); prefs.setKey(e.target.value); setTest(null); onChange() }}
            className="h-13 min-w-0 flex-1 bg-transparent px-3.5 text-base font-medium outline-none" />
          {key && <button type="button" onClick={() => setShow(!show)} className="h-13 px-4 font-bold text-accent">{show ? 'Hide' : 'Show'}</button>}
        </div>
        <p className="text-sm leading-normal text-muted">
          Saved on this phone only. Get a free key at{' '}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-semibold text-accent underline">Google AI Studio</a>.
        </p>
      </div>
      <Button busy={test?.busy} onClick={check}>Test key</Button>
      <State tone={tone}>{said}</State>
      {back}
      {state === 'ok' && !test?.busy && (
        <div role="group" aria-label="Model" className="flex flex-col gap-1.5">
          <h3 className="mt-1 text-[15px] font-bold">Model</h3>
          {prefs.getModels().map((m) => <Option key={m} on={m === model} title={m} onClick={() => { prefs.setModel(m); setTest(null); onChange() }} />)}
        </div>
      )}
      {state !== 'none' && <button type="button" onClick={onRemove} className="h-13 font-bold text-danger">Remove API key</button>}
    </Sheet>
  )
}

function NameSheet({ onChange, onClose }) {
  const [prefix, setPrefix] = useState(prefs.getPrefix)
  const now = prefs.namePref.get()
  const names = useLiveQuery(() => Promise.all(['date', 'time', 'number'].map((s) => nextName(s))), [prefs.getPrefix()], [])
  return (
    <Sheet title="File name" onClose={onClose}>
      <Note>New scans get this name. You can rename any scan.</Note>
      <label className="flex flex-col gap-2 text-[15px] font-bold">
        Starts with
        <input value={prefix} maxLength={30} placeholder="Leave empty for none" onChange={(e) => { setPrefix(e.target.value); prefs.setPrefix(e.target.value); onChange() }}
          className="h-13 w-full rounded-[14px] border-[1.5px] border-edge bg-transparent px-3.5 text-base font-medium" />
      </label>
      <div role="group" aria-label="Ends with" className="flex flex-col gap-1.5">
        <h3 className="text-[15px] font-bold">Ends with</h3>
        {[['date', 'Date'], ['time', 'Date and time'], ['number', 'Number']].map(([id, title], i) => (
          <Option key={id} on={id === now} title={title} text={names[i] || '\u00a0'} onClick={() => { prefs.namePref.set(id); onChange() }} />
        ))}
      </div>
      <Button onClick={onClose}>Done</Button>
    </Sheet>
  )
}

// Backup and restore go on when their sheet is closed. say = tells the result when no sheet is open.
function useFiles(say) {
  const [busy, setBusy] = useState('') // '' | 'backup' | 'restore'
  const [part, setPart] = useState(0)
  const [file, setFile] = useState(null)
  const [note, setNote] = useState(null) // { tone, text }
  const [last, setLast] = useState(prefs.getLastBackup)
  const tell = (tone, text) => { setNote({ tone, text }); say(text) }

  async function backup() {
    if (busy) return
    setNote(null); setFile(null); setPart(0)
    if (!(await db.docs.count())) return
    setBusy('backup')
    try { setFile(await makeBackup(setPart)); say('Your backup is ready to save') } catch (e) { tell('bad', e.message) }
    setBusy('')
  }
  const finish = () => { prefs.setLastBackup(); setLast(Date.now()); setFile(null); setNote({ tone: 'good', text: 'Backup made. Keep it somewhere safe, such as Google Drive.' }) }
  const save = () => { saveFiles([file]); finish() }
  async function share() {
    try { await navigator.share({ files: [file], title: file.name }); finish() } catch (e) { if (e.name !== 'AbortError') setNote({ tone: 'bad', text: 'Sharing did not work. Use Save instead.' }) }
  }
  async function restore(f) {
    if (!f || busy) return
    setBusy('restore'); setNote(null)
    try {
      const r = await restoreBackup(f)
      const said = [r.added && `${plural(r.added, 'scan')} restored`, r.updated && `${plural(r.updated, 'scan')} updated`, r.same && `${plural(r.same, 'scan')} already here`].filter(Boolean)
      tell('good', said.length ? `${said.join(', ')}.` : 'This backup has no scans.')
    } catch (e) {
      tell('bad', e.name === 'QuotaExceededError' ? 'This phone is out of space, so the restore stopped. The scans restored so far are kept.' : e.message)
    }
    setBusy('')
  }
  return { busy, part, file, note, last, backup, save, share, restore, clear: () => { if (!busy) setNote(null) } }
}

function BackupSheet({ files, count, onClose }) {
  const { busy, part, file, note } = files
  return (
    <Sheet title="Back up scans" onClose={onClose}>
      <Note>Scans live in this browser, and clearing its data deletes them. A backup keeps all of them in one file. Your Gemini key is not included.</Note>
      {busy === 'restore' ? <State>A restore is still running. Try again when it is done.</State>
        : busy ? (
          <div className="flex items-center gap-3 rounded-[14px] bg-ground px-3.5 py-3 text-[15px] font-semibold text-muted"><Spinner size={21} />Packing {Math.round(part * 100)}%</div>
        ) : !count && !note && !file ? <State>No scans to back up yet.</State> : null}
      {file && !busy && (
        <>
          <p className="text-[15px] font-bold break-words">{file.name} is ready, {size(file.size)}</p>
          <div className="flex gap-2.5">
            <Button icon="down" look={canShare([file]) ? 'plain' : 'primary'} className="flex-1" onClick={files.save}>Save</Button>
            {canShare([file]) && <Button icon="share" className="flex-1" onClick={files.share}>Share</Button>}
          </div>
        </>
      )}
      {note && !busy && <State tone={note.tone}>{note.text}</State>}
      {!file && <Button look="plain" onClick={onClose}>{busy ? 'Close' : 'Done'}</Button>}
    </Sheet>
  )
}

function RestoreSheet({ files, onClose }) {
  const picker = useRef()
  const { busy, note } = files
  return (
    <Sheet title="Restore a backup" onClose={onClose}>
      <Note>Choose a Scanimo backup file. Its scans are added to the ones already on this phone.</Note>
      {busy && <State>{busy === 'backup' ? 'A backup is still being made. Try again when it is done.' : 'Adding your scans…'}</State>}
      {note && !busy && <State tone={note.tone}>{note.text}</State>}
      <div className="flex flex-col gap-2.5">
        {note?.tone !== 'good' && <Button busy={busy === 'restore'} disabled={!!busy} onClick={() => picker.current.click()}>Choose backup file</Button>}
        <Button look="plain" onClick={onClose}>{note?.tone === 'good' ? 'Done' : busy ? 'Close' : 'Cancel'}</Button>
      </div>
      <input ref={picker} type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden onChange={(e) => { files.restore(e.target.files[0]); e.target.value = '' }} />
    </Sheet>
  )
}
