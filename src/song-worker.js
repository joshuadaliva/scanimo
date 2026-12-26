// Makes the song away from the screen, so the game and the scan do not stop for it.
import { makeSong } from './song'

onmessage = () => {
  const s = makeSong()
  postMessage(s, [s.base.buffer, s.day.buffer, s.night.buffer])
}
