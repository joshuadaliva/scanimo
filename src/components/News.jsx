import { summary, useJob } from '../ai/job'
import { builtAt, closeNews, RELEASE, timeText, useNews, useUpdate, versionName } from '../updates'
import { IconButton } from './ui'

// At the top of My scans: a newer version is ready, or what changed in this one.
export default function News({ used }) {
  const ready = useUpdate()
  const news = useNews(used)
  const working = summary(useJob()).active // an update would stop the AI scan
  if (ready && !working) {
    return (
      <div role="status" className="mx-auto flex w-full max-w-3xl items-center gap-2.5 rounded-[14px] bg-pen py-2 pr-2 pl-4 text-[15px] font-bold text-white">
        <span className="min-w-0 flex-1">A new version is ready</span>
        <button type="button" onClick={() => location.reload()} className="h-11 shrink-0 rounded-[10px] bg-white px-4 text-sm font-extrabold text-pen">Update</button>
      </div>
    )
  }
  if (!news) return null
  return (
    <section aria-label="What is new" className="relative mx-auto w-full max-w-3xl rounded-[18px] border border-line bg-surface px-4 py-3.5">
      <h2 className="flex items-center gap-2 pr-10 text-base font-bold"><span className="rounded-lg bg-goodsoft px-2 py-1 text-xs font-extrabold text-good">Updated</span>Version {versionName}</h2>
      <p className="mt-1 mb-2 text-[13px] text-muted">{timeText(builtAt)}</p>
      <ul className="list-disc pl-4.5 text-sm leading-normal">{RELEASE.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      <IconButton icon="x" label="Close" className="absolute! top-1.5 right-1.5 text-muted" onClick={closeNews} />
    </section>
  )
}
