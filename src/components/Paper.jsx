import { useRef, useState } from 'react'
import { contain, useZoom } from '../zoom'
import AiPage, { useFonts } from './AiPage'
import { Icon, Spinner } from './ui'

// One page in the free space of the screen. Pinch to zoom, swipe for the next one, tap gives a place on the paper.
export function Paper({ ai, label, onSwipe, onTap, children, marks = true }) {
  const fonts = useFonts(ai.items)
  const [slide, setSlide] = useState(0)
  const zoom = useZoom({
    size: contain(ai.W, ai.H, 14),
    pad: 14,
    grab: () => (!onSwipe || zoom.k > 1.02 ? null : {
      move: ({ dx }) => setSlide(dx),
      end: (done) => { if (done && Math.abs(slideNow.current) > 48) onSwipe(slideNow.current < 0 ? 1 : -1); setSlide(0) },
    }),
    onTap: (p) => onTap?.({ x: (p.x / zoom.w) * ai.W, y: (p.y / zoom.h) * ai.H }),
  })
  const slideNow = useRef(0)
  slideNow.current = slide
  return (
    <div {...zoom.area} aria-label={label} className="relative min-h-0 flex-1 overflow-hidden select-none"
      onKeyDown={(e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d && onSwipe) onSwipe(d); else zoom.area.onKeyDown(e) }}>
      {!fonts ? <div className="flex h-full items-center justify-center"><Spinner /></div> : (
        <div {...zoom.content} className="shadow-[0_8px_28px_rgba(18,25,43,0.14)]">
          <div style={{ transform: slide ? `translateX(${slide}px)` : undefined }}>
            <AiPage ai={ai} stamp={fonts} marks={marks} role="img" aria-label={label}>{typeof children === 'function' ? children(fonts) : children}</AiPage>
          </div>
        </div>
      )}
    </div>
  )
}

// Real words are too small to read here, so ready-made templates are drawn as bars: [x, y, w, height, color]
const DARK = '#12192b', BLUE = '#2340e0', SOFT = '#aeb8ce'
const lines = (y, n, x = 9, w = 52) => Array.from({ length: n }, (_, i) => [x, y + i * 5, i === n - 1 ? w * 0.6 : w])
const BARS = {
  letter: [[9, 9, 24, 2.5, DARK], [9, 14, 18], [9, 23, 20], ...lines(33, 4), ...lines(56, 2), [9, 73, 16], [9, 81, 24, 2.5, DARK]],
  excuse: [[41, 9, 20, 2.500, DARK], [9, 21, 24], ...lines(31, 5), [9, 62, 16], [9, 77, 24, 2.5, DARK]],
  report: [[15, 9, 40, 4, DARK], [23, 16, 24], [9, 27, 22, 3, BLUE], ...lines(33, 4), [9, 57, 26, 3, BLUE], ...lines(63, 4)],
  list: [[9, 9, 32, 4, DARK], ...[22, 33, 44, 55, 66].flatMap((y, i) => [[9, y, 4, 4, BLUE], [17, y + 1, 42 - (i % 3) * 8]])],
  plain: [...lines(10, 6), ...lines(45, 5)],
}

// A small picture of a template. The user's own formats show the real page.
export function FormatPicture({ format }) {
  const bars = format.starter && BARS[format.id]
  const fonts = useFonts(bars ? null : format.items)
  return (
    <span className="block h-35 max-w-full rounded-[3px] bg-white shadow-[0_2px_10px_rgba(18,25,43,0.2)] ring-1 ring-[#12192b]/10" style={{ aspectRatio: bars ? '70 / 92' : `${format.W} / ${format.H}` }}>
      {bars ? (
        <svg aria-hidden="true" viewBox="0 0 70 92" className="block size-full">{bars.map(([x, y, w, h = 2, c = SOFT], i) => <rect key={i} x={x} y={y} width={w} height={h} rx="1" fill={c} />)}</svg>
      ) : fonts > 0 && <AiPage ai={format} stamp={fonts} marks={false} aria-hidden="true" />}
    </span>
  )
}

export function Pager({ at, count, onGo, children }) {
  const button = (d, icon, label) => (
    <button type="button" aria-label={label} disabled={!(at + d >= 0 && at + d < count)} onClick={() => onGo(at + d)} className="flex size-11 items-center justify-center rounded-[14px] border border-edge disabled:opacity-35"><Icon name={icon} size={20} /></button>
  )
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">{children}</div>
      {count > 1 && <div className="flex shrink-0 gap-2">{button(-1, 'prev', 'Previous page')}{button(1, 'next', 'Next page')}</div>}
    </div>
  )
}
