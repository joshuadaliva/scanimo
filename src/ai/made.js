// Pages the app makes by itself, from a template or a list.
import { aiJpg } from './files'

const SMALL = 640 // pixels wide, enough for the small pictures in lists
export async function drawPage(ai) {
  const k = SMALL / ai.W
  const result = await aiJpg(ai, k, 0.85)
  return { result, thumb: result, w: Math.round(ai.W * k), h: Math.round(ai.H * k) }
}
