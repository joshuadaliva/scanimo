// Small settings, kept on this device only.
const get = (k, d) => { try { return localStorage.getItem(k) ?? d } catch { return d } }
const set = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch { /* private mode */ } }

// Sizes in points (72 points = 1 inch).
export const PAPERS = {
  a4: { name: 'A4', note: '210 × 297', unit: 'mm', w: 595.28, h: 841.89 },
  letter: { name: 'Letter', full: 'Letter (short)', note: '8.5 × 11', unit: 'in', w: 612, h: 792 },
  long: { name: 'Long', full: 'Folio (long)', note: '8.5 × 13', unit: 'in', w: 612, h: 936 },
  legal: { name: 'Legal', note: '8.5 × 14', unit: 'in', w: 612, h: 1008 },
  a5: { name: 'A5', note: '148 × 210', unit: 'mm', w: 419.53, h: 595.28 },
}
export const DEFAULT_MODEL = 'gemini-3.6-flash'
const STARTER = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']

export const getKey = () => get('gemini-key', '')
export const setKey = (v) => {
  if (v.trim() !== getKey()) setKeyWorks(null) // a new key has to pass its own test
  set('gemini-key', v.trim())
}
// True once Google accepted the saved key. AI scan stays off until then.
export const keyWorks = () => !!getKey() && get('gemini-key-works', '') === 'yes'
export const setKeyWorks = (ok) => set('gemini-key-works', ok ? 'yes' : ok === false ? 'no' : '') // null = not tested
export const keyState = () => (!getKey() ? 'none' : { yes: 'ok', no: 'bad' }[get('gemini-key-works', '')] || 'untested')
// Models that can read a picture and answer in text. The others make pictures, sound or video, or only listen.
const SKIP = /image|banana|tts|audio|speech|transcri|translat|music|live|embedding|robotics|computer|research|omni|veo|lyria|learnlm|customtools/
export const canRead = (name) => !SKIP.test(name)
export const getModel = () => { const m = get('gemini-model', DEFAULT_MODEL); return canRead(m) ? m : DEFAULT_MODEL }
export const setModel = (v) => set('gemini-model', v)
export const getPaper = () => (PAPERS[get('paper', 'a4')] ? get('paper', 'a4') : 'a4')
export const setPaper = (v) => set('paper', v)

// How new scans are made and named, and how they are exported.
const oneOf = (k, list, d) => ({ get: () => (list.includes(get(k, d)) ? get(k, d) : d), set: (v) => set(k, v) })
export const filterPref = oneOf('filter', ['original', 'magic', 'gray', 'bw'], 'magic')
export const qualityPref = oneOf('quality', ['small', 'balanced', 'best'], 'balanced')
export const exportPref = oneOf('export', ['pdf', 'docx', 'jpg'], 'pdf')
export const namePref = oneOf('name-style', ['date', 'time', 'number'], 'date')
// Kept in quotes, so an empty start is remembered too.
export const getPrefix = () => { try { return String(JSON.parse(get('name-prefix', '"Scan"'))) } catch { return 'Scan' } }
export const setPrefix = (v) => set('name-prefix', JSON.stringify(v))

export const getLastBackup = () => Number(get('last-backup', 0))
export const setLastBackup = () => set('last-backup', String(Date.now()))
export const setModels = (list) => set('gemini-models', JSON.stringify(list))
export function getModels() {
  let list = STARTER
  try { list = JSON.parse(get('gemini-models', '')) || STARTER } catch { /* not loaded yet */ }
  list = list.filter(canRead) // a list from before may still have them
  const now = getModel()
  return list.includes(now) ? list : [now, ...list]
}
