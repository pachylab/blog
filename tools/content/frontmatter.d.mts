export function readContentMarkdown(
  input: string | Uint8Array,
  options?: {
    delimiters?: string | [string, string]
    language?: "yaml" | "toml"
    parse?: (source: string) => unknown
  },
): { data: Record<string, any>; content: string }
