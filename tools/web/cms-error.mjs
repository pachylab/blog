export class CmsError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const shaPattern = /^[a-f0-9]{40}$/

export function safeSha(value) {
  if (typeof value !== "string" || !shaPattern.test(value)) {
    throw new CmsError(400, "Git 버전이 올바르지 않습니다.")
  }
  return value
}
