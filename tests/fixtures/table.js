// A test-case table like a real one that came out badly: 5 columns, two section titles across the table, 8 rows.
// answer() writes it the way Gemini does. All places are 0 to 1000.
export const X = [122, 248, 424, 602, 800, 893]
export const Y = [155, 174, 191, 258, 343, 442, 511, 606, 623, 692, 759, 851]
const HEAD = ['Test Case ID', 'Function', 'Input', 'Expected Output', 'Pass/Fail']
const ROWS = [
  [2, 'UT-A-01', 'Allocate Stall (Valid)', 'Select an applicant\nand an available stall,\nthen confirm\nallocation', 'The stall is marked as\noccupied and linked to\nthat vendor\'s record'],
  [3, 'UT-A-02', 'Allocate\nAlready-Occupied\nStall', 'Attempt to assign a\nstall that already\nbelongs to a different\nvendor', 'The system blocks the\nassignment and shows a\nmessage saying the stall is\nalready occupied by\nanother vendor'],
  [4, 'UT-A-03', 'Allocate Stall Under\nMaintenance/Inactive', 'Attempt to assign a\nstall whose status is\n"maintenance" or\n"inactive"', 'The system blocks the\nassignment and displays a\nmessage that the stall is\nunder maintenance\n/inactive status and cannot\nbe assigned to a vendor.'],
  [5, 'UT-A-04', 'Publish a Vacant Stall\nas a Listing', 'Post a public listing\nfor a stall whose status\nis "vacant"', 'The listing is created and\nthe stall becomes visible\non the public postings\npage'],
  [6, 'UT-A-05', 'Block an Invalid Stall\nStatus Change', 'Attempt to change a\nstall\'s status to one not\nallowed from its\ncurrent status (e.g.,\ndirectly from "posted"\nto "occupied")', 'The system rejects the\nchange and states that\ntransition isn\'t allowed\nfrom the stall\'s current\nstatus'],
  [8, 'UT-A-06', 'Determine Final\nApplicant Status', 'Set an applicant\'s\napplication result', 'The system automatically\ndetermines the applicant\'s\nfinal status as Qualified,\nRejected, or Pending.'],
  [9, 'UT-A-07', 'Convert Applicant to\nVendor (Valid)', 'Assign stall, set valid\ncontract dates and\nmonthly rate', 'Applicant is converted to\nvendor with\nauto-generated login\ncredentials sent via email'],
  [10, 'UT-A-08', 'Convert Applicant\nwith Missing Fields', 'Attempt conversion\nwith contract date or\nmonthly rate left blank', 'System rejects the\nsubmission and prompts\nfor the missing required\nfield'],
]
const STEP = 16.3 // from one printed line to the next
const TALL = 11.2 // one printed line
const WIDE = 1000 / 595.28, HIGH = 1000 / 841.89
const SIZE = 9.4 // in points

// width(text, bold) = width of a line at size 1. tilt = how many units the right side is higher at the bottom of the table.
// lean = how many units the bottom is further right. shake = how far places are off by chance.
export function answer({ width, tilt = 0, lean = 0, shake = 0, font = 'times' }) {
  let seed = 7
  const chance = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * shake
  const mid = (X[0] + X[5]) / 2
  const text = (t, x, y, { bold = false, align = 'left' } = {}) => {
    const lines = t.split('\n')
    const w = Math.max(...lines.map((l) => width(l, bold))) * SIZE * WIDE, h = TALL + (lines.length - 1) * STEP
    if (align === 'center') x -= w / 2
    const k = (y + h / 2 - Y[0]) / (Y.at(-1) - Y[0]) // 0 at the top of the table, 1 at the bottom
    const up = tilt * (1.3 * k - 0.3) * ((x + w / 2 - mid) / (X[5] - X[0]))
    const right = lean * (k - 0.5)
    const [x0, y0] = [x + right + chance(), y - up + chance()]
    return { box_2d: [y0, x0, y0 + h, x0 + w + chance() * 2].map(Math.round), text: t, font, bold, italic: false, underline: false, align, color: '#000000', unsure: [] }
  }
  const center = (c) => (X[c] + X[c + 1]) / 2
  const texts = [
    text('Unit Testing', 500, 118, { bold: true, align: 'center' }), text('Market Administrator', 500, 144, { align: 'center' }),
    ...HEAD.map((t, c) => text(t, center(c), 158.5, { bold: true, align: 'center' })),
    text('STALL MANAGEMENT MODULE', 128, 177, { bold: true }), text('APPLICATION MANAGEMENT MODULE', 128, 609, { bold: true }),
    ...ROWS.flatMap(([r, ...cells]) => cells.map((t, c) => text(t, X[c] + 7, Y[r] + 1.5))),
  ]
  const whole = (row) => ({ row, col: 0, row_span: 1, col_span: 5, fill: '' })
  return { texts, tables: [{ col_edges: X, row_edges: Y, border: 'all', cells: [whole(1), whole(7)] }], lines: [], boxes: [], images: [] }
}
export const NEAT = {}
export const TILTED = { tilt: 16, lean: 14 }
export const MESSY = { tilt: 16, lean: 14, shake: 3 }
