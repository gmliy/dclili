import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { withLock } from '@/lib/lock'
import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateAdminAnalyticsCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { RedeemCode } from '@/payload-types'

const BATCH_CHUNK_SIZE = 10

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可执行此操作' }, { status: 403 })
  }

  const limit = checkRateLimit(request, 'admin-redeem-batch', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!limit.allowed) {
    return rateLimitExceededResponse(limit.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as {
      count?: number
      durationDays?: number
      note?: string
    }

    const count = Number.parseInt(String(body.count ?? 10), 10)
    const durationDays = Number.parseInt(String(body.durationDays ?? 30), 10)
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 100) : ''

    if (!Number.isFinite(count) || count < 1 || count > 50) {
      return NextResponse.json({ error: '单次生成数量需在 1 到 50 之间' }, { status: 400 })
    }
    if (!Number.isFinite(durationDays) || durationDays < 0 || durationDays > 3650) {
      return NextResponse.json({ error: '有效天数需在 0（永久）到 3650 之间' }, { status: 400 })
    }

    const codes = await withLock(`admin:redeem-codes:batch:${user.id}`, async () => {
      const payload = await getPayloadClient()
      const createdCodes: string[] = []

      // 分批并发写入（每批 10 条），兼顾生成速度与数据库连接池稳定性
      for (let offset = 0; offset < count; offset += BATCH_CHUNK_SIZE) {
        const batchSize = Math.min(BATCH_CHUNK_SIZE, count - offset)
        const createdBatch = await Promise.all(
          Array.from({ length: batchSize }, () =>
            payload.create({
              collection: 'redeem-codes',
              data: {
                code: '',
                durationDays,
                status: 'unused',
                ...(note ? { note } : {}),
              },
              overrideAccess: true,
            }) as Promise<RedeemCode>,
          ),
        )

        for (const created of createdBatch) {
          if (created.code) {
            createdCodes.push(created.code)
          }
        }
      }

      if (createdCodes.length > 0) {
        invalidateAdminAnalyticsCache()
      }

      await recordAdminAudit({
        payload,
        operator: user,
        action: 'redeem_batch_create',
        targetType: 'redeem-codes',
        targetCount: createdCodes.length,
        summary: `批量生成 ${createdCodes.length} 张 VIP 卡密（${durationDays === 0 ? '永久' : `${durationDays} 天`}）`,
        details: note ? { note } : undefined,
      })

      return createdCodes
    })

    return NextResponse.json({
      ok: true,
      count: codes.length,
      durationDays,
      codes,
    })
  } catch (err) {
    console.error('[admin/redeem-codes/batch] error:', err)
    return NextResponse.json({ error: '批量生成兑换码失败，请稍后重试' }, { status: 500 })
  }
}
