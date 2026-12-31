export type ParsedCustomTag =
  | { kind: 'meta'; attrs: Record<string, string> }
  | { kind: 'link'; attrs: Record<string, string> }
  | { kind: 'style'; attrs: Record<string, string>; content: string }
  | { kind: 'script'; attrs: Record<string, string>; content: string }
  | { kind: 'noscript'; content: string }

const MAX_CUSTOM_CODE_LENGTH = 20_000

const ATTR_REGEX = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  let match: RegExpExecArray | null
  ATTR_REGEX.lastIndex = 0
  while ((match = ATTR_REGEX.exec(rawAttrs)) !== null) {
    const key = match[1]
    if (!key) continue
    const val = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[key] = val
  }
  return attrs
}

function mapReactAttrName(name: string): string {
  const lower = name.toLowerCase()
  switch (lower) {
    case 'charset':
      return 'charSet'
    case 'http-equiv':
      return 'httpEquiv'
    case 'crossorigin':
      return 'crossOrigin'
    case 'referrerpolicy':
      return 'referrerPolicy'
    case 'nomodule':
      return 'noModule'
    case 'class':
      return 'className'
    case 'fetchpriority':
      return 'fetchPriority'
    default:
      return name
  }
}

export function toReactProps(attrs: Record<string, string>): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {}
  for (const [k, v] of Object.entries(attrs)) {
    const lower = k.toLowerCase()
    if (lower.startsWith('on')) continue
    const mapped = mapReactAttrName(k)
    if (lower === 'async' || lower === 'defer' || lower === 'nomodule') {
      out[mapped] = v === '' || v.toLowerCase() === 'true' || v.toLowerCase() === lower
    } else {
      out[mapped] = v
    }
  }
  return out
}

/**
 * 将管理员填写的自定义 <head> / </body> 前代码片段解析为受控标签列表，
 * 避免直接向 <head> 写入无效文本节点导致 SSR/Hydration 异常。
 */
export function parseCustomHtmlTags(
  raw: string | null | undefined,
  allowedKinds: ReadonlyArray<ParsedCustomTag['kind']>,
): ParsedCustomTag[] {
  if (typeof raw !== 'string') return []
  const cleaned = raw.replace(/\0/g, '').trim().slice(0, MAX_CUSTOM_CODE_LENGTH)
  if (!cleaned) return []

  const allowSet = new Set(allowedKinds)
  const tags: ParsedCustomTag[] = []

  const tagRegex =
    /<(script|style|noscript)\b([^>]*)>([\s\S]*?)<\/\1>|<(meta|link)\b([^>]*?)\/?>/gi
  let match: RegExpExecArray | null
  while ((match = tagRegex.exec(cleaned)) !== null) {
    if (match[1]) {
      const kind = match[1].toLowerCase() as 'script' | 'style' | 'noscript'
      if (!allowSet.has(kind)) continue
      const attrs = parseAttributes(match[2] || '')
      const content = match[3] || ''
      if (kind === 'noscript') {
        tags.push({ kind: 'noscript', content })
      } else {
        tags.push({ kind, attrs, content })
      }
    } else if (match[4]) {
      const kind = match[4].toLowerCase() as 'meta' | 'link'
      if (!allowSet.has(kind)) continue
      const attrs = parseAttributes(match[5] || '')
      tags.push({ kind, attrs })
    }
  }

  return tags
}
