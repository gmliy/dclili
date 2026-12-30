export function isSafeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString()
    }
  } catch {
    return null
  }
  return null
}

export function isSafeGaId(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return /^[A-Za-z0-9_-]{4,40}$/.test(trimmed) ? trimmed : null
}

export function isSafeUmamiWebsiteId(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return /^[A-Za-z0-9_-]{4,128}$/.test(trimmed) ? trimmed : null
}

function extractHtmlAttr(snippet: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))`, 'i')
  const match = snippet.match(re)
  if (!match) return null
  return (match[1] ?? match[2] ?? match[3] ?? '').trim() || null
}

export type ResolvedUmamiConfig = {
  scriptUrl: string | null
  websiteId: string | null
}

/**
 * 解析站点设置中的 Umami 配置：
 * 1. 标准模式：分别填写 umamiScriptUrl（纯 http(s) URL）和 umamiWebsiteId（UUID）。
 * 2. 兼容模式：若管理员在 umamiScriptUrl 中直接粘贴了完整的 `<script defer src="..." data-website-id="..."></script>` 片段，
 *    自动提取其中的 src 与 data-website-id（显式填写的 umamiWebsiteId 优先）。
 */
export function resolveUmamiConfig(
  rawScriptUrl: string | null | undefined,
  rawWebsiteId: string | null | undefined,
): ResolvedUmamiConfig {
  const explicitWebsiteId = isSafeUmamiWebsiteId(rawWebsiteId)
  const trimmedScript = rawScriptUrl?.trim() || ''
  if (!trimmedScript) {
    return { scriptUrl: null, websiteId: explicitWebsiteId }
  }

  const directUrl = isSafeHttpUrl(trimmedScript)
  if (directUrl) {
    return { scriptUrl: directUrl, websiteId: explicitWebsiteId }
  }

  if (/<script\b/i.test(trimmedScript)) {
    const extractedSrc = isSafeHttpUrl(extractHtmlAttr(trimmedScript, 'src'))
    const extractedWebsiteId = isSafeUmamiWebsiteId(extractHtmlAttr(trimmedScript, 'data-website-id'))
    return {
      scriptUrl: extractedSrc,
      websiteId: explicitWebsiteId ?? extractedWebsiteId,
    }
  }

  return { scriptUrl: null, websiteId: explicitWebsiteId }
}
