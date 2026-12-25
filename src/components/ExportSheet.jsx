import { useEffect, useMemo, useState } from 'react'
import { canShare, makeFiles, saveFiles } from '../export'
import { exportPref } from '../prefs'
import { Mark } from '../select'
import { BlobImage, Button, Field, Sheet } from './ui'

const list = (n) => `${n.length > 1 ? 'pages' : 'page'} ${n.join(', ')}`

// start = ids of the pages that are chosen when it opens.
export default function ExportSheet({ doc, pages, start, onClose }) {
  const [ids, setIds] = useState(start)
  const [choose, setChoose] = useState(start.length < pages.length)
  const [typed, setTyped] = useState(null) // the user's own file name
  const [wish, setFormat] = useState(exportPref.get)
  const [files, setFiles] = useState(null)
  const [useAi, setUseAi] = useState(true)
  const [missing, setMissing] = useState([])
  const [error, setError] = useState('')

  const chosen = useMemo(() => pages.map((p, i) => ({ ...p, n: i + 1 })).filter((p) => !choose || ids.includes(p.id)), [pages, ids, choose])
  const some = chosen.length < pages.length
  const hasAi = chosen.some((p) => p.ai)
  const format = wish === 'docx' && !hasAi ? 'pdf' : wish
  const name = typed ?? doc.name + (some && chosen.length ? ` - ${list(chosen.map((p) => p.n))}` : '')
  const noAi = chosen.filter((p) => !p.ai).map((p) => p.n)

  // Made ahead of time: phones only allow sharing right after a tap.
  useEffect(() => {
    let off = false
    setFiles(null)
    setError('')
    if (!chosen.length) return
    const wait = setTimeout(async () => {
      try {
        const r = await makeFiles(chosen, format, name, useAi, typed ?? doc.name)
        if (!off) { setFiles(r.files); setMissing(r.missing) }
      } catch { if (!off) setError('The file could not be made. Try again.') }
    }, 250)
    return () => { off = true; clearTimeout(wait) }
  }, [chosen, format, name, useAi])

  const share = async () => {
    try { await navigator.share({ files, title: name }) } catch (e) { if (e.name !== 'AbortError') setError('Sharing did not work. Use Save instead.') }
  }
  const count = some && chosen.length ? ` ${chosen.length} ${chosen.length === 1 ? 'page' : 'pages'}` : ''
  const tabs = (label, options, now, pick) => (
    <div role="group" aria-label={label} className="flex gap-1 rounded-2xl border border-line p-[5px]">
      {options.map(([v, text, off]) => (
        <button key={text} type="button" disabled={off} aria-pressed={now === v} onClick={() => pick(v)}
          className={`h-11 flex-1 rounded-[11px] text-[15px] disabled:opacity-45 ${now === v ? 'bg-ink font-bold text-surface' : 'font-semibold'}`}>{text}</button>
      ))}
    </div>
  )
  return (
    <Sheet title="Export" onClose={onClose}>
      <Field label="File name" value={name} onChange={setTyped} />
      {tabs('File type', [['pdf', 'PDF'], ['jpg', 'JPG'], ['docx', 'Word', !hasAi]], format, setFormat)}
      {!hasAi && <p className="-mt-2 text-sm text-muted">For Word, use Scan with AI first.</p>}
      {pages.length > 1 && (
        <div className="flex flex-col gap-2.5">
          {tabs('Pages', [[false, `All pages (${pages.length})`], [true, 'Choose pages']], choose, setChoose)}
          {choose && (
            <div className="-mx-5 flex gap-3 overflow-x-auto px-5 py-1.5 [scrollbar-width:none]">
              {pages.map((p, i) => {
                const on = ids.includes(p.id)
                return (
                  <button key={p.id} type="button" aria-pressed={on} aria-label={`Page ${i + 1}`} onClick={() => setIds(on ? ids.filter((x) => x !== p.id) : [...ids, p.id])}
                    className={`relative h-28 w-20 shrink-0 overflow-hidden rounded-md bg-mat ${on ? 'ring-3 ring-accent' : 'opacity-60 ring-1 ring-line'}`}>
                    <BlobImage blob={p.thumb} alt="" className="size-full object-contain" />
                    <Mark on={on} />
                    <span className="absolute bottom-1 left-1 rounded bg-night2 px-1.5 text-xs font-bold text-white">{i + 1}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
      {hasAi && format !== 'docx' && tabs('Version', [[true, 'AI page'], [false, 'Original scan']], useAi, setUseAi)}
      {hasAi && (useAi || format === 'docx') && noAi.length > 0 && (
        <p className="text-sm leading-normal text-muted">{list(noAi).replace('p', 'P')} {noAi.length > 1 ? 'have no AI version, so their scans are' : 'has no AI version, so its scan is'} used{format === 'docx' ? ' as a picture' : ''}.</p>
      )}
      {useAi && format === 'pdf' && missing.length > 0 && (
        <p role="alert" className="text-sm font-semibold text-danger">These characters are not in the PDF fonts and show as “?”: {missing.slice(0, 12).join(' ')}. Use JPG or Original scan instead.</p>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
      <div className="flex gap-2.5">
        <Button icon="down" className="min-w-0 flex-1" look={files && canShare(files) ? 'plain' : 'primary'} disabled={!files} onClick={() => saveFiles(files)}>{chosen.length ? `Save${files && canShare(files) ? '' : count}` : 'Choose a page'}</Button>
        {files && canShare(files) && <Button icon="share" className="min-w-0 flex-1" onClick={share}>Share{count}</Button>}
      </div>
    </Sheet>
  )
}
