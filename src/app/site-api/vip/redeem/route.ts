import { NextResponse } from 'next/server'

import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import { formatDate, getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateAdminAnalyticsCache, invalidateCreatorProfileCache } from '@/lib/runtimeCache'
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
      const pool = (
        payload.db as unknown as {
          pool?: {
            connect: () => Promise<{
              query: (
                text: string,
                values?: unknown[],
              ) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>
              release: () => void
            }>
          }
        }
      ).pool
      if (!pool) {
        return NextResponse.json({ error: '数据库连接不可用' }, { status: 500 })
      }

      const client = await pool.connect()
      let committed = false
      let durationDays = 30
      let nextExpiryIso: string | null = null
      let freshUserId = sessionUser.id
      try {
        await client.query('BEGIN')

        // 在事务内行锁读取最新用户状态，杜绝多进程并发覆写 VIP 有效期
        const userRes = await client.query(
          `SELECT id, role, vip_expires_at FROM "users" WHERE "id" = $1 FOR UPDATE`,
          [sessionUser.id],
        )
        const freshUser = userRes.rows[0] as
          | { id: number; role: User['role']; vip_expires_at: string | Date | null }
          | undefined

        if (!freshUser) {
          await client.query('ROLLBACK')
          return NextResponse.json({ error: '用户不存在' }, { status: 401 })
        }
        freshUserId = freshUser.id

        const alreadyLifetime =
          freshUser.role === 'admin' || (freshUser.role === 'vip' && !freshUser.vip_expires_at)
        if (alreadyLifetime) {
          await client.query('ROLLBACK')
          return NextResponse.json(
            { error: '您当前已拥有永久 VIP / 管理员权限，无需消耗兑换码' },
            { status: 400 },
          )
        }

        const codeRes = await client.query(
          `SELECT id, status, duration_days FROM "redeem_codes" WHERE "code" = $1 LIMIT 1 FOR UPDATE`,
          [normalizedCode],
        )
        const redeemDoc = codeRes.rows[0] as
          | { id: number; status: RedeemCode['status']; duration_days: number }
          | undefined
        if (!redeemDoc) {
          await client.query('ROLLBACK')
          return NextResponse.json({ error: '兑换码不存在，请核对后重试' }, { status: 404 })
        }
        if (redeemDoc.status !== 'unused') {
          await client.query('ROLLBACK')
          return NextResponse.json({ error: '该兑换码已被使用或已作废' }, { status: 409 })
        }

        // 原子条件更新：严格在数据库层校验 status = 'unused'，杜绝多进程并发双花
        const consumed = await client.query(
          `UPDATE "redeem_codes"
           SET "status" = 'used',
               "used_by_id" = $1,
               "used_at" = $2,
               "updated_at" = NOW()
           WHERE "id" = $3 AND "status" = 'unused'
           RETURNING "id"`,
          [freshUser.id, new Date().toISOString(), redeemDoc.id],
        )

        if (!consumed.rowCount || consumed.rowCount === 0) {
          await client.query('ROLLBACK')
          return NextResponse.json({ error: '该兑换码已被使用或已作废' }, { status: 409 })
        }

        const parsedDays = Number(redeemDoc.duration_days)
        durationDays = Number.isFinite(parsedDays) && parsedDays >= 0 ? Math.floor(parsedDays) : 30
        if (durationDays > 0) {
          const now = Date.now()
          const currentExpiry = freshUser.vip_expires_at
            ? new Date(freshUser.vip_expires_at).getTime()
            : 0
          const baseTime = currentExpiry > now ? currentExpiry : now
          nextExpiryIso = new Date(baseTime + durationDays * 24 * 60 * 60 * 1000).toISOString()
        }

        await client.query(
          `UPDATE "users"
           SET "role" = 'vip',
               "vip_expires_at" = $1,
               "updated_at" = NOW()
           WHERE "id" = $2`,
          [nextExpiryIso, freshUser.id],
        )

        await client.query('COMMIT')
        committed = true
        invalidateAdminAnalyticsCache()
        invalidateCreatorProfileCache(freshUserId)
      } catch (txErr) {
        if (!committed) {
          await client.query('ROLLBACK').catch(() => {})
        }
        throw txErr
      } finally {
        client.release()
      }

      await createNotification({
        recipientId: freshUserId,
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
      }),
    )
  } catch (err) {
    console.error('[vip/redeem] error:', err)
    return NextResponse.json({ error: '兑换失败，请稍后重试' }, { status: 500 })
  }
}
