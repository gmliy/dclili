export const PERMANENT_BAN_ISO = '2099-12-31T23:59:59.000Z'
const PERMANENT_THRESHOLD_MS = Date.UTC(2090, 0, 1)

export type RestrictionDurationDays = 0 | 1 | 3 | 7 | 30

export type RestrictionStatus = {
  active: boolean
  isPermanent: boolean
  until: string | null
}

type RestrictableUserLike = {
  bannedUntil?: string | null
  commentBannedUntil?: string | null
  submitBannedUntil?: string | null
  lockUntil?: string | null
}

export function formatRestrictionTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
}

export function computeRestrictionUntilIso(durationDays: number): string {
  if (durationDays === 0) return PERMANENT_BAN_ISO
  const safeDays = Math.max(1, Math.min(3650, Math.floor(durationDays)))
  return new Date(Date.now() + safeDays * 24 * 60 * 60 * 1000).toISOString()
}

export function parseRestrictionDurationDays(raw: unknown): RestrictionDurationDays | null {
  const n = Number(raw)
  if (n === 0 || n === 1 || n === 3 || n === 7 || n === 30) {
    return n
  }
  return null
}

function evaluateUntil(iso: string | null | undefined): RestrictionStatus {
  if (!iso) return { active: false, isPermanent: false, until: null }
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms) || ms <= Date.now()) {
    return { active: false, isPermanent: false, until: null }
  }
  const isPermanent = ms >= PERMANENT_THRESHOLD_MS
  return {
    active: true,
    isPermanent,
    until: isPermanent ? null : iso,
  }
}

export function getAccountBanStatus(user: RestrictableUserLike | null | undefined): RestrictionStatus {
  if (!user) return { active: false, isPermanent: false, until: null }
  const fromBannedUntil = evaluateUntil(user.bannedUntil)
  if (fromBannedUntil.active) return fromBannedUntil
  // 兼容旧版通过 lockUntil 写入的永久封禁记录
  const fromLockUntil = evaluateUntil(user.lockUntil)
  if (fromLockUntil.active && fromLockUntil.isPermanent) return fromLockUntil
  return { active: false, isPermanent: false, until: null }
}

export function getCommentRestrictionStatus(user: RestrictableUserLike | null | undefined): RestrictionStatus {
  if (!user) return { active: false, isPermanent: false, until: null }
  return evaluateUntil(user.commentBannedUntil)
}

export function getSubmitRestrictionStatus(user: RestrictableUserLike | null | undefined): RestrictionStatus {
  if (!user) return { active: false, isPermanent: false, until: null }
  return evaluateUntil(user.submitBannedUntil)
}

export function formatAccountBanError(status: RestrictionStatus): string {
  if (status.isPermanent || !status.until) {
    return '该账号已被永久封禁，如有疑问请联系管理员'
  }
  return `该账号已被封禁，解除时间：${formatRestrictionTime(status.until)}`
}

export function formatCommentBanError(status: RestrictionStatus): string {
  if (status.isPermanent || !status.until) {
    return '你的账号已被永久禁止评论，如有疑问请联系管理员'
  }
  return `你的账号已被禁止评论，解除时间：${formatRestrictionTime(status.until)}`
}

export function formatSubmitBanError(status: RestrictionStatus): string {
  if (status.isPermanent || !status.until) {
    return '你的账号已被永久禁止投稿，如有疑问请联系管理员'
  }
  return `你的账号已被禁止投稿，解除时间：${formatRestrictionTime(status.until)}`
}
