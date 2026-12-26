// The picture for the AI. A tilted table is read wrong, so the lines are made straight first; the saved scan stays as it is.
// scan = the straight page in full size, or null when it was straight already.
import { readPhoto, shrink, straighten, toBlob } from '../cv'

export async function preparePage(result) {
  const photo = await readPhoto(result)
  const flat = await straighten(photo).catch(() => null)
  return { scan: flat && (await toBlob(flat, 0.92)), jpg: await toBlob(shrink(flat || photo, photo.width, photo.height, 2200), 0.88) }
}
