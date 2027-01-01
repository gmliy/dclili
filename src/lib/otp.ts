import crypto from 'node:crypto'

export type OtpPurpose = 'register' | 'verify-email' | 'reset-password'

export const OTP_LENGTH = 6
export const OTP_TTL_MINUTES = 10
export const OTP_TTL_MS = OTP_TTL_MINUTES * 60 * 1000
export const OTP_COOLDOWN_SECONDS = 60
export const OTP_COOLDOWN_MS = OTP_COOLDOWN_SECONDS * 1000
export const OTP_MAX_ATTEMPTS = 5

const MAX_OTP_RECORDS = 10_000
const MAX_COOLDOWN_RECORDS = 10_000

type OtpRecord = {
  codeHash: string
  expiresAt: number
  sentAt: number
  attempts: number
}

type OtpStoreState = {
  records: Map<string, OtpRecord>
  cooldowns: Map<string, number>
  lastCleanupAt: number
}

const globalForOtp = globalThis as unknown as { __dcliliOtpStore?: OtpStoreState }

function getStore(): OtpStoreState {
  if (!globalForOtp.__dcliliOtpStore) {
    globalForOtp.__dcliliOtpStore = {
      records: new Map(),
      cooldowns: new Map(),
      lastCleanupAt: Date.now(),
    }
  }
  return globalForOtp.__dcliliOtpStore
}

export function normalizeOtpEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function isValidOtpCode(code: string): boolean {
  return /^\d{6}$/.test(code.trim())
}

function buildKey(purpose: OtpPurpose, email: string): string {
  return `${purpose}:${normalizeOtpEmail(email)}`
}

export function hashOtpCode(purpose: OtpPurpose, email: string, code: string): string {
  return crypto
    .createHash('sha256')
    .update(`${purpose}:${normalizeOtpEmail(email)}:${code.trim()}`)
    .digest('hex')
}

function cleanupStore(now: number): void {
  const store = getStore()
  if (
    now - store.lastCleanupAt < 30_000 &&
    store.records.size < 1_000 &&
    store.cooldowns.size < 1_000
  ) {
    return
  }
  store.lastCleanupAt = now

  for (const [key, rec] of store.records.entries()) {
    if (rec.expiresAt <= now) {
      store.records.delete(key)
    }
  }
  for (const [key, until] of store.cooldowns.entries()) {
    if (until <= now) {
      store.cooldowns.delete(key)
    }
  }

  if (store.records.size > MAX_OTP_RECORDS) {
    const excess = store.records.size - MAX_OTP_RECORDS
    let removed = 0
    for (const key of store.records.keys()) {
      store.records.delete(key)
      removed += 1
      if (removed >= excess) break
    }
  }

  if (store.cooldowns.size > MAX_COOLDOWN_RECORDS) {
    const excess = store.cooldowns.size - MAX_COOLDOWN_RECORDS
    let removed = 0
    for (const key of store.cooldowns.keys()) {
      store.cooldowns.delete(key)
      removed += 1
      if (removed >= excess) break
    }
  }
}

export function checkOtpCooldown(
  purpose: OtpPurpose,
  email: string,
  now = Date.now(),
): { allowed: boolean; retryAfterSeconds: number } {
  cleanupStore(now)
  const store = getStore()
  const key = buildKey(purpose, email)
  const until = store.cooldowns.get(key)
  if (until && until > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((until - now) / 1000)),
    }
  }
  return { allowed: true, retryAfterSeconds: 0 }
}

/**
 * 仅记录同邮箱 60 秒发送冷却（用于找回密码等防邮箱枚举场景，确保不存在的邮箱也表现一致）。
 */
export function markOtpCooldown(purpose: OtpPurpose, email: string, now = Date.now()): void {
  cleanupStore(now)
  const store = getStore()
  store.cooldowns.set(buildKey(purpose, email), now + OTP_COOLDOWN_MS)
}

/**
 * 生成 6 位随机数字验证码，仅保存 SHA-256 哈希，不落明文、不打印日志。
 */
export function issueOtp(
  purpose: OtpPurpose,
  email: string,
  now = Date.now(),
):
  | {
      ok: true
      code: string
      expiresInMinutes: number
      cooldownSeconds: number
    }
  | {
      ok: false
      retryAfterSeconds: number
    } {
  const cooldown = checkOtpCooldown(purpose, email, now)
  if (!cooldown.allowed) {
    return { ok: false, retryAfterSeconds: cooldown.retryAfterSeconds }
  }

  const code = String(crypto.randomInt(100_000, 1_000_000))
  const codeHash = hashOtpCode(purpose, email, code)
  const key = buildKey(purpose, email)
  const store = getStore()

  store.records.set(key, {
    codeHash,
    expiresAt: now + OTP_TTL_MS,
    sentAt: now,
    attempts: 0,
  })
  store.cooldowns.set(key, now + OTP_COOLDOWN_MS)

  return {
    ok: true,
    code,
    expiresInMinutes: OTP_TTL_MINUTES,
    cooldownSeconds: OTP_COOLDOWN_SECONDS,
  }
}

export type VerifyOtpResult =
  | { ok: true }
  | {
      ok: false
      reason: 'invalid_format' | 'not_found' | 'expired' | 'max_attempts' | 'mismatch'
      remainingAttempts?: number
      error: string
    }

/**
 * 校验 6 位数字验证码：
 * - 10 分钟有效；
 * - 累计输错 5 次立即作废；
 * - 校验通过后立即销毁，禁止重放。
 */
export function verifyOtp(
  purpose: OtpPurpose,
  email: string,
  inputCode: string,
  now = Date.now(),
): VerifyOtpResult {
  cleanupStore(now)
  const cleaned = inputCode.trim()
  if (!isValidOtpCode(cleaned)) {
    return {
      ok: false,
      reason: 'invalid_format',
      error: '请输入 6 位数字验证码',
    }
  }

  const store = getStore()
  const key = buildKey(purpose, email)
  const record = store.records.get(key)

  if (!record) {
    return {
      ok: false,
      reason: 'not_found',
      error: '验证码无效或已过期，请重新获取',
    }
  }

  if (now > record.expiresAt) {
    store.records.delete(key)
    return {
      ok: false,
      reason: 'expired',
      error: '验证码已过期，请重新获取',
    }
  }

  const actualHash = hashOtpCode(purpose, email, cleaned)
  const expectedBuf = Buffer.from(record.codeHash, 'hex')
  const actualBuf = Buffer.from(actualHash, 'hex')
  const matched =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf)

  if (matched) {
    store.records.delete(key)
    return { ok: true }
  }

  record.attempts += 1
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    store.records.delete(key)
    return {
      ok: false,
      reason: 'max_attempts',
      remainingAttempts: 0,
      error: `验证码连续输错 ${OTP_MAX_ATTEMPTS} 次已失效，请重新获取`,
    }
  }

  const remaining = OTP_MAX_ATTEMPTS - record.attempts
  return {
    ok: false,
    reason: 'mismatch',
    remainingAttempts: remaining,
    error: `验证码不正确，还可尝试 ${remaining} 次`,
  }
}

export function clearOtp(purpose: OtpPurpose, email: string): void {
  const store = getStore()
  store.records.delete(buildKey(purpose, email))
}
