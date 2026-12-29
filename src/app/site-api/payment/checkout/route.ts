import { NextResponse } from 'next/server'

import { getEffectivePaymentConfig } from '@/lib/integrations'
import { withLock } from '@/lib/lock'
import { buildEpaySign, generateOrderNo } from '@/lib/payment'
import { getCurrentUser, getPayloadClient, getServerUrl, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Plan } from '@/payload-types'

type CheckoutProvider = 'stripe' | 'epay_alipay' | 'epay_wxpay'

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录后再购买 VIP 套餐' }, { status: 401 })
  }

  const alreadyLifetime =
    user.role === 'admin' || (user.role === 'vip' && !user.vipExpiresAt)
  if (alreadyLifetime) {
    return NextResponse.json(
      { error: '您当前已拥有永久 VIP / 管理员权限，无需重复购买套餐' },
      { status: 400 },
    )
  }

  const rate = checkRateLimit(request, 'payment:checkout', {
    limit: 10,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 })
    }
    const body = rawBody as {
      planId?: number
      provider?: CheckoutProvider
    }

    const planId = Number(body.planId)
    const provider = body.provider

    if (
      !Number.isInteger(planId) ||
      planId <= 0 ||
      !provider ||
      !['stripe', 'epay_alipay', 'epay_wxpay'].includes(provider)
    ) {
      return NextResponse.json({ error: '无效的套餐或支付方式参数' }, { status: 400 })
    }

    // 先校验支付渠道配置，避免配置缺失时写入脏订单（优先后台「服务集成」，回退 .env）
    const payCfg = await getEffectivePaymentConfig()
    const stripeKey = payCfg.stripeSecretKey
    const stripeWebhookSecret = payCfg.stripeWebhookSecret
    const epayUrl = payCfg.epayApiUrl
    const epayPid = payCfg.epayPid
    const epayKey = payCfg.epayKey

    if (provider === 'stripe' && (!payCfg.stripeEnabled || !stripeKey || !stripeWebhookSecret)) {
      return NextResponse.json({ error: '服务器尚未完整配置 Stripe 密钥与 Webhook 密钥' }, { status: 503 })
    }
    if (provider !== 'stripe' && (!payCfg.epayEnabled || !epayUrl || !epayPid || !epayKey)) {
      return NextResponse.json({ error: '服务器尚未配置易支付参数' }, { status: 503 })
    }

    const [payload, settings] = await Promise.all([getPayloadClient(), getSiteSettings()])
    const siteName = settings.siteName || 'DCLILI'

    const plan = (await payload
      .findByID({
        collection: 'plans',
        id: planId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as Plan | null

    if (!plan || plan.active === false) {
      return NextResponse.json({ error: '该套餐不存在或已下架' }, { status: 404 })
    }

    // 易支付仅支持人民币，防止美元套餐被按等值数字当人民币收款
    if (provider !== 'stripe' && plan.currency !== 'CNY') {
      return NextResponse.json(
        { error: '易支付（支付宝/微信）仅支持人民币 (CNY) 套餐，请改用 Stripe 支付' },
        { status: 400 },
      )
    }

    const serverUrl = getServerUrl()

    return await withLock(`checkout:${user.id}:${plan.id}:${provider}`, async () => {
      // 10 秒内防并发/连点重复生成相同套餐的待支付订单
      const recentPendingSince = new Date(Date.now() - 10_000).toISOString()
      const recentPending = await payload.find({
        collection: 'orders',
        where: {
          and: [
            { user: { equals: user.id } },
            { plan: { equals: plan.id } },
            { provider: { equals: provider } },
            { status: { equals: 'pending' } },
            { createdAt: { greater_than_equal: recentPendingSince } },
          ],
        },
        limit: 1,
        pagination: false,
        depth: 0,
        select: { orderNo: true } as never,
        overrideAccess: true,
      })
      if (recentPending.docs.length > 0) {
        return NextResponse.json(
          { error: '支付订单正在创建中，请勿重复提交' },
          { status: 429 },
        )
      }

      const orderNo = generateOrderNo()

      // 1. 创建待支付订单记录
      const createdOrder = await payload.create({
      collection: 'orders',
      data: {
        orderNo,
        user: user.id,
        plan: plan.id,
        planName: plan.name,
        durationDays: plan.durationDays,
        amountCents: plan.priceCents,
        currency: plan.currency,
        provider,
        status: 'pending',
      },
      overrideAccess: true,
    })

    // 2. 分发到 Stripe Checkout
    if (provider === 'stripe') {
      const form = new URLSearchParams()
      form.set('mode', 'payment')
      form.set('success_url', `${serverUrl}/account?paid=1&order=${encodeURIComponent(orderNo)}`)
      form.set('cancel_url', `${serverUrl}/vip?canceled=1`)
      form.set('client_reference_id', orderNo)
      form.set('customer_email', user.email)
      form.set('metadata[orderNo]', orderNo)
      form.set('metadata[userId]', String(user.id))
      form.set('line_items[0][quantity]', '1')
      form.set('line_items[0][price_data][currency]', plan.currency.toLowerCase())
      form.set('line_items[0][price_data][unit_amount]', String(plan.priceCents))
      form.set('line_items[0][price_data][product_data][name]', `${siteName} ${plan.name}`)
      if (plan.description) {
        form.set('line_items[0][price_data][product_data][description]', plan.description.slice(0, 200))
      }

      try {
        const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(12_000),
        })

        const stripeJson = (await stripeRes.json().catch(() => ({}))) as {
          url?: string
          error?: { message?: string }
        }

        if (!stripeRes.ok || !stripeJson.url) {
          await payload.update({
            collection: 'orders',
            id: createdOrder.id,
            data: { status: 'failed' },
            overrideAccess: true,
          })
          console.error('[payment/checkout] Stripe session error:', stripeJson.error?.message || stripeRes.status)
          return NextResponse.json(
            { error: '创建 Stripe 支付会话失败，请稍后重试或联系管理员' },
            { status: 502, headers: { 'Cache-Control': 'private, no-store' } },
          )
        }

        return NextResponse.json({ ok: true, orderNo, checkoutUrl: stripeJson.url })
      } catch (stripeErr) {
        await payload
          .update({
            collection: 'orders',
            id: createdOrder.id,
            data: { status: 'failed' },
            overrideAccess: true,
          })
          .catch(() => {})
        throw stripeErr
      }
    }

    // 3. 分发到易支付（支付宝 / 微信）
    const epayType = provider === 'epay_alipay' ? 'alipay' : 'wxpay'
    const params: Record<string, string> = {
      pid: epayPid!,
      type: epayType,
      out_trade_no: orderNo,
      notify_url: `${serverUrl}/site-api/payment/epay/notify`,
      return_url: `${serverUrl}/account?paid=1&order=${encodeURIComponent(orderNo)}`,
      name: `${siteName}-${plan.name}`,
      money: (plan.priceCents / 100).toFixed(2),
      sitename: siteName,
    }

    const sign = buildEpaySign(params, epayKey!)
    const query = new URLSearchParams({
      ...params,
      sign,
      sign_type: 'MD5',
    })

    const checkoutUrl = `${epayUrl}/submit.php?${query.toString()}`
    return NextResponse.json({ ok: true, orderNo, checkoutUrl })
    })
  } catch (err) {
    console.error('[payment/checkout] error:', err)
    return NextResponse.json({ error: '发起支付失败，请稍后重试' }, { status: 500 })
  }
}
