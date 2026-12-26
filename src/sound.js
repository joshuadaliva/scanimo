// The sounds and the music of Paper Stack. They are made by the phone itself, so there are no files to load.
import { ROOT } from './song'

const isOn = (key) => { try { return localStorage.getItem(key) !== 'off' } catch { return true } }
const setOn = (key, on) => { try { on ? localStorage.removeItem(key) : localStorage.setItem(key, 'off') } catch { /* private mode */ } }
export const soundOn = () => isOn('game-sound')
export const setSound = (on) => setOn('game-sound', on)
export const musicOn = () => isOn('game-music')

let audio, hiss
// Phones only allow sound after a tap, so this is called from one.
export function wake() {
  if (!soundOn() && !musicOn()) return
  try {
    if (!audio) {
      if (navigator.audioSession) navigator.audioSession.type = 'ambient' // does not stop the user's music
      audio = new AudioContext()
    }
    audio.resume().catch(() => {}) // also when it says it runs: it may be about to stop
  } catch { audio = null /* no sound on this phone */ }
}
export function rest() {
  stopMusic()
  if (audio && audio.state !== 'closed') audio.suspend().catch(() => {})
}

// ---- Music
const LOUD = 0.42, QUIET = 0.16 // quiet = the round is over
let song // a promise of { base, day, night }, once it was asked for
let playing = null // { out, day, night, sources }
let wanted = false // the game is open
let mood = { night: 0, quiet: false }

// Making the song takes a few seconds on a slow phone, so it can be asked for before the game opens.
export function prepareSong() {
  if (!musicOn()) return
  song ||= new Promise((ok, no) => {
    const w = new Worker(new URL('./song-worker.js', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }) => {
      w.terminate()
      try {
        const made = {}
        for (const k of ['base', 'day', 'night']) {
          made[k] = new AudioBuffer({ length: data[k].length, numberOfChannels: 1, sampleRate: data.rate })
          made[k].copyToChannel(data[k], 0)
        }
        ok(made)
      } catch (e) { no(e) }
    }
    w.onerror = (e) => { e.preventDefault?.(); w.terminate(); no(new Error('no song')) }
    w.postMessage(0)
  })
  song.catch(() => { song = null }) // the game goes on without it, and tries again the next time
  return song
}
export function startMusic() {
  wanted = true
  if (!musicOn()) return
  wake()
  prepareSong().then(begin, () => {})
}
export function stopMusic() {
  wanted = false
  hush()
}
export function setMusic(on) {
  setOn('game-music', on)
  if (on) startMusic()
  else hush()
}
// night 0..1: the band becomes a music box, high up in the sky.
export function setMood(next) {
  mood = next
  if (!playing) return
  const t = audio.currentTime
  playing.out.gain.setTargetAtTime(mood.quiet ? QUIET : LOUD, t, 0.25)
  playing.day.gain.setTargetAtTime(1 - mood.night, t, 0.8)
  playing.night.gain.setTargetAtTime(mood.night * 1.2, t, 0.8)
}
function begin(made) {
  if (playing || !wanted || !musicOn() || !audio) return
  try {
    const gain = (v, to) => { const g = audio.createGain(); g.gain.value = v; g.connect(to); return g }
    const out = gain(0, audio.destination), at = audio.currentTime + 0.05
    const layers = { base: out, day: gain(1 - mood.night, out), night: gain(mood.night * 1.2, out) }
    const sources = Object.keys(layers).map((k) => {
      const s = audio.createBufferSource()
      s.buffer = made[k]
      s.loop = true
      s.connect(layers[k])
      s.start(at)
      return s
    })
    playing = { out, day: layers.day, night: layers.night, sources }
    setMood(mood)
  } catch { playing = null }
}
function hush() {
  if (!playing) return
  const { out, sources } = playing
  playing = null
  try {
    out.gain.setTargetAtTime(0, audio.currentTime, 0.05)
    sources.forEach((s) => s.stop(audio.currentTime + 0.3))
  } catch { /* it was over already */ }
}
// No music from an app that is not on the screen.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (!wanted || !audio) return
  if (document.hidden) audio.suspend().catch(() => {})
  else wake()
})

// ---- Sounds

const ready = () => soundOn() && audio && audio.state !== 'closed' && !document.hidden
// Gets loud at once and fades out in length seconds.
function fade(at, loud, length) {
  const g = audio.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(loud, at + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, at + length)
  g.connect(audio.destination)
  return g
}
function tone(from, to, at, length, loud, type = 'sine') {
  const o = audio.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(from, at)
  if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + length)
  o.connect(fade(at, loud, length))
  o.start(at)
  o.stop(at + length + 0.02)
}
function paper(at) {
  if (!hiss) {
    hiss = audio.createBuffer(1, Math.round(audio.sampleRate * 0.12), audio.sampleRate)
    const d = hiss.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const s = audio.createBufferSource(), f = audio.createBiquadFilter()
  s.buffer = hiss
  f.type = 'bandpass'
  f.frequency.value = 1900
  f.Q.value = 0.7
  s.connect(f).connect(fade(at, 0.35, 0.1))
  s.start(at)
}

const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19] // notes that always sound good after each other
// late: seconds until it is heard, because a sheet needs a moment to land.
const SOUNDS = {
  drop: (at) => { paper(at); tone(170, 90, at, 0.09, 0.3) },
  perfect: (at, row) => { const f = ROOT * 2 ** (STEPS[Math.min(STEPS.length, Math.max(1, row)) - 1] / 12); paper(at); tone(f, f, at, 0.35, 0.2); tone(f * 2, f * 2, at, 0.22, 0.07) },
  miss: (at) => tone(230, 80, at, 0.4, 0.3, 'triangle'),
  ready: (at) => { tone(784, 784, at, 0.4, 0.14); tone(1047, 1047, at + 0.13, 0.55, 0.14) },
}
export function play(name, late = 0, more) {
  if (!ready()) return
  try { SOUNDS[name](audio.currentTime + late, more) } catch { /* a game without sound is still a game */ }
}
