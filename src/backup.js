// All scans in one .zip. The pages inside are normal JPGs, so it also opens on a computer.
import { db } from './db'
import { makeZip, readZip } from './zip'

const BLOBS = ['original', 'result', 'thumb']

export async function makeBackup(onProgress) {
  const [folders, docs, pages, formats] = await Promise.all([db.folders.toArray(), db.docs.toArray(), db.pages.toArray(), db.formats.toArray()])
  const files = []
  const saved = formats.map((f) => ({ ...f, items: f.items.map((t) => {
    if (!t.blob) return t
    const name = `templates/${f.id}-${t.id}.jpg`
    files.push([name, t.blob])
    return { ...t, blob: name }
  }) }))
  const list = pages.map((p) => {
    const out = { ...p }
    const base = `pages/${p.docId}-${p.id}`
    for (const k of BLOBS) if (p[k]) files.push([(out[k] = `${base}-${k}.jpg`), p[k]])
    if (p.ai) {
      out.ai = { ...p.ai, items: p.ai.items.map((t) => {
        if (!t.blob) return t
        const name = `${base}-${t.id}.jpg`
        files.push([name, t.blob])
        return { ...t, blob: name }
      }) }
    }
    return out
  })
  const data = { app: 'scanimo', version: 1, madeAt: Date.now(), folders, docs, pages: list, formats: saved }
  const blob = await makeZip([['scanimo.json', JSON.stringify(data)], ...files], 'application/zip', onProgress)
  const d = new Date()
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  return new File([blob], `Scanimo backup ${day}.zip`, { type: 'application/zip' })
}

// Adds what is missing and never deletes. A scan that is already here is only replaced by a newer one.
export async function restoreBackup(file) {
  const files = await readZip(file)
  let data
  try { data = JSON.parse(await files.get('scanimo.json').text()) } catch { /* handled below */ }
  if (data?.app !== 'scanimo' || !Array.isArray(data.docs) || !Array.isArray(data.pages)) throw new Error('This is not a Scanimo backup file, or it is damaged.')

  // Copied out of the backup first, because the browser forgets the file later.
  const load = async (name) => {
    const b = files.get(name)
    if (!b) throw new Error('A page is missing in this backup. Nothing was restored from it.')
    return new Blob([await b.arrayBuffer()], { type: 'image/jpeg' })
  }
  const count = { added: 0, updated: 0, same: 0, templates: 0 }
  const here = await db.folders.toArray()
  const folderOf = new Map()
  for (const f of data.folders || []) {
    const match = here.find((x) => x.name === f.name)
    folderOf.set(f.id, match ? match.id : await db.folders.add({ name: f.name }))
  }
  for (const doc of data.docs) {
    const { id, ...rest } = doc
    const old = await db.docs.filter((d) => d.createdAt === doc.createdAt).first()
    if (old && old.updatedAt >= doc.updatedAt) { count.same++; continue }
    const pages = []
    for (const p of data.pages.filter((x) => x.docId === id)) {
      const { id: _, ...page } = p
      for (const k of BLOBS) if (page[k]) page[k] = await load(page[k])
      if (page.ai) page.ai = { ...page.ai, items: await Promise.all(page.ai.items.map(async (t) => (t.blob ? { ...t, blob: await load(t.blob) } : t))) }
      pages.push(page)
    }
    await db.transaction('rw', db.docs, db.pages, async () => {
      const entry = { ...rest, folderId: folderOf.get(doc.folderId) || 0 }
      let docId = old?.id
      if (docId) {
        await db.docs.update(docId, entry)
        await db.pages.where('docId').equals(docId).delete()
      } else docId = await db.docs.add(entry)
      await db.pages.bulkAdd(pages.map((p) => ({ ...p, docId })))
    })
    count[old ? 'updated' : 'added']++
  }
  // Older backups have no templates.
  for (const { id, ...f } of Array.isArray(data.formats) ? data.formats : []) {
    const old = await db.formats.filter((x) => x.createdAt === f.createdAt).first()
    if (old && old.updatedAt >= f.updatedAt) continue
    const items = await Promise.all(f.items.map(async (t) => (t.blob ? { ...t, blob: await load(t.blob) } : t)))
    await db.formats.put({ ...f, items, ...(old && { id: old.id }) })
    count.templates++
  }
  return count
}
