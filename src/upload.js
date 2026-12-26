import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { readPhoto } from './cv'
import { quickSave, startDraft } from './draft'

// One photo opens "Adjust corners". Several photos are cropped and saved together.
// from = the name of the screen that uses it, for the back button
export function usePhotoUpload(target, from) {
  const go = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function start(files) {
    if (!files.length || busy) return
    setBusy(true)
    setError('')
    let docId = target.docId
    let saved = 0
    let stopped = ''
    const bad = []
    try {
      if (files.length === 1 || target.pageId) {
        await startDraft(await readPhoto(files[0]), target)
        go('/crop', { state: { from } })
        return
      }
      for (const f of files) {
        let photo
        try { photo = await readPhoto(f) } catch { bad.push(f.name); continue }
        try {
          docId = await quickSave(photo, { ...target, docId })
          saved++
        } catch (e) {
          stopped = e.name === 'QuotaExceededError' ? 'This phone is out of space.' : e.message
          break
        }
      }
      if (!saved) throw new Error(stopped || 'These files are not photos the app can open. Try JPG or PNG.')
      const note = stopped ? `Only ${saved} of ${files.length} photos were added. ${stopped}`
        : bad.length === 1 ? `“${bad[0]}” could not be opened, so it was skipped. The other photos were added.`
          : bad.length ? `${bad.length} files could not be opened, so they were skipped: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}` : ''
      go(`/doc/${docId}`, { state: { note } })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return { start, busy, error, clear: () => setError('') }
}
