export const REPORT_REASON_LABELS: Record<string, string> = {
  cooperation: '合作咨询',
  suggestion: '内容建议',
  broken_link: '资源失效/无法播放',
  inappropriate: '违规或不当内容',
  copyright: '侵权/版权问题',
  spam: '垃圾广告',
  other: '其他问题',
}

export const REPORT_TARGET_TYPE_LABELS: Record<string, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
  comments: '评论',
  site: '在线留言',
}

const SAFE_EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/
const HEADER_INJECTION_RE = /[\r\n\x00-\x1f\x7f]/

export function isSafeEmailAddress(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 254) return false
  if (HEADER_INJECTION_RE.test(trimmed)) return false
  return SAFE_EMAIL_RE.test(trimmed)
}

export function maskEmailAddress(email: string): string {
  const trimmed = email.trim()
  const atIdx = trimmed.indexOf('@')
  if (atIdx <= 0) return trimmed
  const local = trimmed.slice(0, atIdx)
  const domain = trimmed.slice(atIdx + 1)
  if (!domain) return trimmed
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`
  }
  return `${local.slice(0, 2)}***@${domain}`
}

export type ParsedContactMessage = {
  name: string
  email: string | null
  body: string
}

/**
 * 解析在线留言写入 reports.details 的结构化头部：
 * `【在线留言·合作咨询】 称呼：张三｜邮箱：foo@bar.com\n留言正文...`
 */
export function parseContactMessageDetails(details?: string | null): ParsedContactMessage {
  const raw = typeof details === 'string' ? details.trim() : ''
  if (!raw) {
    return { name: '', email: null, body: '' }
  }

  const lines = raw.split(/\r?\n/)
  const firstLine = lines[0]?.trim() || ''
  const hasContactHeader = firstLine.startsWith('【在线留言')

  let name = ''
  let email: string | null = null
  const headerSource = hasContactHeader ? firstLine : raw

  const nameMatch = headerSource.match(/称呼[：:]\s*([^｜|\n\r]+)/)
  if (nameMatch?.[1]) {
    name = nameMatch[1].trim().slice(0, 40)
  }

  const emailMatch = headerSource.match(/邮箱[：:]\s*([^｜|\s\n\r]+)/)
  if (emailMatch?.[1]) {
    const candidate = emailMatch[1].trim()
    if (isSafeEmailAddress(candidate)) {
      email = candidate
    }
  }

  const body = hasContactHeader ? lines.slice(1).join('\n').trim() : raw
  return { name, email, body }
}

export function extractReportContactEmail(
  details?: string | null,
  reporterEmail?: string | null,
): string | null {
  if (isSafeEmailAddress(reporterEmail)) {
    return reporterEmail!.trim()
  }
  const parsed = parseContactMessageDetails(details)
  return parsed.email
}

export function getReportReasonLabel(
  reason?: string | null,
  targetType?: string | null,
  targetId?: number | null,
): string {
  if (!reason) {
    return targetType === 'site' || targetId === 0 ? '在线留言' : '待核查'
  }
  if (reason === 'broken_link' && (targetType === 'galleries' || targetType === 'articles')) {
    return '无法加载/显示异常'
  }
  return REPORT_REASON_LABELS[reason] || reason
}

export function getReportTargetTypeLabel(targetType?: string | null): string {
  if (!targetType) return '内容'
  return REPORT_TARGET_TYPE_LABELS[targetType] || targetType
}
