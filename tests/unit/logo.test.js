import { expect, test } from 'vitest'
import { logoWords } from '../../src/ai/logo'

const page = { w: 1240, h: 1754 }
// Places in pixels of the page: x0, y0, x1, y1
const at = (x0, y0, x1, y1) => [y0 / 1.754, x0 / 1.24, y1 / 1.754, x1 / 1.24]
const T = (text, ...p) => ({ text, box_2d: at(...p) })
const logo = (...p) => ({ kind: 'logo', box_2d: at(...p) })
const LOGO = logo(100, 100, 200, 200)
const names = (r, image = LOGO) => (r.get(image)?.texts || []).map((t) => t.text)
const HEAD = [T('NORTH CAMPUS', 208, 104, 420, 136), T('CITY COLLEGE', 210, 140, 400, 165), T('ISO Certified', 210, 170, 340, 190)]
const BODY = T('This is to certify that the paper is complete.', 80, 420, 900, 450)

test('the lines beside a logo go with it, the rest of the page does not', () => {
  const r = logoWords({ texts: [...HEAD, BODY], images: [LOGO] }, page)
  expect(names(r)).toEqual(['NORTH CAMPUS', 'CITY COLLEGE', 'ISO Certified'])
  const [y0, x0, y1, x1] = r.get(LOGO).box
  expect([x0 * 1.24, y0 * 1.754, x1 * 1.24, y1 * 1.754].map(Math.round)).toEqual([100, 100, 420, 200])
})
test('words on the left side of a logo', () => expect(names(logoWords({ texts: [T('CITY COLLEGE', 20, 130, 94, 160)], images: [LOGO] }, page))).toEqual(['CITY COLLEGE']))
test('one text with several lines', () => expect(names(logoWords({ texts: [T('NORTH CAMPUS\nCITY COLLEGE', 208, 110, 420, 180)], images: [LOGO] }, page))).toHaveLength(1))
test('words Gemini already put inside the logo box are not typed on top of it', () => expect(names(logoWords({ texts: [T('CITY COLLEGE', 210, 120, 400, 160)], images: [logo(100, 100, 420, 200)].map((l) => Object.assign(LOGO2, l)) }, page), LOGO2)).toEqual(['CITY COLLEGE']))
const LOGO2 = {}
test('no words beside the logo', () => expect(logoWords({ texts: [BODY], images: [LOGO] }, page).size).toBe(0))
test('words that are far away stay text', () => expect(logoWords({ texts: [T('CITY COLLEGE', 260, 130, 420, 160)], images: [LOGO] }, page).size).toBe(0))
test('centered lines between two logos stay text, all of them', () => {
  const texts = [T('Republic of Somewhere', 400, 102, 800, 128), T('OFFICE OF THE MAYOR OF THE NORTHERN TOWN', 215, 132, 985, 160), T('Main Street', 480, 164, 720, 190)]
  expect(logoWords({ texts, images: [LOGO, logo(1000, 100, 1100, 200)] }, page).size).toBe(0)
})
test('two logos, each with its own words', () => {
  const right = logo(700, 100, 800, 200)
  const r = logoWords({ texts: [...HEAD, T('SCHOOL OF ARTS', 808, 130, 980, 160)], images: [LOGO, right] }, page)
  expect(names(r)).toHaveLength(3)
  expect(names(r, right)).toEqual(['SCHOOL OF ARTS'])
})
test('a date at the far right on the same height stays text', () => expect(names(logoWords({ texts: [...HEAD, T('January 5', 1000, 106, 1120, 134)], images: [LOGO] }, page))).not.toContain('January 5'))
test('a small icon in front of a line stays apart', () => expect(logoWords({ texts: [T('city@example.com', 128, 100, 300, 122)], images: [logo(100, 100, 122, 122)] }, page).size).toBe(0))
test('a paragraph beside a logo stays text', () => {
  const long = 'A long sentence that somebody will surely want to change later on, so it must stay text.'
  expect(logoWords({ texts: [T(long, 208, 110, 1100, 135)], images: [LOGO] }, page).size).toBe(0)
  expect(logoWords({ texts: [T('a\nb\nc\nd\ne\nf\ng', 208, 100, 400, 200)], images: [LOGO] }, page).size).toBe(0)
})
test('a logo box over half the page takes no words', () => expect(logoWords({ texts: [BODY], images: [logo(0, 0, 1240, 900)] }, page).size).toBe(0))
test('only logos: not photos, signatures or drawings', () => { for (const kind of ['photo', 'signature', 'drawing', 'stamp', 'handwriting']) expect(logoWords({ texts: HEAD, images: [{ ...LOGO, kind }] }, page).size).toBe(0) })
test('words in a printed table stay in the table', () => {
  const tables = [{ border: 'all', col_edges: [205 / 1.24, 900 / 1.24], row_edges: [95 / 1.754, 210 / 1.754] }]
  expect(logoWords({ texts: HEAD, images: [LOGO], tables }, page).size).toBe(0)
  expect(names(logoWords({ texts: HEAD, images: [LOGO], tables: [{ ...tables[0], border: 'none' }] }, page))).toHaveLength(3)
})
test('odd answers do not break it', () => {
  expect(logoWords({}, page).size).toBe(0)
  expect(logoWords({ texts: [{ text: 'x' }, { text: null, box_2d: at(208, 110, 300, 130) }], images: [{ kind: 'logo' }, LOGO] }, page).size).toBe(0)
})
test('lines that stand far apart, and one line just below the logo', () => {
  expect(names(logoWords({ texts: [T('NORTH CAMPUS', 208, 100, 420, 122), T('CITY COLLEGE', 208, 172, 400, 192), T('Main Street', 208, 198, 330, 214)], images: [LOGO] }, page))).toHaveLength(3)
})
