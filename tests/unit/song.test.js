import { beforeAll, expect, test } from 'vitest'
import { ROOT, makeSong } from '../../src/song'

const RATE = 16000 // the same song, made faster
let song
beforeAll(() => { song = makeSong(RATE) }, 60000)
const loudest = (a) => a.reduce((n, v) => Math.max(n, Math.abs(v)), 0)
const power = (a, from, to) => { let n = 0; for (let i = from; i < to; i++) n += a[i] * a[i]; return Math.sqrt(n / (to - from)) }

test('three layers of the same length: 16 bars of 4 beats at 122 beats a minute', () => {
  for (const k of ['base', 'day', 'night']) expect(song[k].length).toBe(Math.round((64 * 60 / 122) * RATE))
  expect(song.rate).toBe(RATE)
})
test('every number is a real one', () => { for (const k of ['base', 'day', 'night']) expect(song[k].every(Number.isFinite)).toBe(true) })
test('it is never too loud for the phone, by day and by night', () => {
  const mix = (a, b, k) => loudest(a.map((v, i) => (v + b[i] * k) * 0.42))
  expect(mix(song.base, song.day, 1)).toBeLessThan(0.95)
  expect(mix(song.base, song.night, 1.2)).toBeLessThan(0.95)
})
test('no bar is silent, and the end goes over into the start', () => {
  const bar = song.day.length / 16
  for (const k of ['base', 'day', 'night']) for (let b = 0; b < 16; b++) expect(power(song[k], Math.floor(b * bar), Math.floor((b + 1) * bar))).toBeGreaterThan(0.005)
  for (const k of ['base', 'day', 'night']) {
    const a = song[k], usual = a.slice(1).reduce((n, v, i) => Math.max(n, Math.abs(v - a[i])), 0)
    expect(Math.abs(a[0] - a.at(-1))).toBeLessThanOrEqual(usual) // no click
  }
})
test('the same every time, and in the key of the notes in the game', () => {
  expect(ROOT).toBeCloseTo(440 * 2 ** (3 / 12), 1) // C
  const again = makeSong(RATE)
  expect(again.day.every((v, i) => v === song.day[i])).toBe(true)
}, 60000)
