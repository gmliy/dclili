/**
 * 根据实际请求协议判断 Cookie 是否启用 Secure 标志：
 * - 仅在启用反向代理（TRUST_PROXY=true 或 TRUST_CF_HEADER=true）时信任 x-forwarded-proto；
 * - 使用 http://IP:3000 临时调试时自动降级，避免浏览器丢弃登录态 Cookie。
 */
export function shouldUseSecureCookie(request: Request): boolean {
  const trustProxy =
    process.env.TRUST_PROXY === 'true' || process.env.TRUST_CF_HEADER === 'true'
  if (trustProxy) {
    const forwardedProto = request.headers
      .get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim()
      .toLowerCase()
    if (forwardedProto === 'https') return true
    if (forwardedProto === 'http') return false
  }

  try {
    const url = new URL(request.url)
    if (url.protocol === 'https:') return true
    if (url.protocol === 'http:') return false
  } catch {
    // 忽略解析异常，回退到环境变量
  }

  const configuredUrl = process.env.SERVER_URL || process.env.NEXT_PUBLIC_SERVER_URL
  return configuredUrl?.startsWith('https://') ?? false
}
