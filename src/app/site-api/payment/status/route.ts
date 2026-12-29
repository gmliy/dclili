import { NextResponse } from 'next/server'

import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import type { Order } from '@/payload-types'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
}

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'payment:status', {
    limit: 40,
    windowMs: 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  const { searchParams } = new URL(request.url)
  const orderNo = (searchParams.get('order') || '').trim()
  if (!orderNo || orderNo.length > 64) {
    return NextResponse.json(
      { error: orderNo ? '订单号格式无效' : '缺少订单号参数' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    )
  }

  try {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'orders',
      where: {
        and: [{ orderNo: { equals: orderNo } }, { user: { equals: user.id } }],
      },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { orderNo: true, status: true, paidAt: true } as never,
      overrideAccess: true,
    })

    const order = res.docs[0] as Order | undefined
    if (!order) {
      return NextResponse.json({ error: '订单不存在' }, { status: 404, headers: PRIVATE_NO_STORE_HEADERS })
    }

    return NextResponse.json(
      {
        ok: true,
        orderNo: order.orderNo,
        status: order.status,
        paidAt: order.paidAt ?? null,
      },
      {
        headers: PRIVATE_NO_STORE_HEADERS,
      },
    )
  } catch (err) {
    console.error('[payment/status] query failed:', err)
    return NextResponse.json(
      { error: '查询订单状态失败，请稍后重试' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS },
    )
  }
}
