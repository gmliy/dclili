import { isIP } from 'node:net'
import { NextResponse } from 'next/server'

export { sanitizeHref } from '@/lib/url'

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function extractHost(urlStr: string): string {
  try {
    return new URL(urlStr).host.toLowerCase()
  } catch {
    return ''
  }
}

/**
 * 校验敏感写请求的 Origin / Referer 是否与当前站点同源，
 * 配合 HttpOnly + SameSite=Lax Cookie 强化 CSRF 防护。
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get('origin')?.trim()
  const referer = request.headers.get('referer')?.trim()

  const candidateUrl = origin || referer
  if (!candidateUrl) {
    // 非浏览器客户端或同源无 Origin/Referer 请求默认放行（依赖认证 Cookie 与限流）
    return true
  }

  const candidateHost = extractHost(candidateUrl)
  if (!candidateHost) {
    return false
  }

  const allowedHosts = new Set<string>()
  const trustProxy = process.env.TRUST_PROXY === 'true' || process.env.TRUST_CF_HEADER === 'true'
  if (trustProxy) {
    const forwardedHost = request.headers
      .get('x-forwarded-host')
      ?.split(',')[0]
      ?.trim()
      .toLowerCase()
    if (forwardedHost) allowedHosts.add(forwardedHost)
  }

  const host = request.headers.get('host')?.trim().toLowerCase()
  if (host) allowedHosts.add(host)

  const configuredUrl = process.env.SERVER_URL || process.env.NEXT_PUBLIC_SERVER_URL
  if (configuredUrl) {
    const configuredHost = extractHost(configuredUrl)
    if (configuredHost) allowedHosts.add(configuredHost)
  }

  return allowedHosts.has(candidateHost)
}

export function forbiddenOriginResponse() {
  return NextResponse.json(
    { error: '非法跨站请求来源' },
    { status: 403, headers: { 'Cache-Control': 'no-store' } },
  )
}

function isPrivateIPv4Parts(parts: number[]): boolean {
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true
  }
  return (
    parts[0] === 0 ||
    parts[0] === 10 ||
    parts[0] === 127 ||
    parts[0] >= 224 ||
    (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 0 && (parts[2] === 0 || parts[2] === 2)) ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)) ||
    (parts[0] === 198 && parts[1] === 51 && parts[2] === 100) ||
    (parts[0] === 203 && parts[1] === 0 && parts[2] === 113)
  )
}

/**
 * 校验外部探测 URL 是否指向本机或内网私网地址，防止服务端 SSRF 探测。
 */
export function isBlockedPrivateHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true
    const host = parsed.hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, '')
      .replace(/\.+$/, '')
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '0.0.0.0' ||
      host === '::' ||
      host === '::0' ||
      host === '::1'
    ) {
      return true
    }
    if (isIP(host) === 4) {
      return isPrivateIPv4Parts(host.split('.').map(Number))
    }
    if (isIP(host) === 6) {
      if (
        host.startsWith('fc') ||
        host.startsWith('fd') ||
        host.startsWith('ff') ||
        /^fe[89ab]/i.test(host) ||
        /^0:0:0:0:0:0:0:(0|1)$/.test(host)
      ) {
        return true
      }
      const mappedDotted = host.match(/^(?:::ffff:|0:0:0:0:0:ffff:)(\d+\.\d+\.\d+\.\d+)$/i)
      if (mappedDotted) {
        return isPrivateIPv4Parts(mappedDotted[1].split('.').map(Number))
      }
      const mappedHex = host.match(/^(?:::ffff:|0:0:0:0:0:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i)
      if (mappedHex) {
        const hi = Number.parseInt(mappedHex[1], 16)
        const lo = Number.parseInt(mappedHex[2], 16)
        return isPrivateIPv4Parts([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff])
      }
    }
    return false
  } catch {
    return true
  }
}
