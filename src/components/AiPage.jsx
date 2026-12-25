import { useEffect, useMemo, useState } from 'react'
import { FONTS, layout, loadFonts, measure, unsureMarks } from '../ai/layout'
import { useBlobUrl } from './ui'

const DASH = { dashed: '5 3', dotted: '1 2' }

// 0 until the page's fonts are ready, because sizes are measured with them. Goes up when another font arrives.
export function useFonts(items) {
  const [ready, setReady] = useState(0)
  const key = items && [...new Set(items.filter((t) => t.type === 'text').map((t) => t.font + t.bold + t.italic + /<[biu]>/.test(t.text)))].sort().join()
  useEffect(() => {
    let off = false
    if (items) loadFonts(items).catch(() => {}).then(() => { if (!off) setReady((n) => n + 1) })
    return () => { off = true }
  }, [key])
  return ready
}

export default function AiPage({ ai, marks = true, stamp, children, ...rest }) {
  return (
    <svg viewBox={`0 0 ${ai.W} ${ai.H}`} className="block size-full bg-white" {...rest}>
      {ai.items.map((it) => (it.blank ? marks && <Blank key={it.id} it={it} /> : <Item key={it.id} it={it} marks={marks} stamp={stamp} />))}
      {children}
    </svg>
  )
}

function Item({ it, marks, stamp }) {
  if (it.type === 'box') return <rect x={it.x} y={it.y} width={it.w} height={it.h} fill={it.fill || 'none'} stroke={it.stroke || 'none'} strokeWidth=".75" />
  if (it.type === 'line') return <line x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={it.color} strokeWidth={it.width} strokeDasharray={DASH[it.style]} />
  if (it.type === 'image') return <Picture it={it} />
  return <Words it={it} marks={marks} stamp={stamp} />
}

// Something the page still needs, such as a date. Only shown in the app, never in a file.
const Blank = ({ it }) => (
  <g>
    <rect x={it.x} y={it.base - it.size * 0.95} width={it.w} height={it.size * 1.3} rx="2" fill="#FFE45C" />
    <text x={it.x + it.w / 2} y={it.base} textAnchor="middle" fill="#12192b" fontFamily={`"${FONTS[it.font].css}", "Scan Arial"`} fontSize={Math.min(it.size, (it.w * 1.7) / (it.blank.length + 1))}>{it.blank}?</text>
  </g>
)

function Picture({ it }) {
  const url = useBlobUrl(it.blob)
  return url ? <image href={url} x={it.x} y={it.y} width={it.w} height={it.h} preserveAspectRatio="none" style={{ mixBlendMode: it.kind === 'photo' ? undefined : 'multiply' }} /> : null
}

function Words({ it, marks, stamp }) {
  const segs = useMemo(() => layout(it), [it, stamp])
  return (
    <g fill={it.color} fontFamily={`"${FONTS[it.font].css}", "Scan Arial"`} fontSize={it.size} style={{ whiteSpace: 'pre' }}>
      {marks && unsureMarks(it).map((m, i) => <rect key={i} x={m.x} y={m.y} width={m.w} height={m.h} fill="#FFE45C" />)}
      {/* Browsers drop a space at the start of an SVG text, so step over it instead. */}
      {segs.map((s, i) => (
        <text key={i} x={s.x + measure(/^ */.exec(s.t)[0], it.font, s.bold, s.italic) * it.size} y={s.y} fontWeight={s.bold ? 700 : 400} fontStyle={s.italic ? 'italic' : 'normal'}>{s.t.trimStart()}</text>
      ))}
      {segs.map((s, i) => s.underline && <rect key={`u${i}`} x={s.x} y={s.y + it.size * 0.1} width={s.w} height={it.size * 0.05} />)}
    </g>
  )
}
