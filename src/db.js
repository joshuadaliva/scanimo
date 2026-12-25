import Dexie from 'dexie'
import { allText } from './ai/layout'

export const db = new Dexie('my-scans')
db.version(1).stores({
  folders: '++id, name',
  docs: '++id, name, folderId, updatedAt',
  // original = the photo, result = the finished page, thumb = small preview
  pages: '++id, docId, [docId+order]',
})
// formats = the user's own templates: a page whose words get replaced
db.version(2).stores({ formats: '++id, name, createdAt' })

export const pagesOf = (docId) =>
  db.pages.where('[docId+order]').between([docId, Dexie.minKey], [docId, Dexie.maxKey]).toArray()

const defaultName = () =>
  'Scan ' + new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// Adds a page, or replaces one when pageId is given. Makes the document if there is none yet.
export async function savePage({ docId, pageId, folderId, ...page }) {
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
    if (!docId || !(await db.docs.get(docId))) {
      docId = await db.docs.add({ name: defaultName(), folderId: folderId || 0, createdAt: now, updatedAt: now })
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
export async function saveAi(pageId, ai, aiText) {
  let made
  await db.transaction('rw', db.docs, db.pages, async () => {
    await db.pages.update(pageId, { ai, aiText })
    const page = await db.pages.get(pageId)
    made = page.made
    await touch(page.docId)
  })
  if (made) refreshPicture(pageId, ai)
}
// A page made by the app has no photo. Its picture is drawn again after a change.
const drawing = new Map()
async function refreshPicture(pageId, ai) {
  const turn = {}
  drawing.set(pageId, turn)
  try {
    const { drawPage } = await import('./ai/made')
    const look = await drawPage(ai)
    if (drawing.get(pageId) === turn) await db.pages.update(pageId, look)
  } catch { /* the old picture stays, the page itself is saved */ }
}

// A new scan from pages the app made, or new pages for one that is already there.
export const saveMade = ({ docId, name, folderId, pages, made }) =>
  db.transaction('rw', db.docs, db.pages, async () => {
    const now = Date.now()
    if (docId && (await db.docs.get(docId))) {
      await db.pages.where('docId').equals(docId).delete()
      await db.docs.update(docId, { made, updatedAt: now })
    } else docId = await db.docs.add({ name, folderId: folderId || 0, createdAt: now, updatedAt: now, made })
    const ids = await db.pages.bulkAdd(pages.map((p, order) => ({ ...p, docId, order, made: true, filter: 'original', rotation: 0, aiText: allText(p.ai.items) })), { allKeys: true })
    return { docId, ids }
  })

export const saveFormat = (format) => { const now = Date.now(); return db.formats.add({ ...format, createdAt: now, updatedAt: now }) }
export const renameFormat = (id, name) => db.formats.update(id, { name, updatedAt: Date.now() })
export const markChecked = (pageId, ai) =>
  saveAi(pageId, { ...ai, checked: true, items: ai.items.map((t) => (t.unsure ? { ...t, unsure: [] } : t)) }, allText(ai.items))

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
