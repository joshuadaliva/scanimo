import { beforeEach, expect, test } from 'vitest'

const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const { DEFAULT_MODEL, canRead, getModel, getModels, setModel, setModels } = await import('../../src/prefs')
beforeEach(() => store.clear())

test('models that only make pictures or sound cannot read a page', () => {
  for (const m of ['gemini-nano-banana-3', 'gemini-nano-banana-2.1', 'gemini-transcribe-1', 'gemini-3.5-transcribe', 'gemini-3-pro-image', 'gemini-3-flash-tts', 'gemini-3-live']) expect(canRead(m), m).toBe(false)
})
test('models that read pages stay', () => {
  for (const m of ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-pro-latest', 'gemini-flash-latest', 'gemini-4-helium', 'gemini-4-hydrogen']) expect(canRead(m), m).toBe(true)
})
test('a list saved before the update is cleaned too', () => {
  setModels(['gemini-transcribe-1', 'gemini-3.6-flash', 'gemini-nano-banana-3', 'gemini-pro-latest'])
  expect(getModels()).toEqual(['gemini-3.6-flash', 'gemini-pro-latest'])
})
test('a wrong model that was chosen before goes back to the usual one', () => {
  setModel('gemini-nano-banana-3'); setModels(['gemini-nano-banana-3', 'gemini-pro-latest'])
  expect(getModel()).toBe(DEFAULT_MODEL)
  expect(getModels()).toEqual([DEFAULT_MODEL, 'gemini-pro-latest'])
})
test('a good model that was chosen stays', () => { setModel('gemini-pro-latest'); expect(getModel()).toBe('gemini-pro-latest') })
