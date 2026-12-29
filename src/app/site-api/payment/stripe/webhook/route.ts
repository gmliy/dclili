import { NextResponse } from 'next/server'

import { getEffectivePaymentConfig } from '@/lib/integrations'
import { withLock } from '@/lib/lock'
import { getPayloadClient } from '@/lib/payload'
import { fulfillOrder, verifyStripeWebhookSignature } from '@/lib/payment'
import type { Order } from '@/payload-types'

type StripeEvent = {
  type?: string
  data?: {
    object?: {
      client_reference_id?: string | null
      payment_intent?: string | null
      id?: string
      payment_status?: string
      amount_total?: number | null
      currency?: string | null
      refunded?: boolean
      metadata?: {
        orderNo?: string
      }
    }
  }
}

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  try {
    const payCfg = await getEffectivePaymentConfig()
    const webhookSecret = payCfg.stripeWebhookSecret
    if (!payCfg.stripeEnabled || !webhookSecret) {
      return NextResponse.json(
        { error: 'STRIPE_WEBHOOK_SECRET 未配置' },
        { status: 503, headers: NO_STORE_HEADERS },
      )
    }

    const rawBody = await request.text()
    const sigHeader = request.headers.get('stripe-signature')

    if (!verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret)) {
      return NextResponse.json(
        { error: 'Stripe 签名验证失败' },
        { status: 400, headers: NO_STORE_HEADERS },
      )
    }

    const event = JSON.parse(rawBody) as StripeEvent
    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = event.data?.object
      const orderNo = session?.metadata?.orderNo || session?.client_reference_id || ''
      const tradeNo = session?.payment_intent || session?.id || undefined
      const paidAmountCents =
        typeof session?.amount_total === 'number' ? session.amount_total : undefined
      const paidCurrency = session?.currency ? session.currency.toUpperCase() : undefined

      if (orderNo && session?.payment_status !== 'unpaid') {
        const fulfilled = await fulfillOrder(orderNo, {
          providerTradeNo: tradeNo,
          paidAmountCents,
          paidCurrency,
          expectedProviders: ['stripe'],
        })
        if (!fulfilled) {
          console.warn(`[stripe/webhook] fulfillOrder returned false for orderNo=${orderNo}`)
        }
      }
    } else if (
      event.type === 'checkout.session.expired' ||
      event.type === 'checkout.session.async_payment_failed'
    ) {
      const session = event.data?.object
      const orderNo = session?.metadata?.orderNo || session?.client_reference_id || ''
      if (orderNo) {
        await withLock(`order:${orderNo}`, async () => {
          const payload = await getPayloadClient()
          await payload.update({
            collection: 'orders',
            where: {
              and: [
                { orderNo: { equals: orderNo } },
                { provider: { equals: 'stripe' } },
                { status: { equals: 'pending' } },
              ],
            },
            data: { status: 'failed' },
            context: { skipOrderVipSync: true },
            overrideAccess: true,
          })
        })
      }
    } else if (event.type === 'charge.refunded') {
      // 仅在 Stripe 明确标记全额退款 (refunded === true) 时自动回收 VIP；部分退款记录日志交由管理员核对
      const charge = event.data?.object
      const paymentIntentId = charge?.payment_intent
      if (paymentIntentId && charge?.refunded === false) {
        console.warn(
          `[stripe/webhook] partial refund received for payment_intent=${paymentIntentId}, skipping automatic VIP revocation`,
        )
      } else if (paymentIntentId && charge?.refunded === true) {
        await withLock(`stripe:refund:${paymentIntentId}`, async () => {
          const payload = await getPayloadClient()
          const orderRes = await payload.find({
            collection: 'orders',
            where: {
              and: [
                { provider: { equals: 'stripe' } },
                { providerTradeNo: { equals: paymentIntentId } },
                { status: { equals: 'paid' } },
              ],
            },
            limit: 1,
            pagination: false,
            depth: 0,
            overrideAccess: true,
          })
          const matchedOrder = orderRes.docs[0] as Order | undefined
          if (matchedOrder) {
            // 条件原子更新：仅当订单仍为 paid 时流转为 refunded，防止重复 Webhook 并发触发两次 VIP 扣减
            await payload.update({
              collection: 'orders',
              where: {
                and: [
                  { id: { equals: matchedOrder.id } },
                  { status: { equals: 'paid' } },
                ],
              },
              data: { status: 'refunded' },
              overrideAccess: true,
            })
          }
        })
      }
    }

    return NextResponse.json({ received: true }, { headers: NO_STORE_HEADERS })
  } catch (err) {
    console.error('[stripe/webhook] error:', err)
    return NextResponse.json(
      { error: 'Webhook 处理异常' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
}
