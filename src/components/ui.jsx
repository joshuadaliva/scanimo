import { useEffect, useRef, useState, useLayoutEffect } from 'react'
import { Link } from 'react-router-dom'
import { getKey } from '../prefs'

const PATHS = {
  search: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M20 20l-3.5-3.5',
  file: 'M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M18 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M10 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16',
  x: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  image: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M10.6 10a1.6 1.6 0 1 1-3.200 0 1.6 1.6 0 0 1 3.200 0M4 18l5-4 3 2 4-4 5 5',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  right: 'M20 4v5h-5M20 9a8 8 0 1 0 .5 5',
  left: 'M4 4v5h5M4 9a8 8 0 1 1-.5 5',
  crop: 'M7 2v15h15M2 7h15v15',
  full: 'M6.500 3h11A1.500 1.500 0 0 1 19 4.500v15a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 19.500v-15A1.500 1.500 0 0 1 6.500 3',
  pen: 'M4 20l1-4L16 5l3 3L8 19z',
  plus: 'M12 5v14M5 12h14',
  share: 'M12 15V4M8 7.500L12 4l4 3.500M5 13v6h14v-6',
  down: 'M12 4v11M8 11.500l4 3.500 4-3.500M5 20h14',
  top: 'M12 19V5M6 11l6-6 6 6',
  home: 'M4 11l8-7 8 7M6 9.500V20h12V9.500M10 20v-6h4v6',
  dots: 'M12 5.500h.01M12 12h.01M12 18.500h.01',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  camera: 'M4 7h4l1.500-2.500h5L16 7h4a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1M15.500 13a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0',
  prev: 'M19 12H5M11 6l-6 6 6 6',
  next: 'M5 12h14M13 6l6 6-6 6',
  marker: 'M9 14l-3 3v3h4l2-3M9 14l8-10 4 3.500L13 17z',
  up1: 'M12 19V5M6 11l6-6 6 6',
  down1: 'M12 5v14M6 13l6 6 6-6',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  select: 'M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 12.500l3 3 5-6',
  up: 'M12 20V9M8 12.500L12 9l4 3.500M5 4h14',
  alert: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7.5V13M12 16.4h.01',
  bang: 'M12 5v9M12 18.500h.01',
  stop: 'M8 7h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1',
  shield: 'M12 3l7 3v5c0 4.500-3 8.300-7 10-4-1.700-7-5.500-7-10V6zM9 12l2.200 2.200L15.200 10',
  lock: 'M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2M8 11V8a4 4 0 0 1 8 0v3',
  alignleft: 'M4 6h16M4 12h10M4 18h13',
  aligncenter: 'M4 6h16M7 12h10M6 18h12',
  alignright: 'M4 6h16M10 12h10M7 18h13',
  chevron: 'M7 10l5 5 5-5',
  before: 'M15 5l-7 7 7 7',
  after: 'M9 5l7 7-7 7',
  eraser: 'M9 19h11M5 14l8.500-9 6 5.500L12 19H8.500zM9.200 9.600l6 5.400',
  paper: 'M6 3h8l4 4v14H6zM14 3v4h4',
  spark: 'M12 3l1.900 5.100L19 10l-5.100 1.900L12 17l-1.900-5.100L5 10l5.100-1.900zM19 16v4M17 18h4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 11v5.500M12 7.600h.01',
  filter: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 3v18M12 8h7.500M12 12h9M12 16h7.500',
  quality: 'M4 18v-4M10 18v-8M16 18V6M21 18H3',
  name: 'M4 20h16M6 16l1-4 8.500-8.500 3 3L10 15z',
  moon: 'M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z',
  disk: 'M20 6c0 1.700-3.600 3-8 3S4 7.700 4 6s3.600-3 8-3 8 1.300 8 3M4 6v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3',
  play: 'M8 5l11 7-11 7z',
  updown: 'M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4',
  sound: 'M4 9.5v5h3.5l4.5 4v-13l-4.500 4zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11',
  mute: 'M4 9.500v5h3.500l4.500 4v-13l-4.500 4zM16 9.500l5 5M21 9.500l-5 5',
  music: 'M9 18V6l11-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0M20 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0',
  nomusic: 'M9 18V9M9 6l11-2v10M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0M4 3l17 17',
  zoom: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M20 20l-3.500-3.500M11 8v6M8 11h6',
}

export function Icon({ name, size = 22, width = 2, className = '' }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={name === 'dots' ? 2.8 : width} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  )
}

export function IconButton({ icon, label, className = '', ...rest }) {
  return (
    <button type="button" aria-label={label} title={label}
      className={`press flex size-11 shrink-0 items-center justify-center rounded-[14px] disabled:opacity-40 ${className}`} {...rest}>
      <Icon name={icon} />
    </button>
  )
}

const LOOKS = {
  primary: 'bg-pen text-white',
  plain: 'bg-surface text-ink border border-edge',
  white: 'bg-white text-[#12192b]',
  night: 'border border-nightline bg-night2 text-white',
  danger: 'bg-[#b42318] text-white',
  marker: 'bg-marker text-[#12192b]',
}
export function Button({ icon, look = 'primary', busy, className = '', children, ...rest }) {
  return (
    <button type="button" disabled={busy || rest.disabled} {...rest}
      className={`press flex h-14 items-center justify-center rounded-2xl font-bold whitespace-nowrap disabled:opacity-60 ${LOOKS[look]} ${/(^| )px-/.test(className) ? '' : 'gap-2.5 px-4 text-base'} ${className}`}>
      {busy ? <Spinner size={20} /> : icon && <Icon name={icon} size={20} />}
      <span>{children}</span>
    </button>
  )
}

export function Spinner({ size = 28 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className="shrink-0 animate-spin" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" opacity=".25" /><path d="M21 12a9 9 0 0 0-9-9" />
    </svg>
  )
}

// Shows a Blob from the database as a picture.
export function useBlobUrl(blob) {
  const [made, setMade] = useState({})
  useEffect(() => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    setMade({ blob, url })
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return made.blob === blob ? made.url : undefined
}
export function BlobImage({ blob, ...rest }) {
  const url = useBlobUrl(blob)
  return url ? <img src={url} draggable={false} {...rest} /> : null
}

// Bottom sheet on phones, centered box on bigger screens.
// A copy of a closed sheet that slides away. It cannot be used or read aloud.
function slideAway(d) {
  if (!d.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const r = d.getBoundingClientRect(), shade = document.createElement('div'), copy = document.createElement('div')
  shade.className = 'sheet-shade'; shade.inert = true; shade.ariaHidden = 'true'
  copy.className = `${d.className} sheet-out`
  copy.innerHTML = d.innerHTML
  copy.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'))
  copy.querySelectorAll('[type=file]').forEach((e) => e.remove())
  Object.assign(copy.style, { position: 'fixed', margin: 0, left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, overflow: 'hidden' })
  shade.append(copy)
  document.body.append(shade)
  setTimeout(() => shade.remove(), 190)
}

export function Sheet({ title, onClose, children }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const d = ref.current
    if (!d.open) d.showModal()
    return () => { slideAway(d); d.close() }
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === ref.current) onClose() }}
      className="sheet mb-0 w-full max-w-full rounded-t-[28px] bg-surface p-0 text-ink sm:mb-auto sm:max-w-md sm:rounded-[28px]">
      <div className="safe-bottom flex flex-col gap-4 px-5 pt-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-[22px] font-extrabold tracking-tight">{title}</h2>
          <IconButton icon="x" label="Close" onClick={onClose} className="-mr-2" />
        </div>
        {children}
      </div>
    </dialog>
  )
}

// A small list right under the button at the top right.
export function Dropdown({ label, title, onClose, children }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === ref.current) onClose() }}
      className="dropdown fixed top-[calc(max(16px,env(safe-area-inset-top))+46px)] right-3 bottom-auto left-auto m-0 w-64 max-w-[calc(100vw-24px)] overflow-visible rounded-[18px] border border-line bg-surface p-0 text-ink shadow-[0_12px_36px_rgba(18,25,43,0.22)]">
      <span aria-hidden="true" className="absolute -top-[7px] right-4 size-3 rotate-45 border-t border-l border-line bg-surface" />
      <div className="p-2">
        <p className="truncate border-b border-line px-2 pt-1 pb-2.5 text-[13px] font-semibold text-muted">{title}</p>
        {children}
      </div>
    </dialog>
  )
}

export function MenuItem({ icon, danger, children, ...rest }) {
  return (
    <button type="button" className={`flex min-h-13 w-full items-center gap-3.5 rounded-xl px-2 text-left text-base font-semibold disabled:opacity-40 ${danger ? 'text-danger' : ''}`} {...rest}>
      <Icon name={icon} /><span className="min-w-0 truncate">{children}</span>
    </button>
  )
}

export function NameSheet({ title, label, value = '', action = 'Save', onSave, onClose }) {
  const [name, setName] = useState(value)
  return (
    <Sheet title={title} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()) }}>
        <Field label={label} value={name} onChange={setName} autoFocus />
        <Button type="submit" disabled={!name.trim()}>{action}</Button>
      </form>
    </Sheet>
  )
}

export function Field({ label, value, onChange, ...rest }) {
  return (
    <label className="flex flex-col gap-2 text-sm font-bold">
      {label}
      <input value={value} maxLength={80} onChange={(e) => onChange(e.target.value)} {...rest}
        className="h-13 w-full rounded-[14px] border border-edge bg-surface px-4 text-base font-medium" />
    </label>
  )
}

// Instead of the usual menu entries, while the AI reads this page.
export const ReadingNote = () => <p className="rounded-[14px] bg-[#fff6cc] px-3.5 py-3 text-[15px] leading-snug font-semibold text-[#12192b]">AI is reading this page. You can change it when it is ready.</p>

export function ConfirmSheet({ title, text, action, onYes, onClose }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <p className="text-base leading-normal text-muted">{text}</p>
      <div className="flex gap-2.5">
        <Button look="plain" className="flex-1" onClick={onClose}>Keep</Button>
        <Button look="danger" className="flex-1" onClick={onYes}>{action}</Button>
      </div>
    </Sheet>
  )
}

export function Notice({ children, onClose }) {
  if (!children) return null
  return (
    <div role="alert" className="fixed inset-x-4 top-4 z-50 mx-auto flex max-w-md items-center gap-2 rounded-2xl bg-marker py-2 pr-2 pl-4 text-[15px] font-semibold text-[#12192b] shadow-lg">
      <span className="flex-1">{children}</span>
      <IconButton icon="x" label="Dismiss" onClick={onClose} />
    </div>
  )
}

// Says why AI scan is off. `from` is the screen that Settings goes back to.
export function KeyNotice({ from }) {
  return (
    <div role="status" className="rounded-2xl border border-danger/30 bg-danger/8 px-4 pt-3 text-sm leading-snug font-medium text-danger">
      <p className="flex gap-2.5"><Icon name="alert" size={20} />{getKey() ? 'Scan with AI needs a Gemini key that works. Test your key first.' : 'Scan with AI needs a Gemini key. Add your key first.'}</p>
      <div className="mt-2.5 flex justify-end border-t border-danger/30">
        <Link to={`/settings?from=${encodeURIComponent(from)}`} className="flex min-h-11 items-center gap-1.5 font-bold text-accent">Open Settings<Icon name="next" size={16} /></Link>
      </div>
    </div>
  )
}
export const OFF = 'bg-mat! text-muted!' // a marker button that cannot be used yet

// The name of the screen that a path leads to, for the back button.
export const backName = (path) => (path?.startsWith('/view') ? 'Page' : 'Pages')

// to = the name of the screen that the back button opens
export function TopBar({ title, onBack, to = 'Back', children }) {
  return (
    <header className="safe-top flex shrink-0 items-center gap-1 px-3 pb-2">
      <div className="flex flex-1 basis-0">
        <button type="button" aria-label={to === 'Back' ? to : `Back to ${to}`} onClick={onBack} className="flex h-11 items-center gap-0.5 rounded-[14px] pr-2 text-[15px] font-bold whitespace-nowrap"><Icon name="back" />{to}</button>
      </div>
      {title && <h1 className="min-w-0 truncate text-center text-lg font-bold">{title}</h1>}
      <div className="flex flex-1 basis-0 justify-end">{children}</div>
    </header>
  )
}

export function BottomNav({ on, folderId }) {
  const item = (to, icon, text) => (
    <Link to={to} aria-current={on === to ? 'page' : undefined}
      className={`press flex flex-1 flex-col items-center justify-center gap-1.5 text-xs ${on === to ? 'font-extrabold text-accent' : 'font-semibold text-muted'}`}>
      <Icon name={icon} size={24} /><span>{text}</span>
    </Link>
  )
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex h-[78px] max-w-xl px-5">
        {item('/', 'home', 'Home')}
        <div className="flex flex-1 items-center justify-center">
          <Link to={`/camera${folderId ? `?folder=${folderId}` : ''}`} aria-label="Scan a document"
            className="press flex size-13 items-center justify-center rounded-[18px] bg-pen text-white">
            <Icon name="scan" size={27} width={2.2} />
          </Link>
        </div>
        {item('/settings', 'gear', 'Settings')}
      </div>
    </nav>
  )
}

export const AiTag = ({ className = '' }) => (
  <span className={`rounded-[7px] bg-marker px-2 py-1 text-xs font-bold text-[#12192b] ${className}`}>AI text</span>
)

export function Select({ label, value, onChange, children, className = '' }) {
  return (
    <label className={`flex flex-col gap-2 text-[15px] font-bold ${className}`}>
      {label}
      <span className="relative block">
        <select value={value} onChange={(e) => onChange(e.target.value)} className="h-12 w-full appearance-none truncate rounded-xl border border-edge bg-surface pr-10 pl-3.5 text-base font-medium">{children}</select>
        <Icon name="chevron" size={18} className="pointer-events-none absolute top-3.75 right-3 text-muted" />
      </span>
    </label>
  )
}

export function PaperPicker({ value, onChange, papers }) {
  return (
    <div role="group" aria-label="Paper size" className={Object.keys(papers).length > 4 ? '-mx-5 grid auto-cols-[76px] grid-flow-col gap-2 overflow-x-auto px-5 py-0.5 [scrollbar-width:none]' : 'grid grid-cols-4 gap-2'}>
      {Object.entries(papers).map(([id, p]) => {
        const on = id === value
        return (
          <button key={id} type="button" aria-pressed={on} onClick={() => onChange(id)}
            className={`flex h-41 min-w-0 flex-col items-center justify-end gap-2.5 rounded-2xl bg-surface pb-3 ${on ? 'ring-2 ring-accent' : 'ring-1 ring-line'}`}>
            <span className={`rounded-[3px] border-2 ${on ? 'border-accent bg-tint' : 'border-edge bg-ground'}`} style={{ width: p.w * 0.085, height: p.h * 0.085 }} />
            <span className="flex flex-col items-center gap-0.5"><strong className="text-[15px]">{p.name}</strong><span className="text-xs text-muted">{p.note}</span></span>
          </button>
        )
      })}
    </div>
  )
}
