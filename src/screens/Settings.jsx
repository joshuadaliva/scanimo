import { useState } from 'react'
import { BottomNav } from '../components/ui'
import { getTheme, setTheme } from '../theme'

export default function Settings() {
  const [theme, pick] = useState(getTheme)
  return (
    <>
      <main className="mx-auto flex max-w-xl flex-col gap-6 px-5 pt-6 pb-32">
        <h1 className="text-3xl font-extrabold tracking-tight">Settings</h1>
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[15px] font-bold text-muted">Theme</h2>
          <div className="flex gap-1 rounded-2xl border border-line bg-surface p-[5px]">
            {[['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']].map(([id, text]) => (
              <button key={id} type="button" aria-pressed={theme === id} onClick={() => { setTheme(id); pick(id) }}
                className={`h-11 flex-1 rounded-[11px] text-sm ${theme === id ? 'bg-ink font-bold text-ground' : 'font-semibold'}`}>{text}</button>
            ))}
          </div>
          <p className="text-sm leading-normal text-muted">Auto follows your phone.</p>
        </section>
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[15px] font-bold text-muted">Your files</h2>
          <p className="text-sm leading-normal text-muted">Scans live in this browser and are never uploaded. Clearing its data deletes them, so export the ones you need to keep.</p>
        </section>
      </main>
      <BottomNav on="/settings" />
    </>
  )
}
