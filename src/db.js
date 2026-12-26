import Dexie from 'dexie'
import { allText } from './ai/layout'
import { scanName } from './name'
import { getPrefix, namePref } from './prefs'

export const db = new Dexie('my-scans')
db.version(1).stores({
  folders: '++id, name',
  docs: '++id, name, folderId, updatedAt',
  // original = the photo, result = the finished page, thumb = small preview
  pages: '++id, docId, [docId+order]',
})

export const pagesOf = (docId) =>
  db.pages.where('[docId+order]').between([docId, Dexie.minKey], [docId, Dexie.maxKey]).toArray()

// The name the next new scan gets.
export const nextName = async (style = namePref.get()) =>
  scanName({ prefix: getPrefix(), style }, await db.docs.orderBy('name').keys())

// Adds a page, or replaces one when pageId is given. Makes the document if there is none yet.
// left = tells if the camera was closed before this photo was saved.
export async function savePage({ docId, pageId, folderId, left, ...page }) {
  const id = await db.transaction('rw', db.docs, db.pages, async () => {
    const now = Date.now()
    if (pageId) {
      const old = await db.pages.get(pageId)
      if (old) {
        await db.pages.update(pageId, page)
        await db.docs.update(old.docId, { updatedAt: now })
        return old.docId
      }
    }
    const doc = docId && (await db.docs.get(docId))
    if (docId && !doc && left?.()) return docId // the scan was deleted meanwhile: do not bring it back
    if (!doc) {
      docId = await db.docs.add({ name: await nextName(), folderId: folderId || 0, createdAt: now, updatedAt: now })
    }
    const last = (await pagesOf(docId)).at(-1)
    await db.pages.add({ ...page, docId, order: last ? last.order + 1 : 0 })
    await db.docs.update(docId, { updatedAt: now })
    return docId
  })
  navigator.storage?.persist?.().catch(() => {}) // asks the browser not to clear scans by itself
  return id
}

// Keeps the AI page next to the scan it was made from.
// edit = a change to an AI page. It is not saved over a newer AI page.
export const saveAi = (pageId, ai, aiText, edit = false) =>
  db.transaction('rw', db.docs, db.pages, async () => {
    const page = await db.pages.get(pageId)
    if (!page) return // deleted while the AI was reading it
    if (edit && page.ai?.made !== ai.made) return
    await db.pages.update(pageId, { ai, aiText })
    await touch(page.docId)
  })
export const markChecked = (pageId, ai) =>
  saveAi(pageId, { ...ai, checked: true, items: ai.items.map((t) => (t.unsure ? { ...t, unsure: [] } : t)) }, allText(ai.items), true)

// Changes to a scan. The date tells a backup which copy is newer.
const touch = (docId, more) => db.docs.update(docId, { ...more, updatedAt: Date.now() })
export const updateDoc = touch
export const deletePages = (docId, ids) =>
  db.transaction('rw', db.docs, db.pages, async () => {
    await db.pages.bulkDelete(ids)
    await touch(docId)
  })

export const reorderPages = (docId, ids) =>
  db.transaction('rw', db.docs, db.pages, async () => {
    await Promise.all(ids.map((id, order) => db.pages.update(id, { order })))
    await touch(docId)
  })

export const deleteDoc = (id) =>
  db.transaction('rw', db.docs, db.pages, async () => {
    await db.pages.where('docId').equals(id).delete()
    await db.docs.delete(id)
  })

// Scans inside go back to "All".
export const deleteFolder = (id) =>
  db.transaction('rw', db.docs, db.folders, async () => {
    await db.docs.where('folderId').equals(id).modify({ folderId: 0 })
    await db.folders.delete(id)
  })
