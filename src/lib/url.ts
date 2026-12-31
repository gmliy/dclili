const CONTROL_CHARS_OR_BACKSLASH_RE = /[\x00-\x1f\x7f\\]/

/**
 * 严格校验站内相对跳转路径（用于 ?redirect= / ?next=），拦截协议相对 URL（//）、反斜杠及 ASCII 控制字符（如 /%09/evil.com）。
 */
export function sanitizeRelativeRedirect(
  raw: string | null | undefined,
  fallback = '/account',
): string {
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed || CONTROL_CHARS_OR_BACKSLASH_RE.test(trimmed)) return fallback
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback
  try {
    const parsed = new URL(trimmed, 'http://local.invalid')
    if (parsed.origin !== 'http://local.invalid') return fallback
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return fallback
  }
}

/**
 * 过滤运营位/公告/通知/富文本跳转链接，仅允许安全的站内相对路径或 http/https/mailto，拦截 javascript: / data: / 控制字符绕过。
 * 该模块不依赖服务端 API，可安全用于客户端与服务端组件。
 */
export function sanitizeHref(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed || CONTROL_CHARS_OR_BACKSLASH_RE.test(trimmed)) return fallback
  if (trimmed.startsWith('/')) {
    return sanitizeRelativeRedirect(trimmed, fallback)
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
      return trimmed
    }
  } catch {
    // 非法 URL 回退到安全默认值
  }
  return fallback
}
