export class ContentIssue extends Error {
  constructor(rule, message, { file, line, section = "본문", status = 400 } = {}) {
    const location = [file, line && section + " " + line + "행"].filter(Boolean).join(" · ")
    super((location ? location + " — " : "") + message)
    this.name = "ContentIssue"
    this.rule = rule
    this.status = status
    this.line = line ?? null
    this.file = file
    this.section = section
  }
}
