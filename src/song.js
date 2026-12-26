// Fiesta, the song of Paper Stack. The phone makes it, so there is no file to load. It is 16 bars that go round without a gap.
// base = chords, bass and a light beat. day = the tune and the claps. night = the same tune on a music box.
export const ROOT = 523.25 // the notes of the game are in the same key
const BPM = 122
const BARS = 'C|G|Am|F|C|G|F|G|F|G|Em|Am|F|G|C|C G'
// Each bar: note:beats. 0 = quiet
const TUNE = [
  '76:.5 79:.5 79:.5 81:.5 79:1 76:1',
  '74:.5 76:.5 74:.5 71:.5 67:1 0:1',
  '72:.5 76:.5 76:.5 79:.5 76:1 72:1',
  '69:.5 72:.5 74:.5 72:.5 69:1 0:1',
  '76:.5 79:.5 79:.5 81:.5 79:1 76:1',
  '74:.5 76:.5 79:.5 83:.5 79:1 74:1',
  '81:.5 79:.5 77:.5 76:.5 74:.5 72:.5 74:.5 76:.5',
  '74:1.5 71:.5 67:1 0:1',
  '81:1 81:.5 84:.5 81:1 77:1',
  '79:1 79:.5 83:.5 79:1 74:1',
  '79:.5 76:.5 79:.5 83:.5 79:1 76:1',
  '76:.5 79:.5 81:.5 84:.5 81:2',
  '81:.5 84:.5 81:.5 77:.5 72:1 77:1',
  '79:.5 83:.5 79:.5 74:.5 71:1 74:1',
  '76:.5 79:.5 84:1 79:.5 76:.5 79:1',
  '84:1.5 0:.5 67:.5 69:.5 71:.5 74:.5',
]
// Four strings like a ukulele, and the bass note
const CHORDS = { C: [[67, 60, 64, 72], 48], G: [[67, 62, 67, 71], 43], Am: [[69, 60, 64, 69], 45], F: [[69, 60, 65, 69], 41], Em: [[67, 64, 67, 71], 40] }

export function makeSong(rate = 32000) {
  const BEAT = 60 / BPM, N = Math.round(64 * BEAT * rate), hz = (m) => 440 * 2 ** ((m - 69) / 12)
  let seed = 7
  const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const base = new Float32Array(N), day = new Float32Array(N), night = new Float32Array(N)
  const add = (to, beat, sound, loud, late = 0) => { const at = Math.round((beat * BEAT + late + R() * 0.004) * rate) + N; for (let i = 0; i < sound.length; i++) to[(at + i) % N] += sound[i] * loud }
  const kept = new Map(), once = (key, make) => { if (!kept.has(key)) kept.set(key, make()); return kept.get(key) }
  const make = (long, f) => { const o = new Float32Array(Math.round(rate * long)); for (let i = 0; i < o.length; i++) o[i] = f(i / rate, i) * Math.min(1, (long - i / rate) / 0.02); return o }
  const string = (m, soft, long) => once(`s${m}.${soft}.${long}`, () => {
    const f = hz(m), size = rate / f - 0.5, n = Math.floor(size), part = size - n, buf = new Float32Array(n + 2), len = Math.round(rate * long), keep = 0.5 ** (1 / (f * long * 0.2))
    let low = 0, sum = 0, top = 0
    for (let i = 0; i < n + 2; i++) { low += (R() * 2 - 1 - low) * soft; buf[i] = low; sum += low }
    for (let i = 0; i < n + 2; i++) buf[i] -= sum / (n + 2)
    const pick = Math.round(n * 0.27), line = new Float32Array(len + n + 3); for (let i = 0; i < n + 2; i++) line[i] = buf[i] - 0.6 * buf[(i + pick) % (n + 2)]
    for (let i = n + 2; i < line.length; i++) { const at = (k) => line[i - n - k] * (1 - part) + line[i - n - 1 - k] * part; line[i] = keep * 0.5 * (at(0) + at(1)) }
    const o = line.slice(0, len); for (let i = 0; i < len; i++) { o[i] *= Math.min(1, (len - i) / (rate * 0.04)); top = Math.max(top, Math.abs(o[i])) }
    return o.map((v) => v / top)
  })
  // A few pure tones: [how many times the note, loudness, seconds]
  const bell = (key, m, tones, long) => once(key + m, () => make(long, (t) => { let v = 0; for (const [k, a, d] of tones) if (hz(m) * k < rate * 0.45) v += a * Math.sin(2 * Math.PI * hz(m) * k * t) * Math.exp(-t / d); return v * Math.min(1, t / 0.002) }))
  const whistle = (m, long) => once(`w${m}.${long}`, () => { let a = 0, n = 0; const f = hz(m), len = long * BEAT * 0.92 + 0.05; return make(len, (t) => { a += (2 * Math.PI * f * (1 - 0.05 * Math.exp(-t / 0.018) + 0.006 * Math.sin(2 * Math.PI * 5.6 * t) * Math.min(1, t / 0.25))) / rate; n += (R() * 2 - 1 - n) * 0.35; return (Math.sin(a) + 0.09 * Math.sin(2 * a) + n * 0.045) * Math.min(1, t / 0.022) * Math.min(1, (len - t) / 0.06) * 0.8 }) })
  const glock = (m) => bell('g', m, [[1, 0.7, 0.55], [2.76, 0.28, 0.2], [5.4, 0.14, 0.07]], 1.4)
  const box = (m) => bell('b', m, [[1, 0.8, 0.8], [2, 0.14, 0.4], [4, 0.18, 0.2]], 2)
  const low = (m) => bell('l', m, [[1, 1, 0.22], [2, 0.6, 0.18], [3, 0.28, 0.1], [4, 0.1, 0.06]], 0.6)
  let p = 0
  const kick = once('kick', () => { let a = 0; return make(0.2, (t) => { a += (2 * Math.PI * (58 + 110 * Math.exp(-t / 0.018))) / rate; return Math.sin(a) * Math.exp(-t / 0.06) }) })
  const clap = once('clap', () => { let l = 0, h = 0; return make(0.2, (t) => { const v = R() * 2 - 1; l += (v - l) * 0.42; h += (l - h) * 0.12; const burst = t < 0.011 ? Math.exp(-t / 0.003) : t < 0.022 ? Math.exp(-(t - 0.011) / 0.003) : Math.exp(-(t - 0.022) / 0.032); return (l - h) * burst * 1.5 }) })
  const shake = (d) => once(`h${d}`, () => make(0.09, (t) => { const v = R() * 2 - 1, o = (v - p) * 0.5; p = v; return o * Math.min(1, t / 0.006) * Math.exp(-t / d) }))
  const jingle = once('j', () => make(0.16, (t) => { let v = 0; for (const f of [5210, 6480, 7730, 9120, 10950]) v += Math.sin(2 * Math.PI * f * t + f); return v * 0.2 * Math.exp(-t / 0.035) }))
  const pad = (m, long) => once(`o${m}.${long}`, () => make(long, (t) => (Math.sin(2 * Math.PI * hz(m) * 0.998 * t) + Math.sin(2 * Math.PI * hz(m) * 1.002 * t) + 0.2 * Math.sin(4 * Math.PI * hz(m) * t)) * 0.45 * Math.min(1, t / 0.12) * Math.min(1, (long - t) / 0.3)))
  const strum = (to, beat, notes, up, loud) => (up ? [...notes].reverse() : notes).forEach((m, i) => add(to, beat, string(m, 0.75, 0.75), loud * (i && i < 3 ? 0.85 : 1), i * (up ? 0.007 : 0.011)))

  BARS.split('|').forEach((bar, b) => {
    const at = b * 4, two = bar.split(' '), chord = (beat) => CHORDS[two[beat < 2 ? 0 : two.length - 1]]
    for (const [k, up, l] of [[0, 0, 1], [1, 0, 0.75], [1.5, 1, 0.7], [2.5, 1, 0.8], [3, 0, 0.9], [3.5, 1, 0.65]]) strum(base, at + k, chord(k)[0], up, 0.2 * l)
    for (const [k, n, l] of [[0, 0, 1], [1.5, 0, 0.6], [2, 7, 0.9], [3, 0, 0.7], [3.5, 7, 0.6]]) add(base, at + k, low(chord(k)[1] + n), 0.3 * l)
    for (const k of [0, 2]) add(base, at + k, kick, 0.5)
    for (let k = 0; k < 8; k++) add(base, at + k / 2, shake(k % 2 ? 0.02 : 0.011), k % 2 ? 0.16 : 0.09)
    for (const k of [1, 3]) { add(day, at + k, clap, 0.42); add(day, at + k, jingle, 0.13) }
    if (b % 4 === 3) add(day, at + 3.5, clap, 0.3)
    for (const [from, c] of two.map((n, i) => [i * 2, CHORDS[n]])) for (const m of c[0].slice(1)) add(night, at + from, pad(m, (4 / two.length) * BEAT + 0.15), 0.05)
    for (const k of [1, 3]) add(night, at + k, jingle, 0.06)
  })
  TUNE.forEach((bar, b) => { let at = b * 4; for (const s of bar.split(' ')) { const [m, long] = s.split(':').map(Number); if (m) {
    const loud = 0.92 + R() * 0.16
    add(day, at, whistle(m, long), 0.25 * loud)
    add(day, at, glock(m + (m < 79 ? 12 : 0)), 0.13 * loud)
    if (b > 7 && long >= 1) { const c = CHORDS[BARS.split('|')[b].split(' ')[0]][0].map((x) => x % 12); let q = m - 3; while (!c.includes(q % 12)) q--; add(day, at, whistle(q, long), 0.13) } // a second voice below
    add(night, at, box(m + (m < 77 ? 12 : 0)), 0.2 * loud)
  } at += long } })
  // A small room. Two rounds, so the end rings into the start.
  const room = (x, wet) => {
    const out = new Float32Array(N), combs = [0.0253, 0.0311, 0.0371, 0.0411].map((s) => ({ b: new Float32Array(Math.round(s * rate)), i: 0, l: 0 })), all = [0.005, 0.0017].map((s) => ({ b: new Float32Array(Math.round(s * rate)), i: 0 }))
    for (let k = 0; k < N * 2; k++) { const v = x[k % N]; let w = 0; for (const c of combs) { const o = c.b[c.i]; c.l += (o - c.l) * 0.6; c.b[c.i] = v + c.l * 0.68; c.i = (c.i + 1) % c.b.length; w += o * 0.25 } for (const a of all) { const o = a.b[a.i], q = w + o * 0.5; a.b[a.i] = q; w = o - q * 0.5; a.i = (a.i + 1) % a.b.length } if (k >= N) out[k - N] = v + w * wet }
    return out
  }
  return { rate, base: room(base, 0.1), day: room(day, 0.17), night: room(night, 0.35) }
}
