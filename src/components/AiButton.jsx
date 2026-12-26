import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { cancel, summary, useJob } from '../ai/job'
import { skipNote } from '../ai/skipped'
import { Icon, Notice } from './ui'

const LOOK = { busy: 'bg-marker text-[#12192b]', ready: 'bg-pen text-white', problem: 'bg-[#b42318] text-white' }

// A round button that shows how the AI scan is doing while another screen is open. It floats above the bottom bar.
export default function AiButton({ className }) {
  const job = useJob()
  const go = useNavigate()
  const [note, setNote] = useState('')
  const s = summary(job)
  const pages = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`
  const run = () => go(`/ai/${job.items[0].docId}/run`)
  let look, label, tap
  if (s.failed.length && !s.active) [look, label, tap] = ['problem', `${pages(s.failed.length)} could not be read. See why`, run]
  else if (s.finished && s.done.length) {
    [look, label] = ['ready', `${pages(s.done.length)} ready. Check ${s.done.length === 1 ? 'it' : 'them'}`]
    tap = () => { const first = s.done[0].id, more = skipNote(job.items); cancel(); go(`/compare/${first}`, { state: { note: more } }) }
  } else if (s.finished) [look, label, tap] = ['problem', 'No text was found. See why', () => { setNote(skipNote(job.items)); cancel() }]
  else if (s.total) [look, label, tap] = ['busy', `Scanning with AI: ${s.total - s.open.length} of ${s.total} done`, run]
  return (
    <>
      <span role="status" className="sr-only">{label}</span>
      {look && (
        <button key={look} type="button" aria-label={label} title={label} onClick={tap} className={`float right-4 z-10 flex size-15.5 items-center justify-center rounded-full shadow-[0_6px_18px_rgba(18,25,43,0.28)] ${LOOK[look]} ${className}`}>
          {look === 'busy' ? (
            <>
              <svg aria-hidden="true" viewBox="0 0 62 62" className="absolute inset-0 animate-spin" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round"><circle cx="31" cy="31" r="26" opacity=".16" /><path d="M31 5a26 26 0 0 1 24 16" /></svg>
              <span className={`font-extrabold ${s.total > 9 ? 'text-xs' : 'text-[15px]'}`}>{s.total - s.open.length}/{s.total}</span>
            </>
          ) : <Icon name={look === 'ready' ? 'check' : 'bang'} size={30} width={3} />}
        </button>
      )}
      <Notice onClose={() => setNote('')}>{note}</Notice>
    </>
  )
}
// Room at the end of the page, so nothing stays under the button.
export const useAiButton = () => useJob().items.length > 0
