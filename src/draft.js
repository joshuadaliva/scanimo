// The page being worked on, between the camera, corners and filters screens.
import { applyFilter, detect, rotate, shrink, toBlob, warp, GUESS, WHOLE } from './cv'
import { savePage } from './db'

const RESULT_MAX = 2400

let draft = null
export const getDraft = () => draft
export const clearDraft = () => { draft = null }

// photo is a canvas. Extra: docId, pageId (when replacing a page), folderId, number
export async function startDraft(photo, extra = {}) {
  const found = await detect(photo, photo.width, photo.height)
  draft = { photo, corners: found || GUESS, found: !!found, rotation: 0, filter: 'magic', flat: null, ...extra }
  return draft
}
export function openDraft(d) {
  draft = { flat: null, found: true, was: { corners: d.corners, rotation: d.rotation }, ...d }
}

export const shapeChanged = (d) =>
  !d.editing || d.rotation % 360 !== d.was.rotation % 360 || JSON.stringify(d.corners) !== JSON.stringify(d.was.corners)

export async function flatten(d) {
  if (!d.flat) {
    const flat = await warp(d.photo, d.corners)
    d.flat = shrink(flat, flat.width, flat.height, RESULT_MAX)
  }
  return d.flat
}

export async function saveDraft(d) {
  // Same photo, only edited: keep the stored original as it is.
  const keepPhoto = d.editing
  const done = rotate(await applyFilter(await flatten(d), d.filter), d.rotation)
  const [original, result, thumb] = await Promise.all([
    keepPhoto ? null : toBlob(d.photo, 0.9),
    toBlob(done),
    toBlob(shrink(done, done.width, done.height, 480), 0.82),
  ])
  return savePage({
    docId: d.docId, pageId: d.pageId, folderId: d.folderId,
    ...(!keepPhoto && { original }),
    // The AI page only fits the exact scan it was made from.
    ...(d.pageId && shapeChanged(d) && { ai: undefined, aiText: undefined }),
    result, thumb,
    corners: d.corners, rotation: d.rotation, filter: d.filter,
    w: done.width, h: done.height,
  })
}

// Used by "Many pages": finds the edges and saves without stopping at each screen.
export async function quickSave(photo, extra) {
  const found = await detect(photo, photo.width, photo.height)
  return saveDraft({ photo, corners: found || WHOLE, rotation: 0, filter: 'magic', flat: null, ...extra })
}
