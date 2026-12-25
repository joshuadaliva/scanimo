import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { listModels } from '../ai/gemini'
import { makeBackup, restoreBackup } from '../backup'
import { db } from '../db'
import { canShare, saveFiles } from '../export'
import { PAPERS, getKey, getLastBackup, getModel, getModels, getPaper, keyWorks, setKey, setKeyWorks, setLastBackup, setModel, setModels, setPaper } from '../prefs'
import { BottomNav, Button, Icon, OFF, Select, Spinner } from '../components/ui'
import { getTheme, setTheme } from '../theme'

const Section = ({ title, children }) => (
  <section className="flex flex-col gap-2.5">
    <h2 className="text-[15px] font-bold text-muted">{title}</h2>
    {children}
  </section>
)

export default function Settings() {
  const go = useNavigate()
  const from = useSearchParams()[0].get('from') // the AI screen that sent the user here
  const [theme, pickTheme] = useState(getTheme)
  const [key, typeKey] = useState(getKey)
  const [show, setShow] = useState(false)
  const [model, pickModel] = useState(getModel)
  const [models, showModels] = useState(getModels)
  const [paper, pickPaper] = useState(getPaper)
  const [test, setTest] = useState(null) // { busy } | { ok, text }
  const ready = keyWorks()
  const saved = useLiveQuery(() => db.formats.count())

  async function check() {
    const tested = key.trim()
    setTest({ busy: true })
    try {
      const list = await listModels(tested)
      if (getKey() !== tested) return // the key was changed while Google was answering
      setKeyWorks(list.length > 0)
      if (!list.length) throw new Error('The key works, but it has no model that can read pages.')
      setModels(list)
      showModels(getModels())
      setTest(list.includes(model)
        ? { ok: true, text: `Key works. ${list.length} models are ready.` }
        : { ok: false, text: `Key works, but ${model} is not available for it. Pick another model.` })
    } catch (e) {
      if (getKey() !== tested) return
      setTest({ ok: false, text: e.name === 'TimeoutError' ? 'Google did not answer. Try again.' : e.message })
    }
  }

  return (
    <>
      <main className="mx-auto flex max-w-xl flex-col gap-6 px-5 pt-6 pb-32">
        <h1 className="text-3xl font-extrabold tracking-tight">Settings</h1>

        <Section title="AI scan">
          <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4">
            <div className="flex flex-col gap-2">
              <label htmlFor="key" className="text-[15px] font-bold">Gemini API key</label>
              <div className="flex h-12 items-center rounded-xl border border-edge focus-within:border-accent">
                <input id="key" type={show ? 'text' : 'password'} value={key} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Paste your key"
                  onChange={(e) => { typeKey(e.target.value); setKey(e.target.value); setTest(null) }}
                  className="h-full min-w-0 flex-1 bg-transparent px-3.5 text-base font-medium outline-none" />
                {key && <button type="button" onClick={() => setShow(!show)} className="h-11 px-3.5 text-sm font-bold text-accent">{show ? 'Hide' : 'Show'}</button>}
              </div>
              <p className="text-[13px] leading-normal text-muted">
                Saved on this phone only. Get a free key at{' '}
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-semibold text-accent underline">Google AI Studio</a>.
              </p>
            </div>
            <Button look="plain" busy={test?.busy} disabled={!key.trim()} onClick={check}>Test key and load models</Button>
            {test?.text ? <p role="status" className={`text-sm font-semibold ${test.ok ? '' : 'text-danger'}`}>{test.text}</p>
              : key.trim() && !test?.busy && <p className="text-sm text-muted">{ready ? 'This key works. Scan with AI is on.' : 'Not tested yet. Scan with AI is off until the key works.'}</p>}
            <Select label="Model" value={model} onChange={(v) => { pickModel(v); setModel(v) }}>
              {models.map((m) => <option key={m}>{m}</option>)}
            </Select>
            <Select label="Paper size" value={paper} onChange={(v) => { pickPaper(v); setPaper(v) }}>
              {Object.entries(PAPERS).map(([id, p]) => <option key={id} value={id}>{p.name} ({p.note})</option>)}
            </Select>
          </div>
          {from && <Button look="marker" icon="marker" className={ready ? '' : OFF} disabled={!ready} onClick={() => go(from, { replace: true })}>{from.startsWith('/doc/') ? 'Back to your scan' : 'Back to Scan with AI'}</Button>}
        </Section>

        <Section title="Templates">
          <button type="button" onClick={() => go('/templates')} className="flex min-h-16 w-full items-center gap-3.5 rounded-2xl border border-line bg-surface px-4 py-2.5 text-left">
            <span className="text-accent"><Icon name="tpl" /></span>
            <span className="flex flex-1 flex-col gap-0.5"><strong className="text-[15px]">My templates</strong><span className="text-[13px] text-muted">{saved ? `${plural(saved, 'format')} copied from your papers` : 'Formats you copy from a paper are kept here'}</span></span>
            <Icon name="next" size={18} className="text-muted" />
          </button>
        </Section>

        <Section title="Theme">
          <div className="flex gap-1 rounded-2xl border border-line bg-surface p-[5px]">
            {[['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']].map(([id, text]) => (
              <button key={id} type="button" aria-pressed={theme === id} onClick={() => { setTheme(id); pickTheme(id) }}
                className={`h-11 flex-1 rounded-[11px] text-sm ${theme === id ? 'bg-ink font-bold text-ground' : 'font-semibold'}`}>{text}</button>
            ))}
          </div>
          <p className="text-sm leading-normal text-muted">Auto follows your phone.</p>
        </Section>

        <Section title="Your files">
          <Files />
          <p className="text-sm leading-normal text-muted">Scans live in this browser. Clearing its data deletes them, so back up often. They only leave your phone when you use Scan with AI or share them.</p>
        </Section>
      </main>
      <BottomNav on="/settings" />
    </>
  )
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const size = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`)

function Files() {
  const picker = useRef()
  const count = useLiveQuery(() => db.docs.count())
  const formats = useLiveQuery(() => db.formats.count()) || 0
  const [used, setUsed] = useState(0)
  const [busy, setBusy] = useState('') // '' | 'backup' | 'restore'
  const [part, setPart] = useState(0)
  const [file, setFile] = useState(null)
  const [note, setNote] = useState(null) // { ok, text }
  const [last, setLast] = useState(getLastBackup)

  useEffect(() => { db.pages.toArray().then((all) => setUsed(all.reduce((n, p) => n + (p.original?.size || 0) + (p.result?.size || 0), 0))) }, [count, busy])

  async function backup() {
    setBusy('backup'); setNote(null); setPart(0)
    try { setFile(await makeBackup(setPart)) } catch (e) { setNote({ text: e.message }) }
    setBusy('')
  }
  const finish = () => { setLastBackup(); setLast(Date.now()); setFile(null); setNote({ ok: true, text: 'Backup made. Keep it somewhere safe, such as Google Drive.' }) }
  async function share() {
    try { await navigator.share({ files: [file], title: file.name }); finish() } catch (e) { if (e.name !== 'AbortError') setNote({ text: 'Sharing did not work. Use Save instead.' }) }
  }
  async function restore(f) {
    if (!f) return
    setBusy('restore'); setNote(null)
    try {
      const r = await restoreBackup(f)
      const said = [r.added && `${plural(r.added, 'scan')} restored`, r.updated && `${plural(r.updated, 'scan')} updated`, r.same && `${plural(r.same, 'scan')} already here`, r.templates && `${plural(r.templates, 'template')} restored`].filter(Boolean)
      setNote({ ok: true, text: said.length ? `${said.join(', ')}.` : 'This backup has no scans.' })
    } catch (e) {
      setNote({ text: e.name === 'QuotaExceededError' ? 'This phone is out of space, so the restore stopped. The scans restored so far are kept.' : e.message })
    }
    setBusy('')
  }
  const row = (id, icon, title, text, onClick, disabled) => (
    <button type="button" disabled={!!busy || disabled} onClick={onClick} className="flex min-h-16 w-full items-center gap-3.5 px-4 py-2.5 text-left disabled:opacity-55">
      <span className="text-accent">{busy === id ? <Spinner size={22} /> : <Icon name={icon} />}</span>
      <span className="flex flex-col gap-0.5"><strong className="text-[15px]">{title}</strong><span className="text-[13px] text-muted">{text}</span></span>
    </button>
  )

  return (
    <>
      <div className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {row('backup', 'down', 'Back up', busy === 'backup' ? `Packing ${Math.round(part * 100)}%` : count || formats ? `${[count && plural(count, 'scan'), formats && plural(formats, 'template')].filter(Boolean).join(' and ')}, about ${size(used)}, in one file` : 'No scans to back up yet', backup, !count && !formats)}
        {row('restore', 'up', 'Restore', busy === 'restore' ? 'Adding your scans' : 'Adds scans from a backup. Nothing here is deleted', () => picker.current.click())}
      </div>
      {file && (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
          <p className="text-[15px] font-bold break-words">{file.name} is ready, {size(file.size)}</p>
          <div className="flex gap-2.5">
            <Button icon="down" look={canShare([file]) ? 'plain' : 'primary'} className="flex-1" onClick={() => { saveFiles([file]); finish() }}>Save</Button>
            {canShare([file]) && <Button icon="share" className="flex-1" onClick={share}>Share</Button>}
          </div>
        </div>
      )}
      {note && <p role="status" className={`text-sm font-semibold ${note.ok ? '' : 'text-danger'}`}>{note.text}</p>}
      <p className="text-sm text-muted">Last backup: {last ? new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'never'}. Your Gemini key is not included.</p>
      <input ref={picker} type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden onChange={(e) => { restore(e.target.files[0]); e.target.value = '' }} />
    </>
  )
}
