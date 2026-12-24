// A small ZIP reader and writer (no compression), used for Word files and backups.
// Pictures stay as Blobs, so a big backup does not fill the phone's memory.

const TABLE = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1
  return n
})
async function crc32(blob) {
  let c = 0xffffffff
  const size = 4 * 1024 * 1024
  for (let at = 0; at < blob.size; at += size) {
    const bytes = new Uint8Array(await blob.slice(at, at + size).arrayBuffer())
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}
const pack = (fields) => {
  const v = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)))
  let at = 0
  for (const [size, value] of fields) {
    if (size === 2) v.setUint16(at, value, true)
    else v.setUint32(at, value, true)
    at += size
  }
  return v.buffer
}

// files = [[name, Blob or string], ...]
export async function makeZip(files, type = 'application/zip', onProgress) {
  const now = new Date()
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const parts = []
  const index = []
  let at = 0
  for (let i = 0; i < files.length; i++) {
    const name = new TextEncoder().encode(files[i][0])
    const data = files[i][1] instanceof Blob ? files[i][1] : new Blob([files[i][1]])
    const common = [[2, 0x0800], [2, 0], [2, time], [2, date], [4, await crc32(data)], [4, data.size], [4, data.size], [2, name.length], [2, 0]]
    parts.push(pack([[4, 0x04034b50], [2, 20], ...common]), name, data)
    index.push(pack([[4, 0x02014b50], [2, 20], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name)
    at += 30 + name.length + data.size
    if (at > 0xf0000000 || files.length > 65000) throw new Error('There are too many scans for one backup file. Export or delete some first.')
    onProgress?.((i + 1) / files.length)
  }
  const size = index.reduce((n, p) => n + p.byteLength, 0)
  return new Blob([...parts, ...index, pack([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])], { type })
}

// Gives a Map of name -> Blob. Only reads files that were stored without compression, as makeZip does.
export async function readZip(file) {
  const bad = () => new Error('This is not a Scanimo backup file, or it is damaged.')
  const tail = new DataView(await file.slice(Math.max(0, file.size - 66000)).arrayBuffer())
  let end = tail.byteLength - 22
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw bad()
  const count = tail.getUint16(end + 10, true)
  const start = tail.getUint32(end + 16, true)
  const v = new DataView(await file.slice(start, start + tail.getUint32(end + 12, true)).arrayBuffer())
  const out = new Map()
  let p = 0
  for (let i = 0; i < count; i++) {
    if (p + 46 > v.byteLength || v.getUint32(p, true) !== 0x02014b50 || v.getUint16(p + 10, true) !== 0) throw bad()
    const size = v.getUint32(p + 24, true)
    const n = v.getUint16(p + 28, true)
    const name = new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, n))
    const local = v.getUint32(p + 42, true)
    const head = new DataView(await file.slice(local, local + 30).arrayBuffer())
    if (head.byteLength < 30) throw bad()
    const from = local + 30 + head.getUint16(26, true) + head.getUint16(28, true)
    if (from + size > file.size) throw bad()
    out.set(name, file.slice(from, from + size))
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
  }
  return out
}
