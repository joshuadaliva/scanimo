import { beforeEach, expect, test, vi } from 'vitest'

const store = new Map()
vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) })
const p = await import('../../src/prefs')
const { scanName } = await import('../../src/name')
beforeEach(() => store.clear())

const now = new Date(2026, 0, 5, 9, 7)
const name = (prefix, style, names = []) => scanName({ prefix, style }, names, now)

test('names: date, date and time, number', () => {
  expect(name('Scan', 'date')).toBe('Scan 2026-01-05')
  expect(name('Scan', 'time')).toBe('Scan 2026-01-05 09.07')
  expect(name('Scan', 'number')).toBe('Scan 001')
})
test('names: empty start, or only spaces', () => {
  expect(name('', 'date')).toBe('2026-01-05')
  expect(name('   ', 'number')).toBe('001')
})
test('names: the same name is never used twice', () => {
  expect(name('Scan', 'date', ['Scan 2026-01-05'])).toBe('Scan 2026-01-05 (2)')
  expect(name('Scan', 'date', ['Scan 2026-01-05', 'Scan 2026-01-05 (2)'])).toBe('Scan 2026-01-05 (3)')
})
test('names: the number goes on after the highest, only for the same start', () => {
  expect(name('Scan', 'number', ['Scan 001', 'Scan 007', 'Bill 050', 'Scan 2026-01-05', 'Scan 9 pages'])).toBe('Scan 008')
  expect(name('Scan', 'number', ['Scan 999'])).toBe('Scan 1000')
  expect(name('A+B (x)', 'number', ['A+B (x) 004'])).toBe('A+B (x) 005')
  expect(name('', 'number', ['003', 'Scan 010'])).toBe('004')
})
test('defaults are what the app did before', () => {
  expect([p.filterPref.get(), p.qualityPref.get(), p.exportPref.get(), p.getPaper(), p.getPrefix()]).toEqual(['magic', 'balanced', 'pdf', 'a4', 'Scan'])
})
test('choices are remembered, unknown ones are ignored', () => {
  p.filterPref.set('gray'); p.qualityPref.set('best'); p.exportPref.set('docx'); p.setPaper('a5')
  expect([p.filterPref.get(), p.qualityPref.get(), p.exportPref.get(), p.getPaper()]).toEqual(['gray', 'best', 'docx', 'a5'])
  store.set('filter', 'neon'); store.set('quality', '9'); store.set('paper', 'a0')
  expect([p.filterPref.get(), p.qualityPref.get(), p.getPaper()]).toEqual(['magic', 'balanced', 'a4'])
})
test('an empty name start is remembered, damaged data is not used', () => {
  p.setPrefix('')
  expect(p.getPrefix()).toBe('')
  store.set('name-prefix', '{oops')
  expect(p.getPrefix()).toBe('Scan')
})
test('key: none, not tested, works, refused, changed again, removed', () => {
  expect(p.keyState()).toBe('none')
  p.setKey('abc'); expect(p.keyState()).toBe('untested')
  p.setKeyWorks(true); expect([p.keyState(), p.keyWorks()]).toEqual(['ok', true])
  p.setKeyWorks(false); expect([p.keyState(), p.keyWorks()]).toEqual(['bad', false])
  p.setKey('abcd'); expect(p.keyState()).toBe('untested')
  p.setKeyWorks(true); p.setKey(''); expect([p.keyState(), p.keyWorks()]).toEqual(['none', false])
})
