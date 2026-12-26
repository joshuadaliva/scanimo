// The page being worked on, between the camera, corners, filters and eraser screens.
import { applyFilter, findPaper, grab, isBlurry, readPhoto, rotate, shrink, toBlob, warp, GUESS, WHOLE } from './cv'
import { hasWords, warmBuilder } from './ai/builder'
import { savePage } from './db'
import { erased, moveStrokes } from './erase'
import { filterPref, qualityPref } from './prefs'

// max = longest side of the finished page in pixels. page and photo = JPG quality.
const QUALITY = {
  small: { max: 1600, page: 0.75, photo: 0.8 },
  balanced: { max: 2400, page: 0.88, photo: 0.9 },
  best: { max: 3000, page: 0.95, photo: 0.95 },
}
const qualityOf = (d) => QUALITY[d.quality] || QUALITY.balanced

let draft = null
export const getDraft = () => draft
export const clearDraft = () => { draft = null }

// photo is a canvas. Extra: docId, pageId (when replacing a page), folderId, number
export async function startDraft(photo, extra = {}) {
  warmBuilder()
  const { corners: found } = await findPaper(photo, photo.width, photo.height)
  const made = { photo, corners: found || GUESS, found: !!found, rotation: 0, filter: filterPref.get(), quality: qualityPref.get(), flat: null, ...extra }
  findText(made) // the next screen waits for it
  made.blurry = await isBlurry(photo, photo.width, photo.height, found || WHOLE)
  return (draft = made)
}
// Opens a saved page. Nothing is read or worked out yet, so the next screen shows at once.
// back = the screen to return to, instead of the scan.
export function openPage(p, number, back) {
  draft = {
    flat: null, photo: null, source: p.original, saved: p.result,
    corners: p.corners, rotation: p.rotation, filter: p.filter, quality: p.quality, erase: p.erase || [], realShape: p.realShape,
    was: { corners: p.corners, rotation: p.rotation, filter: p.filter },
    docId: p.docId, pageId: p.id, number, editing: true, hasAi: !!p.ai, found: p.check !== 'corners', textOk: p.textOk, back: back || `/doc/${p.docId}`,
  }
}
export async function photoOf(d) {
  if (!d.photo) {
    d.reading ||= readPhoto(d.source)
    try { d.photo = await d.reading } finally { d.reading = null }
  }
  return d.photo
}
export function setCorners(d, corners) {
  if (JSON.stringify(corners) === JSON.stringify(d.corners)) return
  d.erase = moveStrokes(d.erase, d.corners, corners)
  Object.assign(d, { corners, flat: null, making: null, full: null, tiny: null, saved: null, text: undefined })
}

export const shapeChanged = (d) =>
  !d.editing || d.rotation % 360 !== d.was.rotation % 360 || JSON.stringify(d.corners) !== JSON.stringify(d.was.corners)

// Pages saved before the shape fix keep their old shape until the corners change, so their AI page still fits.
const realShape = (d) => !d.editing || !!d.realShape || JSON.stringify(d.corners) !== JSON.stringify(d.was.corners)

export async function flatten(d) {
  if (d.flat) return d.flat
  const job = (d.making ||= (async () => {
    const flat = await warp(await photoOf(d), d.corners, realShape(d))
    return shrink(flat, flat.width, flat.height, qualityOf(d).max)
  })())
  try {
    const flat = await job
    if (d.making === job) { d.flat = flat; d.making = null }
    return flat
  } catch (e) {
    if (d.making === job) d.making = null
    throw e
  }
}

// Is there any text on a new photo? It looks at the photo without a filter, because a filter can turn a wall into lines.
// The user waits for this, so the photo is made small first. Its pixels go over as they are: making a JPG of them takes
// a phone up to a second, because it does that only when nothing else is going on.
const LOOK = 1200 // the size that words.js works with
export const findText = (d) => (d.text ||= (async () => {
  const { photo, corners } = d, side = (k, long) => (Math.max(...corners.map((p) => p[k])) - Math.min(...corners.map((p) => p[k]))) * long
  const k = Math.min(1, LOOK / Math.max(side('x', photo.width), side('y', photo.height)))
  const flat = await warp(shrink(photo, photo.width, photo.height, Math.max(photo.width, photo.height) * k), corners)
  return hasWords(grab(shrink(flat, flat.width, flat.height, LOOK)))
})().catch(() => true))

// The page in full size with one look, without the eraser. The last one is remembered.
export async function fullLook(d, filter) {
  const flat = await flatten(d)
  if (d.full?.filter !== filter || d.full.flat !== flat) d.full = { filter, flat, canvas: await applyFilter(flat, filter) }
  return d.full.canvas
}

export async function saveDraft(d) {
  // Same photo, only edited: keep the stored original as it is.
  const keepPhoto = d.editing
  const done = rotate(erased(await fullLook(d, d.filter), d.erase), d.rotation)
  const [original, result, thumb] = await Promise.all([
    keepPhoto ? null : toBlob(d.photo, qualityOf(d).photo),
    toBlob(done, qualityOf(d).page),
    toBlob(shrink(done, done.width, done.height, 480), 0.82),
  ])
  return savePage({
    docId: d.docId, pageId: d.pageId, folderId: d.folderId, left: d.left,
    ...(!keepPhoto && { original }),
    // The AI page only fits the exact scan it was made from.
    ...(d.pageId && shapeChanged(d) && { ai: undefined, aiText: undefined }),
    result, thumb,
    corners: d.corners, rotation: d.rotation, filter: d.filter, quality: d.quality, realShape: realShape(d),
    erase: d.erase?.length ? d.erase : undefined,
    check: d.check, // what to look at again: 'corners', 'blur' or 'text'. Gone once the page is edited or retaken.
    // 'found' = there is text, 'kept' = there is none and the user keeps it. Then "Scan with AI" does not ask again.
    textOk: d.editing && d.textOk === 'found' && shapeChanged(d) ? undefined : d.textOk,
    w: done.width, h: done.height,
  })
}

// Used by "Many pages": finds the edges and saves without stopping at each screen.
export async function quickSave(photo, extra) {
  const { corners, sure } = await findPaper(photo, photo.width, photo.height)
  const blurry = await isBlurry(photo, photo.width, photo.height, corners || WHOLE)
  const d = { photo, corners: corners || WHOLE, rotation: 0, filter: filterPref.get(), quality: qualityPref.get(), flat: null, ...extra }
  const unclear = sure && blurry // its text may be there, but cannot be seen
  const text = unclear || await findText(d)
  Object.assign(d, { check: !text ? 'text' : !sure ? 'corners' : blurry ? 'blur' : undefined, textOk: text && !unclear ? 'found' : undefined })
  return saveDraft(d)
}
