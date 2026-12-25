import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: (k) => (k === 'gemini-key' ? 'test-key' : null), setItem() {}, removeItem() {} })
vi.stubGlobal('FileReader', class { readAsDataURL() { this.result = 'data:image/jpeg;base64,AAAA'; queueMicrotask(() => this.onload()) } })
const { readPage, thinking } = await import('../../src/ai/gemini')

const sent = []
let answers
beforeEach(() => {
  sent.length = 0
  vi.stubGlobal('fetch', async (url, o) => {
    sent.push(JSON.parse(o.body).generationConfig)
    const a = answers.shift()
    return { ok: !a.error, status: a.error || 200, json: async () => (a.error ? { error: { message: a.message } } : { candidates: [{ content: { parts: [{ text: '{"texts":[]}' }] } }] }) }
  })
})
afterEach(() => vi.useRealTimers())
const ok = {}
const read = (model) => readPage(new Blob(['x']), model, new AbortController().signal)

test('which models are asked to think less', () => {
  expect(thinking('gemini-3.6-flash')).toEqual({ thinkingLevel: 'low' })
  expect(thinking('gemini-3.1-pro-preview')).toEqual({ thinkingLevel: 'low' })
  expect(thinking('gemini-flash-latest')).toEqual({ thinkingLevel: 'low' })
  expect(thinking('gemini-2.5-pro')).toEqual({ thinkingBudget: 512 })
  expect(thinking('gemini-3.5-flash-lite')).toBeNull() // already as fast as it gets
  expect(thinking('gemini-2.5-flash-lite')).toBeNull()
  expect(thinking('gemini-2.0-flash')).toBeNull()
})
test('low thinking is sent', async () => {
  answers = [ok]
  expect(await read('gemini-3.6-flash')).toEqual({ texts: [] })
  expect(sent[0].thinkingConfig).toEqual({ thinkingLevel: 'low' })
})
test('Lite: no thinking setting is sent', async () => {
  answers = [ok]
  await read('gemini-3.5-flash-lite')
  expect(sent[0]).not.toHaveProperty('thinkingConfig')
})
test('a model that refuses the setting is asked again without it, and this is remembered', async () => {
  answers = [{ error: 400, message: 'Thinking level is not supported for this model.' }, ok, ok]
  await read('gemini-9-a')
  await read('gemini-9-a')
  expect(sent.map((s) => 'thinkingConfig' in s)).toEqual([true, false, false])
})
test('an older model gets the older way to ask for JSON', async () => {
  answers = [{ error: 400, message: 'Unknown name "responseFormat"' }, ok]
  await read('gemini-9-b')
  expect(sent[1]).toHaveProperty('responseJsonSchema')
  expect(sent[1].thinkingConfig).toEqual({ thinkingLevel: 'low' })
})
test('an unclear refusal: every way is tried, then the error is shown', async () => {
  answers = Array.from({ length: 4 }, () => ({ error: 400, message: 'Invalid argument' }))
  await expect(read('gemini-9-c')).rejects.toThrow('Gemini could not do this')
  expect(sent).toHaveLength(4)
})
test('limit and bad key are told apart', async () => {
  answers = [{ error: 429, message: 'quota' }]
  await expect(read('gemini-9-d')).rejects.toMatchObject({ kind: 'limit' })
  answers = [{ error: 400, message: 'API key not valid' }]
  await expect(read('gemini-9-d')).rejects.toMatchObject({ kind: 'key' })
})
