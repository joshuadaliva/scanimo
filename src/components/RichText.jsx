// A text box that shows real bold, italic and underline.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { fold, parse } from '../ai/layout'

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const html = (item) => {
  const lines = parse(item).map((l) => l.map((r) => {
    let t = esc(r.t)
    if (r.underline) t = `<u>${t}</u>`
    if (r.italic) t = `<i>${t}</i>`
    return r.bold ? `<b>${t}</b>` : t
  }).join(''))
  return lines.join('<br>') + (lines.at(-1) ? '' : '<br>') // an empty last line only shows with one more break
}

// Reads the box back as styled pieces, line by line.
function read(root) {
  const lines = [[]]
  const walk = (node, s) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        n.data.split('\n').forEach((t, i) => {
          if (i) lines.push([])
          if (t) lines.at(-1).push({ t: t.replace(/\u00a0/g, ' ').replace(/\u200b/g, ''), ...s })
        })
      } else if (n.nodeName === 'BR') lines.push([])
      else if (n.nodeType === 1) {
        const css = n.style
        if (/^(DIV|P)$/.test(n.nodeName) && (lines.length > 1 || lines[0].length)) lines.push([])
        walk(n, {
          bold: css.fontWeight ? css.fontWeight === 'bold' || Number(css.fontWeight) >= 600 : s.bold || /^(B|STRONG)$/.test(n.nodeName),
          italic: css.fontStyle ? css.fontStyle === 'italic' : s.italic || /^(I|EM)$/.test(n.nodeName),
          underline: s.underline || n.nodeName === 'U' || /underline/.test(css.textDecoration),
        })
      }
    }
  }
  walk(root, { bold: false, italic: false, underline: false })
  if (lines.length > 1 && !lines.at(-1).length) lines.pop()
  return fold(lines)
}
const same = (a, b) => a.text === b.text && ['bold', 'italic', 'underline'].every((k) => !!a[k] === !!b[k])

// onChange gets { text, bold, italic, underline }. onStyle tells which styles the highlighted words have, or null.
export default function RichText({ item, onChange, onStyle, api }) {
  const el = useRef()

  useLayoutEffect(() => { if (!same(read(el.current), fold(parse(item)))) el.current.innerHTML = html(item) }, [item.id, item.text, item.bold, item.italic, item.underline])

  const chosen = () => {
    const s = getSelection()
    return s.rangeCount && !s.isCollapsed && el.current?.contains(s.anchorNode) && el.current.contains(s.focusNode)
  }
  useEffect(() => {
    const look = () => onStyle(chosen() ? { bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline') } : null)
    document.addEventListener('selectionchange', look)
    return () => { document.removeEventListener('selectionchange', look); onStyle(null) }
  }, [])

  useImperativeHandle(api, () => ({
    // Styles the highlighted words. False when nothing is highlighted.
    style(name) {
      if (!chosen()) return false
      el.current.focus()
      document.execCommand('styleWithCSS', false, false)
      document.execCommand(name)
      return true
    },
  }))

  return (
    <div ref={el} role="textbox" aria-multiline="true" aria-label="Text" contentEditable suppressContentEditableWarning spellCheck={false}
      onInput={() => onChange(read(el.current))}
      onBeforeInput={(e) => { if (e.nativeEvent.inputType === 'insertParagraph') { e.preventDefault(); document.execCommand('insertLineBreak') } }}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); document.execCommand('insertLineBreak') } }}
      onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r/g, '')) }}
      className="max-h-26 min-h-12 min-w-0 flex-1 touch-pan-y overflow-y-auto rounded-xl border border-edge bg-surface px-3.5 py-2.5 text-base leading-snug font-normal break-words whitespace-pre-wrap" />
  )
}
