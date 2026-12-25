// Small settings, kept on this device only.
const get = (k, d) => { try { return localStorage.getItem(k) ?? d } catch { return d } }
const set = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch { /* private mode */ } }

// Sizes in points (72 points = 1 inch).
export const PAPERS = {
  a4: { name: 'A4', note: '210 × 297', w: 595.28, h: 841.89 },
  letter: { name: 'Letter', note: '8.5 × 11', w: 612, h: 792 },
  long: { name: 'Long', note: '8.5 × 13', w: 612, h: 936 },
  legal: { name: 'Legal', note: '8.5 × 14', w: 612, h: 1008 },
}
export const DEFAULT_MODEL = 'gemini-3.6-flash'
const STARTER = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']

export const getKey = () => get('gemini-key', '')
export const setKey = (v) => {
  if (v.trim() !== getKey()) setKeyWorks(false) // a new key has to pass its own test
  set('gemini-key', v.trim())
}
// True once Google accepted the saved key. AI scan stays off until then.
export const keyWorks = () => !!getKey() && get('gemini-key-works', '') === 'yes'
export const setKeyWorks = (ok) => set('gemini-key-works', ok ? 'yes' : '')
export const getModel = () => get('gemini-model', DEFAULT_MODEL)
export const setModel = (v) => set('gemini-model', v)
export const getPaper = () => (PAPERS[get('paper', 'a4')] ? get('paper', 'a4') : 'a4')
export const setPaper = (v) => set('paper', v)
export const getLastBackup = () => Number(get('last-backup', 0))
export const setLastBackup = () => set('last-backup', String(Date.now()))
export const setModels = (list) => set('gemini-models', JSON.stringify(list))
export function getModels() {
  let list = STARTER
  try { list = JSON.parse(get('gemini-models', '')) || STARTER } catch { /* not loaded yet */ }
  const now = getModel()
  return list.includes(now) ? list : [now, ...list]
}
