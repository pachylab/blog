// Browsers expose LF-only textarea values. Retain the separator of each untouched
// line in the source, including when a toolbar changes the value without an input event.
export function markdownInput(field) {
  let source = ""
  let display = ""
  let convention = "\n"
  let paste

  function reset(value) {
    source = value
    convention = value.match(/\r\n|\r|\n/)?.[0] ?? "\n"
    paste = undefined
    field.value = source
    display = field.value
  }

  function read(caret) {
    const next = field.value
    if (next === display) return source
    if (convention === "\n" && !source.includes("\r")) {
      source = display = next
      return source
    }

    let start = 0
    let oldEnd = display.length
    let newEnd = next.length
    // The post-edit caret locates insertions/deletions even on identical blank lines.
    const right = caret ?? 0
    while (oldEnd > 0 && newEnd > right && display[oldEnd - 1] === next[newEnd - 1]) {
      oldEnd--
      newEnd--
    }
    while (start < oldEnd && start < newEnd && display[start] === next[start]) start++

    const endings = source.match(/\r\n|\r|\n/g) ?? []
    const breaks = (text) => text.split("\n").length - 1
    const before = breaks(display.slice(0, start))
    const removed = breaks(display.slice(start, oldEnd))
    const added = breaks(next.slice(start, newEnd))
    // New lines inherit the edited line's ending, or the preceding ending at EOF.
    const inserted = endings[before + Math.max(removed - 1, 0)] ?? endings[before - 1] ?? convention
    let line = 0
    source = next.replace(/\n/g, () => {
      const index = line++
      if (index < before + Math.min(removed, added)) return endings[index]
      if (index < before + added) return inserted
      return endings[index + removed - added]
    })
    display = next
    return source
  }

  function sourceOffset(position) {
    let offset = 0
    for (let i = 0; i < position; i++) {
      if (source[offset] === "\r" && source[offset + 1] === "\n") offset++
      offset++
    }
    return offset
  }

  // Let the native paste complete so undo, image paste and browser restrictions keep working.
  // Clipboard text can contain separators that are no longer visible in the input event.
  field.addEventListener("paste", (event) => {
    paste = undefined
    const clipboard = event.clipboardData
    if (!clipboard || [...clipboard.items].some((item) => item.kind === "file")) return
    const text = clipboard.getData("text/plain")
    if (!/[\r\n]/.test(text)) return
    read()
    const start = field.selectionStart
    const end = field.selectionEnd
    paste = {
      display: display.slice(0, start) + text.replace(/\r\n?/g, "\n") + display.slice(end),
      source: source.slice(0, sourceOffset(start)) + text + source.slice(sourceOffset(end)),
    }
  })
  field.addEventListener("input", (event) => {
    if (event.inputType === "insertFromPaste" && paste && paste.display === field.value) {
      if (!source) convention = paste.source.match(/\r\n|\r|\n/)?.[0] ?? convention
      source = paste.source
      display = paste.display
    } else {
      read(field.selectionEnd)
    }
    paste = undefined
  })
  function insert(text) {
    read()
    const start = field.selectionStart
    const end = field.selectionEnd
    // A lone CR beside an inserted LF must still display as two line breaks.
    const join = (left, right) =>
      left + (left.endsWith("\r") && right.startsWith("\n") ? "\n" : "") + right
    const updated = join(
      join(source.slice(0, sourceOffset(start)), text),
      source.slice(sourceOffset(end)),
    )
    field.setRangeText(text.replace(/\r\n?/g, "\n"), start, end, "end")
    source = updated
    display = field.value
    convention = source.match(/\r\n|\r|\n/)?.[0] ?? "\n"
  }
  return { reset, read, insert }
}
