import { isIP } from 'node:net'
import { NextResponse } from 'next/server'

type RateLimitRecord = {
  count: number
  resetAt: number
}

const MAX_BUCKETS = 5_000
const buckets = new Map<string, RateLimitRecord>()
let lastCleanupAt = Date.now()

function cleanupExpired(now: number) {
  if (now - lastCleanupAt < 30_000 && buckets.size < 1000) return
  lastCleanupAt = now
  for (const [key, rec] of buckets.entries()) {
    if (rec.resetAt <= now) {
      buckets.delete(key)
    }
  }
  if (buckets.size > MAX_BUCKETS) {
    const excess = buckets.size - MAX_BUCKETS
    let removed = 0
    for (const key of buckets.keys()) {
      buckets.delete(key)
      removed += 1
      if (removed >= excess) break
    }
  }
}

export function isValidIpAddress(value: string | null | undefined): boolean {
  if (!value) return false
  return isIP(value.trim()) !== 0
}

/**
 * 获取客户端 IP：
 * - 仅当显式设置 TRUST_CF_HEADER=true 时才信任 CF-Connecting-IP；
 * - 仅当显式设置 TRUST_PROXY=true（已配置 Nginx 反代且应用仅监听 127.0.0.1）时才信任 X-Real-IP / X-Forwarded-For，
 *   避免直连 3000 端口时攻击者通过伪造请求头绕过限流。
 */
export function getClientIp(request: Request): string {
  if (process.env.TRUST_CF_HEADER === 'true') {
    const cfIp = request.headers.get('cf-connecting-ip')?.trim()
    if (cfIp && isValidIpAddress(cfIp)) return cfIp
  }

  if (process.env.TRUST_PROXY === 'true') {
    const realIp = request.headers.get('x-real-ip')?.trim()
    if (realIp && isValidIpAddress(realIp)) return realIp

    const forwardedRaw = request.headers.get('x-forwarded-for')
    if (forwardedRaw) {
      const parts = forwardedRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => isValidIpAddress(s))
      if (parts.length > 0) {
        return parts[parts.length - 1]
      }
    }
  }

  return 'direct'
}

export function checkRateLimit(
  request: Request,
  bucketName: string,
  options: { limit: number; windowMs: number; keySuffix?: string; directLimit?: number },
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now()
  cleanupExpired(now)

  const ip = getClientIp(request)
  const subject = options.keySuffix
    ? ip === 'direct'
      ? options.keySuffix
      : `${ip}:${options.keySuffix}`
    : ip
  const effectiveLimit =
    ip === 'direct' && !options.keySuffix && typeof options.directLimit === 'number'
      ? options.directLimit
      : options.limit

  const key = `${bucketName}:${subject}`
  const existing = buckets.get(key)

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + options.windowMs })
    return { allowed: true, retryAfterSeconds: 0 }
  }

  if (existing.count >= effectiveLimit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
    return { allowed: false, retryAfterSeconds }
  }

  existing.count += 1
  return { allowed: true, retryAfterSeconds: 0 }
}

export function rateLimitExceededResponse(retryAfterSeconds: number) {
  return NextResponse.json(
    {
      error: `操作过于频繁，请在 ${retryAfterSeconds} 秒后重试`,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfterSeconds),
        'Cache-Control': 'no-store',
      },
    },
  )
}
