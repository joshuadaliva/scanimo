import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { listModels } from '../ai/gemini'
import { PAPERS, getKey, getModel, getModels, getPaper, setKey, setModel, setModels, setPaper } from '../prefs'
import { BottomNav, Button, Select } from '../components/ui'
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

  async function check() {
    setTest({ busy: true })
    try {
      const list = await listModels(key.trim())
      if (!list.length) throw new Error('The key works, but it has no model that can read pages.')
      setModels(list)
      showModels(getModels())
      setTest(list.includes(model)
        ? { ok: true, text: `Key works. ${list.length} models are ready.` }
        : { ok: false, text: `Key works, but ${model} is not available for it. Pick another model.` })
    } catch (e) {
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
            {test?.text && <p role="status" className={`text-sm font-semibold ${test.ok ? '' : 'text-danger'}`}>{test.text}</p>}
            <Select label="Model" value={model} onChange={(v) => { pickModel(v); setModel(v) }}>
              {models.map((m) => <option key={m}>{m}</option>)}
            </Select>
            <Select label="Paper size" value={paper} onChange={(v) => { pickPaper(v); setPaper(v) }}>
              {Object.entries(PAPERS).map(([id, p]) => <option key={id} value={id}>{p.name} ({p.note})</option>)}
            </Select>
          </div>
          {from && <Button look="marker" icon="marker" disabled={!key.trim()} onClick={() => go(from, { replace: true })}>Back to Scan with AI</Button>}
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
          <p className="text-sm leading-normal text-muted">Scans live in this browser. They only leave your phone when you use Scan with AI or share them. Clearing the browser’s data deletes them, so export the ones you need to keep.</p>
        </Section>
      </main>
      <BottomNav on="/settings" />
    </>
  )
}
