// The name a new scan gets. style: 'date' | 'time' | 'number'. names = names that are already used.
const two = (n) => String(n).padStart(2, '0')

export function scanName({ prefix, style }, names = [], now = new Date()) {
  const start = prefix.trim()
  const join = (end) => (start ? `${start} ${end}` : end)
  if (style === 'number') {
    let last = 0
    for (const n of names) {
      const end = start ? (n.startsWith(`${start} `) ? n.slice(start.length + 1) : '') : n
      if (/^\d{3,6}$/.test(end)) last = Math.max(last, Number(end))
    }
    return join(String(last + 1).padStart(3, '0'))
  }
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  const name = join(style === 'time' ? `${date} ${two(now.getHours())}.${two(now.getMinutes())}` : date)
  // Two scans on one day must not look the same.
  let free = name
  for (let n = 2; names.includes(free); n++) free = `${name} (${n})`
  return free
}
