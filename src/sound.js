// The sounds of Paper Stack. They are made by the phone itself, so there are no files to load.
const KEY = 'game-sound'
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } }
export const setSound = (on) => { try { on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, 'off') } catch { /* private mode */ } }

let audio, hiss
// Phones only allow sound after a tap, so this is called from one.
export function wake() {
  if (!soundOn()) return
  try {
    if (!audio) {
      if (navigator.audioSession) navigator.audioSession.type = 'ambient' // does not stop the user's music
      audio = new AudioContext()
    }
    if (audio.state !== 'running') audio.resume().catch(() => {})
  } catch { audio = null /* no sound on this phone */ }
}
export const rest = () => { if (audio?.state === 'running') audio.suspend().catch(() => {}) }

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
  perfect: (at, row) => { const f = 660 * 2 ** (STEPS[Math.min(STEPS.length, Math.max(1, row)) - 1] / 12); paper(at); tone(f, f, at, 0.35, 0.2); tone(f * 2, f * 2, at, 0.22, 0.07) },
  miss: (at) => tone(230, 80, at, 0.4, 0.3, 'triangle'),
  ready: (at) => { tone(784, 784, at, 0.4, 0.14); tone(1047, 1047, at + 0.13, 0.55, 0.14) },
}
export function play(name, late = 0, more) {
  if (!ready()) return
  try { SOUNDS[name](audio.currentTime + late, more) } catch { /* a game without sound is still a game */ }
}
