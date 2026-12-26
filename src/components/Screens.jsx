// A new screen slides in softly: from the right when going deeper, from the left when going back (see index.css).
// The screen itself is there at once, so a quick tap during the slide still works.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Routes, useLocation } from 'react-router-dom'

const DEPTH = { '': 0, settings: 0, doc: 1, privacy: 1, view: 2, ai: 2, camera: 3, compare: 3, crop: 4, filters: 4, edit: 4, erase: 5 }
const depth = (path) => DEPTH[path.split('/')[1]] ?? 0
// Going to another page inside the same screen is not a new screen.
const kind = (path) => path.replace(/\d+/g, '')

export default function Screens({ children }) {
  const { pathname } = useLocation()
  const last = useRef(pathname)
  const spots = useRef({}) // how far down each screen was
  useEffect(() => {
    const keep = () => { spots.current[last.current] = scrollY }
    addEventListener('scroll', keep, { passive: true })
    return () => removeEventListener('scroll', keep)
  }, [])
  useLayoutEffect(() => {
    const before = last.current
    if (before === pathname) return
    last.current = pathname
    const same = kind(before) === kind(pathname), by = depth(pathname) - depth(before)
    const root = document.documentElement.dataset
    root.move = same ? '' : by > 0 ? 'in' : by < 0 ? 'back' : 'side'
    if (same) return
    const done = setTimeout(() => { root.move = '' }, 500) // what shows up later on this screen does not slide
    // A new screen starts at the top. Going back returns to the same place, as soon as its list is there.
    const y = by < 0 ? spots.current[pathname] || 0 : 0
    let tries = 0, frame
    const place = () => { scrollTo(0, y); if (scrollY < y - 1 && ++tries < 30) frame = requestAnimationFrame(place) }
    place()
    return () => { clearTimeout(done); cancelAnimationFrame(frame) }
  }, [pathname])
  return <Routes>{children}</Routes>
}
