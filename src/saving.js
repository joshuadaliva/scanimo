// Photos of "Many pages" that are still being saved. The scan can be opened meanwhile, and shows them as waiting.
import { useSyncExternalStore } from 'react'

let list = [] // for every photo, the camera visit it is from: { docId }. The first photo has no scan yet.
const listeners = new Set()
const tell = () => listeners.forEach((f) => f())
export const addSaving = (visit) => { list = [...list, visit]; tell() }
export const endSaving = (visit) => { const i = list.indexOf(visit); list = list.filter((_, k) => k !== i); tell() }
const listen = (f) => { listeners.add(f); return () => listeners.delete(f) }
export const useSavingPages = (docId) => useSyncExternalStore(listen, () => list.filter((v) => v.docId === docId).length)
