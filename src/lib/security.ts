import dns from 'node:dns/promises'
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
 * 校验给定 IPv4 / IPv6 字符串是否属于私网、回环、链路本地、云元数据或保留地址段
 *（包含 IPv4-mapped ::ffff:0:0/96、IPv4-compatible ::/96、NAT64 64:ff9b::/96 与 64:ff9b:1::/48）。
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const host = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]
  const ipVer = isIP(host)
  if (ipVer === 4) {
    return isPrivateIPv4Parts(host.split('.').map(Number))
  }
  if (ipVer === 6) {
    if (
      host === '::' ||
      host === '::0' ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('ff') ||
      /^fe[89ab]/i.test(host) ||
      /^0:0:0:0:0:0:0:(0|1)$/.test(host)
    ) {
      return true
    }
    // IPv4-mapped (::ffff:...)、IPv4-compatible (::...)、NAT64 (64:ff9b::... / 64:ff9b:1::...)
    if (
      host.startsWith('64:ff9b:') ||
      host.startsWith('::ffff:') ||
      host.startsWith('0:0:0:0:0:ffff:')
    ) {
      const mappedDotted = host.match(/(\d+\.\d+\.\d+\.\d+)$/)
      if (mappedDotted) {
        return isPrivateIPv4Parts(mappedDotted[1].split('.').map(Number))
      }
      const mappedHex = host.match(/([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i)
      if (mappedHex) {
        const hi = Number.parseInt(mappedHex[1], 16)
        const lo = Number.parseInt(mappedHex[2], 16)
        return isPrivateIPv4Parts([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff])
      }
      return true
    }
    // 拦截 ::/96 IPv4-compatible 地址（如 ::127.0.0.1 或 ::7f00:1）
    if (/^::(?:\d+\.\d+\.\d+\.\d+|[0-9a-f]{1,4}:[0-9a-f]{1,4}|[0-9a-f]{1,4})$/i.test(host)) {
      return true
    }
    return false
  }
  return true
}

/**
 * 校验外部探测 URL（同步字面量检查）是否指向本机或内网私网地址，防止服务端 SSRF 探测。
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
    if (isIP(host) !== 0) {
      return isBlockedIpAddress(host)
    }
    return false
  } catch {
    return true
  }
}

/**
 * 异步 DNS 感知 SSRF 校验：除字面量检查外，解析全部 A/AAAA 记录并拦截任意指向内网/回环/云元数据 IP 的域名。
 */
export async function isBlockedPrivateHostAsync(rawUrl: string): Promise<boolean> {
  if (isBlockedPrivateHost(rawUrl)) return true
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, '')
      .replace(/\.+$/, '')
    if (isIP(host) !== 0) {
      return isBlockedIpAddress(host)
    }
    const records = await dns.lookup(host, { all: true, verbatim: true })
    if (!Array.isArray(records) || records.length === 0) {
      return true
    }
    return records.some((rec) => isBlockedIpAddress(rec.address))
  } catch {
    return true
  }
}

/**
 * 校验 Telegram Bot Token 格式，防止 URL 路径/查询参数注入。
 */
export function isValidTelegramBotToken(token: string): boolean {
  return /^\d+:[A-Za-z0-9_-]{20,120}$/.test(token.trim())
}

/**
 * 解析逗号 / 换行分隔的禁用邮箱域名列表（统一小写并去除前导 @ / *. / .）
 */
export function parseBlockedEmailDomains(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of raw.split(/[,，、;\n\r]+/)) {
    const cleaned = part
      .trim()
      .toLowerCase()
      .replace(/^@+/, '')
      .replace(/^\*+\./, '')
      .replace(/^\.+|\.+$/g, '')
    if (!cleaned || !cleaned.includes('.') || seen.has(cleaned)) continue
    seen.add(cleaned)
    result.push(cleaned)
  }
  return result
}

/**
 * 检查邮箱是否命中禁用域名列表（忽略大小写，支持精确匹配与子域名匹配）
 */
export function findMatchedBlockedEmailDomain(
  email: string,
  rawBlockedDomains: string | null | undefined,
): string | null {
  const blockedList = parseBlockedEmailDomains(rawBlockedDomains)
  if (blockedList.length === 0) return null
  const atIndex = email.lastIndexOf('@')
  if (atIndex < 0) return null
  const domain = email.slice(atIndex + 1).trim().toLowerCase().replace(/\.+$/, '')
  if (!domain) return null
  for (const blocked of blockedList) {
    if (domain === blocked || domain.endsWith(`.${blocked}`)) {
      return blocked
    }
  }
  return null
}

/**
 * 解析逗号 / 换行分隔的评论敏感词列表（统一小写）
 */
export function parseBlockedWords(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of raw.split(/[,，、\n\r]+/)) {
    const cleaned = part.trim().toLowerCase()
    if (!cleaned || seen.has(cleaned)) continue
    seen.add(cleaned)
    result.push(cleaned)
  }
  return result
}

/**
 * 检查文本是否命中评论敏感词列表（忽略大小写）
 */
export function findMatchedBlockedWord(
  content: string,
  rawBlockedWords: string | null | undefined,
): string | null {
  const blockedWords = parseBlockedWords(rawBlockedWords)
  if (blockedWords.length === 0) return null
  const normalized = content.toLowerCase()
  for (const word of blockedWords) {
    if (normalized.includes(word)) {
      return word
    }
  }
  return null
}
