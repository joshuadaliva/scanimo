import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { applyFilter, findPaper, readPhoto, shrink, toBlob, warp } from '../cv'
import { keyWorks } from '../prefs'
import { bag, recall, remember } from '../bag'
import { BlobImage, Button, Icon, IconButton, KeyNotice, Notice, OFF, Tabs, TopBar } from '../components/ui'

const MAX_TEXT = 20000
const MAX_PHOTOS = 8

// Cut to the paper only when its edges are clear, so no words are lost.
async function cleanPhoto(file) {
  const photo = await readPhoto(file)
  const { corners, sure } = await findPaper(photo, photo.width, photo.height)
  const flat = corners && sure ? await warp(photo, corners) : photo
  return toBlob(await applyFilter(shrink(flat, flat.width, flat.height, 2200), 'magic'), 0.88)
}

export default function AddText() {
  const formatId = Number(useParams().formatId)
  const go = useNavigate()
  const format = useLiveQuery(async () => (await db.formats.get(formatId)) || null, [formatId])
  const [way, setWay] = useState(bag.photos.length ? 'photo' : 'type')
  const [text, setText] = useState(() => recall(`write-${formatId}`) || '')
  const [photos, setPhotos] = useState(bag.photos)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef()
  useEffect(() => { remember(`write-${formatId}`, text || null) }, [text])
  useEffect(() => { bag.photos = photos }, [photos])
  if (format === undefined) return null
  if (!format) return <Navigate to="/templates" replace />

  const ready = keyWorks()
  const full = way === 'type' ? !!text.trim() : photos.length > 0
  async function add(files) {
    if (!files.length) return
    setBusy(true)
    const good = []
    let bad = 0
    for (const f of files.slice(0, MAX_PHOTOS - photos.length)) { try { good.push(await cleanPhoto(f)) } catch { bad++ } }
    setPhotos((p) => [...p, ...good])
    if (bad) setError(bad === 1 ? 'One file is not a photo the app can open. Try a JPG or PNG.' : `${bad} files are not photos the app can open.`)
    else if (files.length > MAX_PHOTOS - photos.length) setError(`Only ${MAX_PHOTOS} photos fit in one document.`)
    setBusy(false)
  }
  const use = () => {
    const to = `/fill?${new URLSearchParams({ format: formatId, paper: format.paper, by: way })}`
    go(to, { state: way === 'type' ? { text } : null })
  }

  return (
    <div className="flex h-dvh flex-col">
      <TopBar title="Add your text" onBack={() => go(-1)} />
      <main className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col gap-3.5 px-5 pt-2">
        <Tabs label="How to add your text" value={way} onChange={setWay} options={[['type', 'Type or paste'], ['photo', 'Photo']]} />
        {way === 'type' ? (
          <textarea value={text} maxLength={MAX_TEXT} onChange={(e) => setText(e.target.value)} aria-label="Your text" placeholder="Write or paste your text here. AI finds which part is the title, the date and the name."
            className="min-h-40 w-full flex-1 resize-none rounded-2xl border border-edge bg-surface p-4 text-base leading-relaxed font-medium placeholder:text-muted" />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ul className="grid grid-cols-2 gap-3 pb-2 sm:grid-cols-3">
              {photos.map((b, i) => (
                <li key={i} className="relative aspect-[1/1.3] overflow-hidden rounded-2xl bg-mat ring-1 ring-line">
                  <BlobImage blob={b} alt={`Photo ${i + 1} of your writing`} className="size-full object-contain" />
                  <IconButton icon="x" label={`Remove photo ${i + 1}`} className="absolute top-1.5 right-1.5 bg-night2 text-white" onClick={() => setPhotos(photos.filter((_, k) => k !== i))} />
                </li>
              ))}
              {photos.length < MAX_PHOTOS && (
                <li>
                  <button type="button" disabled={busy} onClick={() => picker.current.click()} className="flex aspect-[1/1.3] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-edge px-3 text-[15px] font-bold disabled:opacity-60">
                    <Icon name="camera" size={28} />{busy ? 'Getting it ready' : photos.length ? 'Add another page' : 'Photo of your writing'}
                  </button>
                </li>
              )}
            </ul>
            <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = '' }} />
          </div>
        )}
      </main>
      <div className="safe-bottom shrink-0 px-5 pt-3">
        <div className="mx-auto flex max-w-xl flex-col gap-3">
          {ready ? <p className="text-sm leading-normal text-muted">Your {way === 'type' ? 'text is' : 'photos are'} sent to Google Gemini. Nothing is added to what you wrote.</p> : <KeyNotice from={`/write/${formatId}`} />}
          <Button look="marker" icon="marker" className={ready && full && !busy ? '' : OFF} disabled={!ready || !full || busy} onClick={use}><span className="block max-w-[70vw] truncate sm:max-w-sm">Use {format.name}</span></Button>
        </div>
      </div>
      <Notice onClose={() => setError('')}>{error}</Notice>
    </div>
  )
}
