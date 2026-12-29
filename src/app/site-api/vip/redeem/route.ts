import { NextResponse } from 'next/server'

import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import { formatDate, getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateAdminAnalyticsCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { RedeemCode, User } from '@/payload-types'

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const sessionUser = await getCurrentUser()
  if (!sessionUser) {
    return NextResponse.json({ error: '请先登录后再兑换 VIP 卡密' }, { status: 401 })
  }

  const rate = checkRateLimit(request, 'vip:redeem', {
    limit: 8,
    windowMs: 15 * 60 * 1000,
    keySuffix: `u:${sessionUser.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 })
    }
    const body = rawBody as { code?: string }
    const normalizedCode = (typeof body.code === 'string' ? body.code : '').trim().toUpperCase()

    if (!normalizedCode) {
      return NextResponse.json({ error: '请输入 VIP 兑换码' }, { status: 400 })
    }
    if (normalizedCode.length > 64) {
      return NextResponse.json({ error: '兑换码格式无效' }, { status: 400 })
    }

    return await withLock(`user:vip:${sessionUser.id}`, () =>
      withLock(`redeem:${normalizedCode}`, async () => {
      const payload = await getPayloadClient()
      const transactionID = await payload.db.beginTransaction?.()
      const txReq = transactionID ? ({ payload, transactionID, context: {} } as never) : undefined

      let committed = false
      try {
        // 在事务内重新读取最新用户状态，避免并发请求覆盖有效期或误消耗永久 VIP 卡密
        const freshUser = (await payload.findByID({
          collection: 'users',
          id: sessionUser.id,
          depth: 0,
          overrideAccess: true,
          ...(txReq ? { req: txReq } : {}),
        })) as User | null

        if (!freshUser) {
          if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
          return NextResponse.json({ error: '用户不存在' }, { status: 401 })
        }

        const alreadyLifetime =
          freshUser.role === 'admin' || (freshUser.role === 'vip' && !freshUser.vipExpiresAt)
        if (alreadyLifetime) {
          if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
          return NextResponse.json(
            { error: '您当前已拥有永久 VIP / 管理员权限，无需消耗兑换码' },
            { status: 400 },
          )
        }

        const res = await payload.find({
          collection: 'redeem-codes',
          where: {
            code: { equals: normalizedCode },
          },
          limit: 1,
          pagination: false,
          depth: 0,
          overrideAccess: true,
          ...(txReq ? { req: txReq } : {}),
        })

        const redeemDoc = res.docs[0] as RedeemCode | undefined
        if (!redeemDoc) {
          if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
          return NextResponse.json({ error: '兑换码不存在，请核对后重试' }, { status: 404 })
        }
        if (redeemDoc.status !== 'unused') {
          if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
          return NextResponse.json({ error: '该兑换码已被使用或已作废' }, { status: 409 })
        }

        // 条件原子更新：仅当 status 仍为 unused 时才消耗卡密，防止多进程并发重复兑换
        const consumed = await payload.update({
          collection: 'redeem-codes',
          where: {
            and: [
              { id: { equals: redeemDoc.id } },
              { status: { equals: 'unused' } },
            ],
          },
          data: {
            status: 'used',
            usedBy: freshUser.id,
            usedAt: new Date().toISOString(),
          },
          overrideAccess: true,
          ...(txReq ? { req: txReq } : {}),
        })

        if (!consumed.docs || consumed.docs.length === 0) {
          if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
          return NextResponse.json({ error: '该兑换码已被使用或已作废' }, { status: 409 })
        }

        const parsedDays = Number(redeemDoc.durationDays)
        const durationDays = Number.isFinite(parsedDays) && parsedDays >= 0 ? Math.floor(parsedDays) : 30
        let nextExpiryIso: string | null = null
        if (durationDays > 0) {
          const now = Date.now()
          const currentExpiry = freshUser.vipExpiresAt ? new Date(freshUser.vipExpiresAt).getTime() : 0
          const baseTime = currentExpiry > now ? currentExpiry : now
          nextExpiryIso = new Date(baseTime + durationDays * 24 * 60 * 60 * 1000).toISOString()
        }

        await payload.update({
          collection: 'users',
          id: freshUser.id,
          data: {
            role: 'vip',
            vipExpiresAt: nextExpiryIso,
          },
          overrideAccess: true,
          ...(txReq ? { req: txReq } : {}),
        })

        if (transactionID) {
          await payload.db.commitTransaction?.(transactionID)
        }
        committed = true
        invalidateAdminAnalyticsCache()

        await createNotification({
          recipientId: freshUser.id,
          type: 'vip',
          title: durationDays === 0 ? 'VIP 卡密兑换成功（永久 VIP）' : `VIP 卡密兑换成功（+${durationDays} 天）`,
          message: nextExpiryIso
            ? `当前 VIP 有效期已顺延至 ${formatDate(nextExpiryIso)}`
            : '您已获得永久 VIP 会员权益',
          link: '/account',
        })

        return NextResponse.json({
          ok: true,
          durationDays,
          vipExpiresAt: nextExpiryIso,
          role: 'vip',
        })
      } catch (txErr) {
        if (transactionID && !committed) {
          await payload.db.rollbackTransaction?.(transactionID).catch(() => {})
        }
        throw txErr
      }
      }),
    )
  } catch (err) {
    console.error('[vip/redeem] error:', err)
    return NextResponse.json({ error: '兑换失败，请稍后重试' }, { status: 500 })
  }
}
