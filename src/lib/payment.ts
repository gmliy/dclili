import crypto from 'node:crypto'

import { getEffectivePaymentConfig } from '@/lib/integrations'
import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import { sendAdminAlert } from '@/lib/webhook'
import { formatDate, getPayloadClient } from '@/lib/payload'
import { invalidateAdminAnalyticsCache, invalidateCreatorProfileCache } from '@/lib/runtimeCache'
import type { Order, User } from '@/payload-types'

export function generateOrderNo(): string {
  const now = new Date()
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('')
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase()
  return `DCL${stamp}${rand}`
}

export function formatPrice(priceCents: number, currency: 'CNY' | 'USD' = 'CNY'): string {
  const amount = (priceCents / 100).toFixed(2)
  return currency === 'USD' ? `$${amount}` : `¥${amount}`
}

export async function getPaymentCapabilities() {
  const cfg = await getEffectivePaymentConfig()
  return {
    stripeEnabled: cfg.stripeEnabled,
    epayEnabled: cfg.epayEnabled,
    hasAnyOnlinePayment: cfg.hasAnyOnlinePayment,
  }
}

/**
 * 易支付标准 MD5 签名生成（按参数名 ASCII 升序拼接，跳过 sign、sign_type 与空值）
 */
export function buildEpaySign(params: Record<string, string>, secretKey: string): string {
  const sortedKeys = Object.keys(params)
    .filter((k) => k !== 'sign' && k !== 'sign_type' && params[k] !== '' && params[k] !== undefined)
    .sort()
  const query = sortedKeys.map((k) => `${k}=${params[k]}`).join('&')
  return crypto.createHash('md5').update(`${query}${secretKey}`).digest('hex')
}

export function verifyEpaySign(
  params: Record<string, string>,
  secretKey: string,
): boolean {
  const received = (params.sign || '').trim().toLowerCase()
  if (!received) return false
  const expected = buildEpaySign(params, secretKey).toLowerCase()
  const receivedBuf = Buffer.from(received, 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  if (receivedBuf.length !== expectedBuf.length) return false
  return crypto.timingSafeEqual(receivedBuf, expectedBuf)
}

/**
 * 验证 Stripe Webhook 签名 (t=...,v1=...)
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
): boolean {
  if (!signatureHeader || !webhookSecret) return false

  const parts = signatureHeader.split(',').reduce<Record<string, string[]>>((acc, item) => {
    const [k, v] = item.split('=')
    if (k && v) {
      acc[k.trim()] = acc[k.trim()] || []
      acc[k.trim()].push(v.trim())
    }
    return acc
  }, {})

  const timestamp = parts.t?.[0]
  const signatures = parts.v1 || []
  if (!timestamp || signatures.length === 0) return false

  // 防重放：允许 5 分钟时间窗口
  const tsSeconds = Number(timestamp)
  if (!Number.isFinite(tsSeconds) || Math.abs(Date.now() / 1000 - tsSeconds) > 300) {
    return false
  }

  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex')

  const expectedBuf = Buffer.from(expected, 'utf8')
  return signatures.some((sig) => {
    const sigBuf = Buffer.from(sig, 'utf8')
    if (sigBuf.length !== expectedBuf.length) return false
    return crypto.timingSafeEqual(sigBuf, expectedBuf)
  })
}

export function computeNextVipState(
  user: Pick<User, 'role' | 'vipExpiresAt'>,
  durationDays: number,
): { nextRole: User['role']; nextExpiry: string | null } {
  const nextRole: User['role'] = user.role === 'admin' ? 'admin' : 'vip'
  let nextExpiry: string | null = null

  if (durationDays > 0) {
    // 若用户原本已是永久 VIP（role=vip 且 vipExpiresAt 为空），保留永久
    const alreadyLifetime = user.role === 'vip' && !user.vipExpiresAt
    if (!alreadyLifetime) {
      const now = Date.now()
      const currentExpiry = user.vipExpiresAt ? new Date(user.vipExpiresAt).getTime() : 0
      const baseTime = currentExpiry > now ? currentExpiry : now
      nextExpiry = new Date(baseTime + durationDays * 24 * 60 * 60 * 1000).toISOString()
    }
  } else {
    // durationDays === 0 表示永久 VIP
    nextExpiry = null
  }

  return { nextRole, nextExpiry }
}

type FulfillOptions = {
  providerTradeNo?: string
  paidAmountCents?: number
  paidCurrency?: string
  expectedProviders?: Array<Order['provider']>
}

/**
 * 串行化且幂等履约订单（结合数据库事务 + 条件原子状态流转）：
 * 校验订单状态、实付金额与币种，防止单/多进程并发回调重复叠加 VIP 时长
 */
export async function fulfillOrder(
  orderNo: string,
  options: FulfillOptions = {},
): Promise<boolean> {
  return withLock(`order:${orderNo}`, async () => {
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
      throw new Error('[payment] database pool unavailable')
    }

    let notifyPayload: {
      userId: number
      planName: string
      orderNo: string
      nextExpiry: string | null
    } | null = null

    const client = await pool.connect()
    let committed = false
    try {
      await client.query('BEGIN')

      const orderRes = await client.query(
        `SELECT id, order_no, user_id, plan_name, duration_days, amount_cents, currency, provider, status
         FROM "orders"
         WHERE "order_no" = $1
         LIMIT 1
         FOR UPDATE`,
        [orderNo],
      )
      const orderRow = orderRes.rows[0] as
        | {
            id: number
            order_no: string
            user_id: number | null
            plan_name: string
            duration_days: number
            amount_cents: number
            currency: string
            provider: string
            status: string
          }
        | undefined

      if (!orderRow) {
        await client.query('ROLLBACK')
        return false
      }
      if (orderRow.status === 'paid') {
        await client.query('ROLLBACK')
        return true
      }
      if (orderRow.status !== 'pending') {
        console.warn(`[payment] refuse to fulfill non-pending order ${orderNo} (status=${orderRow.status})`)
        await client.query('ROLLBACK')
        return false
      }

      if (
        options.expectedProviders &&
        options.expectedProviders.length > 0 &&
        !options.expectedProviders.includes(orderRow.provider as Order['provider'])
      ) {
        console.error(
          `[payment] provider mismatch for order ${orderNo}: expected=${options.expectedProviders.join(',')}, actual=${orderRow.provider}`,
        )
        await client.query('ROLLBACK')
        return false
      }

      if (
        typeof options.paidAmountCents === 'number' &&
        Number.isFinite(options.paidAmountCents) &&
        options.paidAmountCents !== Number(orderRow.amount_cents)
      ) {
        console.error(
          `[payment] amount mismatch for order ${orderNo}: expected=${orderRow.amount_cents}, paid=${options.paidAmountCents}`,
        )
        await client.query('ROLLBACK')
        return false
      }

      if (
        options.paidCurrency &&
        options.paidCurrency.toUpperCase() !== String(orderRow.currency).toUpperCase()
      ) {
        console.error(
          `[payment] currency mismatch for order ${orderNo}: expected=${orderRow.currency}, paid=${options.paidCurrency}`,
        )
        await client.query('ROLLBACK')
        return false
      }

      const userId = Number(orderRow.user_id)
      if (!Number.isInteger(userId) || userId <= 0) {
        await client.query('ROLLBACK')
        return false
      }

      const userRes = await client.query(
        `SELECT id, role, vip_expires_at FROM "users" WHERE "id" = $1 FOR UPDATE`,
        [userId],
      )
      const userRow = userRes.rows[0] as
        | { id: number; role: User['role']; vip_expires_at: string | Date | null }
        | undefined
      if (!userRow) {
        await client.query('ROLLBACK')
        return false
      }

      // 原子条件更新：严格在数据库层要求 status = 'pending'，杜绝多进程并发回调重复履约
      const paidAtIso = new Date().toISOString()
      const updatedOrder = await client.query(
        `UPDATE "orders"
         SET "status" = 'paid',
             "paid_at" = $1,
             "provider_trade_no" = COALESCE($2, "provider_trade_no"),
             "updated_at" = NOW()
         WHERE "id" = $3 AND "status" = 'pending'
         RETURNING "id"`,
        [paidAtIso, options.providerTradeNo ?? null, orderRow.id],
      )
      if (!updatedOrder.rowCount || updatedOrder.rowCount === 0) {
        await client.query('ROLLBACK')
        return true
      }

      const currentExpiryIso =
        userRow.vip_expires_at instanceof Date
          ? userRow.vip_expires_at.toISOString()
          : userRow.vip_expires_at ?? null
      const { nextRole, nextExpiry } = computeNextVipState(
        { role: userRow.role, vipExpiresAt: currentExpiryIso } as User,
        Number(orderRow.duration_days),
      )

      await client.query(
        `UPDATE "users"
         SET "role" = $1,
             "vip_expires_at" = $2,
             "updated_at" = NOW()
         WHERE "id" = $3`,
        [nextRole, nextExpiry, userId],
      )

      await client.query('COMMIT')
      committed = true
      invalidateAdminAnalyticsCache()
      invalidateCreatorProfileCache(userId)

      notifyPayload = {
        userId,
        planName: orderRow.plan_name,
        orderNo: orderRow.order_no,
        nextExpiry,
      }
    } catch (txErr) {
      if (!committed) {
        await client.query('ROLLBACK').catch(() => {})
      }
      throw txErr
    } finally {
      client.release()
    }

    if (notifyPayload) {
      await Promise.allSettled([
        createNotification({
          recipientId: notifyPayload.userId,
          type: 'vip',
          title: `订单支付成功：${notifyPayload.planName}`,
          message: notifyPayload.nextExpiry
            ? `订单 ${notifyPayload.orderNo} 已到账，VIP 有效期至 ${formatDate(notifyPayload.nextExpiry)}`
            : `订单 ${notifyPayload.orderNo} 已到账，您已获得永久 VIP 权限`,
          link: '/account',
        }),
        sendAdminAlert({
          title: `新订单支付成功：${notifyPayload.planName}`,
          message: `订单号：${notifyPayload.orderNo}（用户 ID: ${notifyPayload.userId}）`,
          link: '/admin/collections/orders',
        }),
      ])
    }

    return true
  })
}
