/**
 * 过滤运营位/公告/通知跳转链接，仅允许相对路径或 http/https，拦截 javascript: / data: 等危险协议。
 * 该模块不依赖服务端 API，可安全用于客户端与服务端组件。
 */
export function sanitizeHref(raw: string | null | undefined, fallback = '/'): string {
  if (!raw) return fallback
  const trimmed = raw.trim()
  if (!trimmed) return fallback
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed
    }
  } catch {
    // 非法 URL 回退到安全默认值
  }
  return fallback
}
