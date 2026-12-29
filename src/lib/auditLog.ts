import type { Payload } from 'payload'

import { getPayloadClient } from '@/lib/payload'

type AdminAuditInput = {
  payload?: Payload
  operator?: { id?: number | null; email?: string | null } | null
  action: string
  targetType?: string
  targetCount?: number
  summary: string
  details?: Record<string, unknown> | string | null
}

/**
 * 写入管理员关键操作审计日志（非阻塞，写入失败仅记录警告，不影响主业务）
 */
export async function recordAdminAudit(input: AdminAuditInput): Promise<void> {
  try {
    const payload = input.payload ?? (await getPayloadClient())
    const operatorId =
      typeof input.operator?.id === 'number' && Number.isInteger(input.operator.id) && input.operator.id > 0
        ? input.operator.id
        : undefined
    const detailsStr =
      input.details === undefined || input.details === null
        ? undefined
        : typeof input.details === 'string'
          ? input.details.slice(0, 2000)
          : JSON.stringify(input.details).slice(0, 2000)

    await payload.create({
      collection: 'admin-audit-logs',
      data: {
        action: input.action.slice(0, 80),
        ...(operatorId ? { operator: operatorId } : {}),
        operatorEmail: input.operator?.email ? String(input.operator.email).slice(0, 120) : 'admin',
        targetType: input.targetType ? input.targetType.slice(0, 60) : undefined,
        targetCount:
          typeof input.targetCount === 'number' && Number.isFinite(input.targetCount)
            ? Math.max(0, Math.floor(input.targetCount))
            : 1,
        summary: input.summary.slice(0, 300),
        ...(detailsStr ? { details: detailsStr } : {}),
      },
      overrideAccess: true,
    })
  } catch (err) {
    console.warn('[auditLog] 写入管理员操作日志失败:', err instanceof Error ? err.message : err)
  }
}
