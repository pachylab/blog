export function readContentMarkdown(
  input: string | Uint8Array,
  options?: {
    file?: string
    delimiters?: string | [string, string]
    language?: "yaml" | "toml"
    parse?: (source: string) => unknown
  },
): { data: Record<string, any>; content: string }

export function serializeContentMarkdown(data: Record<string, unknown>, body: string): string
