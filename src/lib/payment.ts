import crypto from 'node:crypto'

import { getEffectivePaymentConfig } from '@/lib/integrations'
import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import { sendAdminAlert } from '@/lib/webhook'
import { formatDate, getPayloadClient } from '@/lib/payload'
import { invalidateAdminAnalyticsCache } from '@/lib/runtimeCache'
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
    const transactionID = await payload.db.beginTransaction?.()
    const txReq = transactionID
      ? ({ payload, transactionID, context: { skipOrderVipSync: true } } as never)
      : undefined

    let committed = false
    let notifyPayload: {
      userId: number
      planName: string
      orderNo: string
      nextExpiry: string | null
    } | null = null

    try {
      const orderRes = await payload.find({
        collection: 'orders',
        where: { orderNo: { equals: orderNo } },
        limit: 1,
        pagination: false,
        depth: 1,
        overrideAccess: true,
        ...(txReq ? { req: txReq } : {}),
      })

      const order = orderRes.docs[0] as Order | undefined
      if (!order) {
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return false
      }
      if (order.status === 'paid') {
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return true
      }
      if (order.status !== 'pending') {
        console.warn(`[payment] refuse to fulfill non-pending order ${orderNo} (status=${order.status})`)
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return false
      }

      if (
        options.expectedProviders &&
        options.expectedProviders.length > 0 &&
        !options.expectedProviders.includes(order.provider)
      ) {
        console.error(
          `[payment] provider mismatch for order ${orderNo}: expected=${options.expectedProviders.join(',')}, actual=${order.provider}`,
        )
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return false
      }

      if (
        typeof options.paidAmountCents === 'number' &&
        Number.isFinite(options.paidAmountCents) &&
        options.paidAmountCents !== order.amountCents
      ) {
        console.error(
          `[payment] amount mismatch for order ${orderNo}: expected=${order.amountCents}, paid=${options.paidAmountCents}`,
        )
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return false
      }

      if (
        options.paidCurrency &&
        options.paidCurrency.toUpperCase() !== String(order.currency).toUpperCase()
      ) {
        console.error(
          `[payment] currency mismatch for order ${orderNo}: expected=${order.currency}, paid=${options.paidCurrency}`,
        )
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return false
      }

      const userId =
        order.user && typeof order.user === 'object' ? order.user.id : order.user
      if (typeof userId !== 'number' || !Number.isInteger(userId) || userId <= 0) {
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return false
      }
      // 与卡密兑换共享 user:vip:<userId> 进程锁，防止在线支付回调与卡密兑换并发覆写 VIP 有效期
      const vipGrantResult = await withLock(`user:vip:${userId}`, async () => {
        const user = (await payload.findByID({
          collection: 'users',
          id: userId,
          depth: 0,
          overrideAccess: true,
          ...(txReq ? { req: txReq } : {}),
        })) as User | null

        if (!user) {
          return { status: 'missing_user' as const }
        }

        // 条件原子更新：仅当订单仍为 pending 时才流转为 paid，防多进程并发回调重复履约
        const updatedOrder = await payload.update({
          collection: 'orders',
          where: {
            and: [
              { id: { equals: order.id } },
              { status: { equals: 'pending' } },
            ],
          },
          data: {
            status: 'paid',
            paidAt: new Date().toISOString(),
            ...(options.providerTradeNo ? { providerTradeNo: options.providerTradeNo } : {}),
          },
          context: { skipOrderVipSync: true },
          overrideAccess: true,
          ...(txReq ? { req: txReq } : {}),
        })

        if (!updatedOrder.docs || updatedOrder.docs.length === 0) {
          return { status: 'already_paid' as const }
        }

        const { nextRole, nextExpiry } = computeNextVipState(user, order.durationDays)

        await payload.update({
          collection: 'users',
          id: user.id,
          data: {
            role: nextRole,
            vipExpiresAt: nextExpiry,
          },
          overrideAccess: true,
          ...(txReq ? { req: txReq } : {}),
        })

        return { status: 'fulfilled' as const, user, nextExpiry }
      })

      if (vipGrantResult.status === 'missing_user') {
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return false
      }
      if (vipGrantResult.status === 'already_paid') {
        if (transactionID) await payload.db.rollbackTransaction?.(transactionID)
        return true
      }
      const { user, nextExpiry } = vipGrantResult

      if (transactionID) {
        await payload.db.commitTransaction?.(transactionID)
      }
      committed = true
      invalidateAdminAnalyticsCache()

      notifyPayload = {
        userId: user.id,
        planName: order.planName,
        orderNo: order.orderNo,
        nextExpiry,
      }
    } catch (txErr) {
      if (transactionID && !committed) {
        await payload.db.rollbackTransaction?.(transactionID).catch(() => {})
      }
      throw txErr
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
