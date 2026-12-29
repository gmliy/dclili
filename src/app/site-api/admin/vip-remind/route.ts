import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import { formatDate, getCurrentUser, getPayloadClient, getVipRemainingDays } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { User } from '@/payload-types'

const REMIND_TITLE_PREFIX = 'VIP 会员即将到期提醒'

/**
 * 管理员向即将到期的 VIP 会员一键发送续费站内通知（24 小时内对同一用户自动去重）
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const admin = await getCurrentUser()
  if (!admin) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }
  if (admin.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可发送 VIP 到期提醒' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:vip-remind', {
    limit: 10,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${admin.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  return withLock('admin:vip-remind', async () => {
  try {
    const rawBody = await request.json().catch(() => null)
    const body = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {}) as {
      userIds?: number[]
    }

    const payload = await getPayloadClient()
    const now = new Date()
    const nowIso = now.toISOString()
    const in7DaysIso = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const dedupSinceIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()

    const requestedIds = Array.isArray(body.userIds)
      ? Array.from(
          new Set(
            body.userIds
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n) && n > 0),
          ),
        ).slice(0, 100)
      : []

    const usersRes = await payload.find({
      collection: 'users',
      where: {
        and: [
          { role: { equals: 'vip' } },
          { vipExpiresAt: { greater_than: nowIso } },
          { vipExpiresAt: { less_than_equal: in7DaysIso } },
          ...(requestedIds.length > 0 ? [{ id: { in: requestedIds } }] : []),
        ],
      },
      limit: 100,
      pagination: false,
      depth: 0,
      select: { email: true, nickname: true, vipExpiresAt: true, role: true } as never,
      overrideAccess: true,
    })

    const targetUsers = usersRes.docs as User[]
    if (targetUsers.length === 0) {
      return NextResponse.json({ ok: true, sent: 0, skipped: 0, message: '暂无 7 天内到期的 VIP 用户' })
    }

    // 查出过去 24 小时已发过到期提醒的用户 ID（同时兼容 maintenance 与手动提醒），防止重复打扰
    const recentRes = await payload.find({
      collection: 'notifications',
      where: {
        and: [
          { recipient: { in: targetUsers.map((u) => u.id) } },
          { link: { equals: '/vip' } },
          { title: { contains: REMIND_TITLE_PREFIX } },
          { createdAt: { greater_than: dedupSinceIso } },
        ],
      },
      limit: 200,
      pagination: false,
      depth: 0,
      select: { recipient: true } as never,
      overrideAccess: true,
    })

    const recentlyNotified = new Set<number>()
    for (const n of recentRes.docs as Array<{ recipient?: number | { id: number } }>) {
      const rid = typeof n.recipient === 'object' ? Number(n.recipient?.id) : Number(n.recipient)
      if (Number.isInteger(rid) && rid > 0) recentlyNotified.add(rid)
    }

    let sent = 0
    let skipped = 0
    for (const target of targetUsers) {
      if (recentlyNotified.has(target.id)) {
        skipped += 1
        continue
      }
      const daysLeft = getVipRemainingDays(target) ?? 1
      await createNotification({
        recipientId: target.id,
        actorId: admin.id,
        type: 'vip',
        title: `${REMIND_TITLE_PREFIX}（剩余 ${daysLeft} 天）`,
        message: `您的 VIP 会员将于 ${formatDate(target.vipExpiresAt)} 到期，提前续费将在原有效期基础上顺延，不影响已购权益。`,
        link: '/vip',
      })
      sent += 1
    }

    if (sent > 0) {
      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'vip_remind',
        targetType: 'users',
        targetCount: sent,
        summary: `向 ${sent} 位 7 天内到期的 VIP 会员发送续费站内提醒${skipped > 0 ? `（跳过 ${skipped} 位）` : ''}`,
      })
    }

    return NextResponse.json({
      ok: true,
      sent,
      skipped,
      message:
        sent > 0
          ? `已向 ${sent} 位临期 VIP 会员发送续费提醒${skipped > 0 ? `（跳过 ${skipped} 位 24 小时内已提醒用户）` : ''}`
          : `所有临期 VIP 会员在 24 小时内均已发送过提醒（跳过 ${skipped} 位）`,
    })
  } catch (err) {
    console.error('[admin/vip-remind] error:', err)
    return NextResponse.json({ error: '发送 VIP 到期提醒失败' }, { status: 500 })
  }
  })
}
