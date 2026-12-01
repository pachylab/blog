export class CmsError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export class ContentValidationError extends CmsError {
  constructor(status, message) {
    super(status, "콘텐츠 검증에 실패했습니다. " + message)
  }
}

const shaPattern = /^[a-f0-9]{40}$/

export function safeSha(value) {
  if (typeof value !== "string" || !shaPattern.test(value)) {
    throw new CmsError(400, "Git 버전이 올바르지 않습니다.")
  }
  return value
}
