import { useEffect, useMemo, useState } from 'react'
import { FONTS, layout, loadFonts, unsureMarks } from '../ai/layout'
import { useBlobUrl } from './ui'

const DASH = { dashed: '5 3', dotted: '1 2' }

// False until the page's fonts are ready, because sizes are measured with them.
export function useFonts(items) {
  const [ready, setReady] = useState(false)
  const key = items?.filter((t) => t.type === 'text').map((t) => t.font + t.bold + t.italic).join()
  useEffect(() => {
    let off = false
    if (items) loadFonts(items).catch(() => {}).then(() => { if (!off) setReady(true) })
    return () => { off = true }
  }, [key])
  return ready
}

export default function AiPage({ ai, marks = true, children, ...rest }) {
  return (
    <svg viewBox={`0 0 ${ai.W} ${ai.H}`} className="block size-full bg-white" {...rest}>
      {ai.items.map((it) => <Item key={it.id} it={it} marks={marks} />)}
      {children}
    </svg>
  )
}

function Item({ it, marks }) {
  if (it.type === 'box') return <rect x={it.x} y={it.y} width={it.w} height={it.h} fill={it.fill || 'none'} stroke={it.stroke || 'none'} strokeWidth=".75" />
  if (it.type === 'line') return <line x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={it.color} strokeWidth={it.width} strokeDasharray={DASH[it.style]} />
  if (it.type === 'image') return <Picture it={it} />
  return <Words it={it} marks={marks} />
}

function Picture({ it }) {
  const url = useBlobUrl(it.blob)
  return url ? <image href={url} x={it.x} y={it.y} width={it.w} height={it.h} preserveAspectRatio="none" style={{ mixBlendMode: it.kind === 'photo' ? undefined : 'multiply' }} /> : null
}

function Words({ it, marks }) {
  const segs = useMemo(() => layout(it), [it])
  return (
    <g fill={it.color} fontFamily={`"${FONTS[it.font].css}", "Scan Arial"`} fontSize={it.size} style={{ whiteSpace: 'pre' }}>
      {marks && unsureMarks(it).map((m, i) => <rect key={i} x={m.x} y={m.y} width={m.w} height={m.h} fill="#FFE45C" />)}
      {segs.map((s, i) => (
        <text key={i} x={s.x} y={s.y} fontWeight={s.bold ? 700 : 400} fontStyle={s.italic ? 'italic' : 'normal'}>{s.t}</text>
      ))}
      {segs.map((s, i) => s.underline && <rect key={`u${i}`} x={s.x} y={s.y + it.size * 0.1} width={s.w} height={it.size * 0.05} />)}
    </g>
  )
}
