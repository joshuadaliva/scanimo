// Says which pages have no AI version after a scan, and why.
export function skipNote(items) {
  const say = (status, one, more) => {
    const l = items.filter((i) => i.status === status).map((i) => i.n)
    return l.length ? `${l.length > 1 ? 'Pages' : 'Page'} ${l.join(', ')} ${l.length > 1 ? more : one}` : ''
  }
  return [say('empty', 'has no text, so it was skipped.', 'have no text, so they were skipped.'), say('skipped', 'was skipped.', 'were skipped.')].filter(Boolean).join(' ')
}
