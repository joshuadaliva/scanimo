import { useEffect, useRef } from 'react'
import { shrink } from '../cv'
import { contain } from '../zoom'

export function useDraw(canvas, max) {
  const ref = useRef()
  useEffect(() => {
    const s = max ? shrink(canvas, canvas.width, canvas.height, max) : canvas
    ref.current.width = s.width
    ref.current.height = s.height
    ref.current.getContext('2d').drawImage(s, 0, 0)
  }, [canvas, max])
  return ref
}

const onSide = (turn) => Math.abs(turn / 90) % 2 === 1
export const fitTurned = (canvas, turn, pad) => (onSide(turn) ? contain(canvas.height, canvas.width, pad) : contain(canvas.width, canvas.height, pad))

// Turns with CSS, sized so the turned page still fits. children lie on the page and turn with it.
export default function PageCanvas({ canvas, turn, zoom, children, ...rest }) {
  const ref = useDraw(canvas)
  const w = onSide(turn) ? zoom.h : zoom.w
  const h = onSide(turn) ? zoom.w : zoom.h
  return (
    <div {...zoom.area} {...rest} className="relative min-h-0 flex-1 overflow-hidden select-none">
      <div {...zoom.content}>
        <div className="absolute shadow-[0_8px_28px_rgba(18,25,43,0.14)] transition-transform duration-200 motion-reduce:transition-none"
          style={{ width: w, height: h, left: (zoom.w - w) / 2, top: (zoom.h - h) / 2, transform: `rotate(${turn}deg)` }}>
          <canvas ref={ref} role="img" aria-label="Page preview" className="block size-full max-w-none" />
          {children?.(w, h)}
        </div>
      </div>
    </div>
  )
}
