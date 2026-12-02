import assert from "node:assert/strict"
import { test } from "node:test"
import { markdownInput } from "../tools/web/admin/markdown-input.js"

function textarea(source) {
  const events = new Map()
  const field = {
    text: "",
    set value(value) {
      this.text = value.replace(/\r\n?/g, "\n")
    },
    get value() {
      return this.text
    },
    setRangeText(text, start, end) {
      this.value = this.value.slice(0, start) + text + this.value.slice(end)
      this.selectionStart = this.selectionEnd = start + text.length
    },
    addEventListener(name, listener) {
      events.set(name, listener)
    },
  }
  const model = markdownInput(field)
  model.reset(source)
  const replace = (start, end, text, inputType = "insertText") => {
    field.value = field.value.slice(0, start) + text + field.value.slice(end)
    field.selectionEnd = start + text.replace(/\r\n?/g, "\n").length
    events.get("input")({ inputType })
    return model.read()
  }
  const paste = (start, end, text, items = []) => {
    Object.assign(field, { selectionStart: start, selectionEnd: end })
    events.get("paste")({ clipboardData: { items, getData: () => text } })
    return replace(start, end, text, "insertFromPaste")
  }
  return { field, model, replace, paste }
}

test("template insertion preserves source separators and the surrounding Markdown", () => {
  const { field, model } = textarea("A\r\nB\nC")
  Object.assign(field, { selectionStart: 2, selectionEnd: 3 })
  model.insert("제목\r\n본문\r끝")
  assert.equal(model.read(), "A\r\n제목\r\n본문\r끝\nC")
  model.reset("첫\r마침")
  Object.assign(field, { selectionStart: 2, selectionEnd: 2 })
  model.insert("\n시작")
  assert.equal(model.read().replace(/\r\n?/g, "\n"), field.value)
  assert.equal(field.value, "첫\n\n시작마침")
})

test("typing and deleting preserve mixed separators, blank lines and the author's final byte", () => {
  const { field, model, replace } = textarea("\r\nA\n\r한글\r\n마침")
  const word = field.value.indexOf("한")
  assert.equal(replace(word, word + 1, "큰"), "\r\nA\n\r큰글\r\n마침")
  assert.equal(replace(word + 1, word + 1, "\n"), "\r\nA\n\r큰\r\n글\r\n마침")
  assert.equal(replace(0, 1, ""), "A\n\r큰\r\n글\r\n마침")
  field.value += "!"
  assert.equal(model.read(), "A\n\r큰\r\n글\r\n마침!")
})

test("text paste retains the clipboard's actual bytes within a new draft and a mixed article", () => {
  const fresh = textarea("")
  assert.equal(fresh.paste(0, 0, "첫줄\r\n끝"), "첫줄\r\n끝")
  assert.equal(fresh.replace(2, 2, "\n"), "첫줄\r\n\r\n끝")
  const mixed = textarea("a\nb\r\nc\rd")
  assert.equal(mixed.paste(2, 5, "p\r\nq\nt"), "a\np\r\nq\nt\rd")
})

test("image paste remains owned by the upload handler and does not inject clipboard text", () => {
  const { field, model, paste } = textarea("A\r\nB")
  paste(0, 0, "", [{ kind: "file" }])
  assert.equal(model.read(), "A\r\nB")
  assert.equal(field.value, "A\nB")
})
