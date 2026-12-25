// What the page looks like with each filter, quickest picture first.
import { useEffect, useMemo, useState } from 'react'
import { applyFilter, readPhoto, rotate, shrink } from './cv'
import { flatten, fullLook } from './draft'
import { erased } from './erase'

export const FILTERS = [['original', 'Original'], ['magic', 'Magic color'], ['gray', 'Grayscale'], ['bw', 'B&W']]

// Gives { canvas, tiny, error }. canvas is null only until the very first picture is there.
// Order: the page as it was saved, then small pictures of every filter, then the chosen one in full size.
export function useLook(draft, filter, { small = true } = {}) {
  const [view, setView] = useState(() => (draft.full?.filter === filter ? draft.full : null)) // { filter, canvas }
  const [tiny, setTiny] = useState(draft.tiny || {})
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let off = false
    // Never puts a quick picture over a better one.
    const first = (canvas) => { if (!off) setView((v) => v || { filter, canvas }) }
    ;(async () => {
      try {
        let shown = !!view
        if (!shown && draft.saved && filter === draft.was.filter) {
          try { first(rotate(await readPhoto(draft.saved), -draft.was.rotation)); shown = true } catch { /* made again below */ }
        }
        const flat = await flatten(draft)
        if (off) return
        if (!shown) first(await applyFilter(shrink(flat, flat.width, flat.height, 1100), filter))
        if (small && !draft.tiny) {
          const little = shrink(flat, flat.width, flat.height, 320)
          const made = {}
          for (const [id] of FILTERS) {
            made[id] = await applyFilter(little, id)
            if (off) return
            setTiny({ ...made })
          }
          draft.tiny = made
        }
        if (!off) setReady(true)
      } catch (e) { if (!off) setError(e.message) }
    })()
    return () => { off = true }
  }, [draft])

  useEffect(() => {
    if (!ready) return
    let off = false
    const wait = setTimeout(async () => {
      try {
        const canvas = await fullLook(draft, filter)
        if (!off) setView({ filter, canvas })
      } catch { /* the quick picture stays */ }
    }, 120)
    return () => { off = true; clearTimeout(wait) }
  }, [ready, filter])

  return { canvas: view?.filter === filter ? view.canvas : tiny[filter] || view?.canvas || null, tiny, error }
}

export const useErased = (canvas, strokes) => useMemo(() => erased(canvas, strokes), [canvas, strokes])
