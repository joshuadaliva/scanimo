import { Link, useNavigate } from 'react-router-dom'
import { cancel, summary, useJob } from '../ai/job'
import { skipNote } from '../ai/skipped'
import { Icon, IconButton, Spinner } from './ui'

// Shows how the AI scan is doing while another screen is open.
export default function AiBanner() {
  const job = useJob()
  const go = useNavigate()
  const s = summary(job)
  if (!s.total) return null
  const pages = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`
  const run = `/ai/${job.items[0].docId}/run`
  const look = 'flex min-h-13 min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-left text-[15px] font-bold'
  let body
  if (s.failed.length && !s.active) body = <Link to={run} className={look}><Icon name="alert" />{pages(s.failed.length)} could not be read. See why</Link>
  else if (s.finished) {
    const note = skipNote(job.items)
    body = s.done.length
      ? <button type="button" className={look} onClick={() => { const first = s.done[0].id; cancel(); go(`/compare/${first}`, { state: { note } }) }}><Icon name="check" />{pages(s.done.length)} ready. Check {s.done.length === 1 ? 'it' : 'them'}</button>
      : <p className={look}><Icon name="alert" />{note}</p>
  } else {
    body = <Link to={run} className={look}><Spinner size={22} /><span className="min-w-0 flex-1">Scanning with AI: {s.total - s.open.length} of {s.total} done</span><Icon name="after" size={18} className="mr-4" /></Link>
  }
  return (
    <div role="status" className="flex items-center rounded-2xl bg-marker text-[#12192b]">
      {body}
      {s.finished && <IconButton icon="x" label="Dismiss" onClick={cancel} />}
    </div>
  )
}
