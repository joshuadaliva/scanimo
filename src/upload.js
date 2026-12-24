import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { readPhoto } from './cv'
import { quickSave, startDraft } from './draft'

// One photo opens "Adjust corners". Several photos are cropped and saved together.
export function usePhotoUpload(target) {
  const go = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function start(files) {
    if (!files.length || busy) return
    setBusy(true)
    setError('')
    let docId = target.docId
    try {
      if (files.length === 1 || target.pageId) {
        await startDraft(await readPhoto(files[0]), target)
        go('/crop')
        return
      }
      for (const f of files) docId = await quickSave(await readPhoto(f), { ...target, docId })
      go(`/doc/${docId}`)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return { start, busy, error, clear: () => setError('') }
}
