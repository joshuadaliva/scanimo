import { expect } from '@playwright/test'

// Makes a scan through the app's own code. Every page is a photo of a paper on a dark table, with its number,
// some words, and a black mark at 20% across and 80% down.
export async function makeScan(page, count = 3, options = {}) {
  await page.goto('/')
  return page.evaluate(async ({ count, options }) => {
    const cv = await import('/src/cv.js')
    const { saveDraft } = await import('/src/draft.js')
    const { db, pagesOf } = await import('/src/db.js')
    let docId
    for (let n = 1; n <= count; n++) {
      const c = cv.newCanvas(900, 1200), g = c.getContext('2d')
      g.fillStyle = '#3b3a38'; g.fillRect(0, 0, 900, 1200)
      g.fillStyle = '#d8d7d9'; g.fillRect(90, 120, 720, 960)
      g.fillStyle = '#1a1a1a'; g.font = 'bold 70px serif'; g.fillText(`PAGE ${n}`, 300, 260)
      g.font = '24px serif'
      for (let i = 0; i < 12; i++) g.fillText('Some printed words that must always stay here', 170, 340 + i * 38)
      g.beginPath(); g.arc(90 + 720 * 0.2, 120 + 960 * 0.8, 9, 0, 7); g.fill()
      const corners = [[90, 120], [809, 120], [809, 1079], [90, 1079]].map(([x, y]) => ({ x: x / 899, y: y / 1199 }))
      docId = await saveDraft({ photo: c, corners, rotation: options.rotation || 0, filter: 'magic', flat: null, docId })
    }
    if (options.ai) {
      const pages = await pagesOf(docId)
      for (const n of options.ai) await db.pages.update(pages[n - 1].id, { aiText: 'x', ai: { paper: 'a4', W: 595.28, H: 841.89, map: { x: 0, y: 0, w: 595.28, h: 841.89 }, model: 'x', checked: false, tables: [], items: [{ id: 'i1', type: 'text', text: `AI PAGE ${n}`, font: 'times', bold: false, italic: false, underline: false, align: 'left', color: '#000000', unsure: [], size: 30, x: 100, w: 300, base: 150, lh: 34 }] } })
    }
    return { docId, ids: (await pagesOf(docId)).map((p) => p.id) }
  }, { count, options })
}

// The three dots of a scan: Scan with AI, Export and Rename
export const openOptions = (page) => page.getByRole('button', { name: 'Scan options' }).click()
export const openScan = async (page, docId) => {
  await page.goto(`/#/doc/${docId}`)
  await expect(page.getByRole('button', { name: 'Open page 1' })).toBeVisible()
}

// How dark a small area of the saved page is, 0 = white, 1 = black. x and y are 0..1.
export const darkAt = (page, id, x, y, r = 0.02) => page.evaluate(async ({ id, x, y, r }) => {
  const { db } = await import('/src/db.js')
  const { readPhoto } = await import('/src/cv.js')
  const c = await readPhoto((await db.pages.get(id)).result)
  const w = Math.ceil(c.width * r * 2)
  const d = c.getContext('2d').getImageData(Math.round(x * c.width - w / 2), Math.round(y * c.height - w / 2), w, w).data
  let sum = 0
  for (let i = 0; i < d.length; i += 4) sum += d[i]
  return 1 - sum / (d.length / 4) / 255
}, { id, x, y, r })
export const readDb = (page, id) => page.evaluate(async (id) => { const { db } = await import('/src/db.js'); const { original, result, thumb, ...p } = (await db.pages.get(id)) || {}; return p }, id)
