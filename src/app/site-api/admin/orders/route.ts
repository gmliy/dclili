import { NextResponse } from 'next/server'
import type { Where } from 'payload'

import { recordAdminAudit } from '@/lib/auditLog'
import { csvEscape } from '@/lib/csv'
import { getCurrentUser, getDisplayName, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Order, User } from '@/payload-types'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }
const VALID_STATUSES = ['pending', 'paid', 'failed', 'refunded'] as const
const VALID_PROVIDERS = ['stripe', 'epay_alipay', 'epay_wxpay'] as const

export async function GET(request: Request) {
  const admin = await getCurrentUser()
  if (!admin) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (admin.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可访问订单对账' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:orders:get', {
    limit: 90,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${admin.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const url = new URL(request.url)
    const statusFilter = (url.searchParams.get('status') || 'all').trim()
    const providerFilter = (url.searchParams.get('provider') || 'all').trim()
    const startDate = (url.searchParams.get('startDate') || '').trim()
    const endDate = (url.searchParams.get('endDate') || '').trim()
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80)
    const format = (url.searchParams.get('format') || 'json').trim()
    const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1)
    const limit = Math.min(50, Math.max(10, Number.parseInt(url.searchParams.get('limit') || '20', 10) || 20))

    const payload = await getPayloadClient()
    const conditions: Where[] = []

    if ((VALID_STATUSES as readonly string[]).includes(statusFilter)) {
      conditions.push({ status: { equals: statusFilter } })
    }
    if ((VALID_PROVIDERS as readonly string[]).includes(providerFilter)) {
      conditions.push({ provider: { equals: providerFilter } })
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      conditions.push({ createdAt: { greater_than_equal: new Date(`${startDate}T00:00:00+08:00`).toISOString() } })
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      conditions.push({ createdAt: { less_than_equal: new Date(`${endDate}T23:59:59.999+08:00`).toISOString() } })
    }
    if (q) {
      const orConds: Where[] = [
        { orderNo: { contains: q } },
        { providerTradeNo: { contains: q } },
        { planName: { contains: q } },
      ]
      // 也允许按用户邮箱搜索
      const matchedUsers = await payload.find({
        collection: 'users',
        where: {
          or: [{ email: { contains: q } }, { nickname: { contains: q } }],
        },
        limit: 30,
        pagination: false,
        depth: 0,
        select: { id: true } as never,
        overrideAccess: true,
      })
      const userIds = (matchedUsers.docs as Array<{ id: number }>)
        .map((u) => Number(u.id))
        .filter((n) => Number.isInteger(n) && n > 0)
      if (userIds.length > 0) {
        orConds.push({ user: { in: userIds } })
      }
      conditions.push({ or: orConds })
    }

    const where: Where | undefined =
      conditions.length > 1 ? { and: conditions } : conditions.length === 1 ? conditions[0] : undefined

    // CSV 导出分支：严格按照当前筛选条件导出
    if (format === 'csv') {
      const exportRes = await payload.find({
        collection: 'orders',
        ...(where ? { where } : {}),
        sort: '-createdAt',
        limit: 3000,
        pagination: false,
        depth: 1,
        overrideAccess: true,
      })
      const header = [
        '订单号',
        '第三方交易号',
        '用户邮箱',
        '用户昵称',
        '套餐名称',
        '有效天数',
        '金额',
        '币种',
        '支付渠道',
        '状态',
        '创建时间',
        '支付时间',
      ]
      const rows = (exportRes.docs as Order[]).map((o) => {
        const u = typeof o.user === 'object' && o.user ? (o.user as User) : null
        return [
          o.orderNo || o.id,
          o.providerTradeNo || '',
          u?.email || (typeof o.user === 'number' ? `UID:${o.user}` : ''),
          u ? getDisplayName(u) : '',
          o.planName || '',
          o.durationDays ?? 0,
          ((Number(o.amountCents || 0)) / 100).toFixed(2),
          o.currency || 'CNY',
          o.provider || '',
          o.status || '',
          o.createdAt || '',
          o.paidAt || '',
        ]
      })
      const lines = [header.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))]
      const dateStamp = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
      return new NextResponse(`\uFEFF${lines.join('\r\n')}`, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="dclili-reconcile-orders-${dateStamp}.csv"`,
          'Cache-Control': 'private, no-store',
        },
      })
    }

    const [pageRes, aggRes] = await Promise.all([
      payload.find({
        collection: 'orders',
        ...(where ? { where } : {}),
        sort: '-createdAt',
        page,
        limit,
        depth: 1,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'orders',
        ...(where ? { where } : {}),
        sort: '-createdAt',
        limit: 2000,
        pagination: false,
        depth: 0,
        select: { status: true, amountCents: true, currency: true } as never,
        overrideAccess: true,
      }),
    ])

    let paidCount = 0
    let paidCnyCents = 0
    let paidUsdCents = 0
    let refundedCount = 0
    for (const o of aggRes.docs as Array<{ status?: string; amountCents?: number; currency?: string }>) {
      if (o.status === 'paid') {
        paidCount += 1
        const amt = Number(o.amountCents ?? 0) || 0
        if (o.currency === 'USD') paidUsdCents += amt
        else paidCnyCents += amt
      } else if (o.status === 'refunded') {
        refundedCount += 1
      }
    }

    const items = (pageRes.docs as Order[]).map((o) => {
      const u = typeof o.user === 'object' && o.user ? (o.user as User) : null
      return {
        id: o.id,
        orderNo: o.orderNo,
        providerTradeNo: o.providerTradeNo || '',
        userId: u ? u.id : typeof o.user === 'number' ? o.user : 0,
        userEmail: u?.email || '',
        userName: u ? getDisplayName(u) : `用户 #${typeof o.user === 'number' ? o.user : '-'}`,
        planName: o.planName,
        durationDays: o.durationDays,
        amountCents: o.amountCents,
        currency: o.currency,
        provider: o.provider,
        status: o.status,
        createdAt: o.createdAt,
        paidAt: o.paidAt || null,
        adminUrl: `/admin/collections/orders/${o.id}`,
      }
    })

    return NextResponse.json(
      {
        ok: true,
        items,
        page: pageRes.page || 1,
        totalPages: pageRes.totalPages || 1,
        totalDocs: pageRes.totalDocs || 0,
        summary: {
          totalMatched: pageRes.totalDocs || 0,
          paidCount,
          refundedCount,
          paidCnyCents,
          paidUsdCents,
        },
      },
      { headers: PRIVATE_NO_STORE },
    )
  } catch (err) {
    console.error('[admin/orders GET] error:', err)
    return NextResponse.json({ error: '读取订单列表失败' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const admin = await getCurrentUser()
  if (!admin) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (admin.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可执行订单状态调整' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:orders:post', {
    limit: 30,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${admin.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    const body = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {}) as {
      action?: 'update_status'
      orderId?: number
      status?: 'paid' | 'failed' | 'refunded'
      note?: string
    }

    const orderId = Number(body.orderId)
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json({ error: '无效的订单 ID' }, { status: 400, headers: PRIVATE_NO_STORE })
    }
    if (body.action !== 'update_status' || !body.status || !['paid', 'failed', 'refunded'].includes(body.status)) {
      return NextResponse.json({ error: '不支持的订单状态操作' }, { status: 400, headers: PRIVATE_NO_STORE })
    }

    const payload = await getPayloadClient()
    const existing = (await payload
      .findByID({ collection: 'orders', id: orderId, depth: 0, overrideAccess: true })
      .catch(() => null)) as Order | null
    if (!existing) {
      return NextResponse.json({ error: '订单不存在' }, { status: 404, headers: PRIVATE_NO_STORE })
    }
    if (existing.status === body.status) {
      return NextResponse.json({ ok: true, message: '订单已处于该状态' }, { headers: PRIVATE_NO_STORE })
    }

    // 状态流转防呆：禁止直接将 pending 标为 refunded
    if (existing.status !== 'paid' && body.status === 'refunded') {
      return NextResponse.json({ error: '仅已支付订单支持标记退款' }, { status: 400, headers: PRIVATE_NO_STORE })
    }

    const note = (typeof body.note === 'string' ? body.note : '').trim().slice(0, 200)
    await payload.update({
      collection: 'orders',
      id: orderId,
      data: { status: body.status },
      overrideAccess: true,
    })

    const statusTextMap = { paid: '已支付（自动补发 VIP）', failed: '已关闭/失败', refunded: '已退款（自动扣减 VIP）' }
    await recordAdminAudit({
      payload,
      operator: admin,
      action: 'order_status_update',
      targetType: 'orders',
      targetCount: 1,
      summary: `订单 ${existing.orderNo} 状态变更：${existing.status} → ${body.status}${note ? ` · ${note}` : ''}`,
      details: {
        changes: {
          orderNo: { before: existing.orderNo, after: existing.orderNo },
          status: { before: existing.status, after: body.status },
          ...(note ? { note: { before: '', after: note } } : {}),
        },
      },
    })

    return NextResponse.json(
      { ok: true, message: `订单 ${existing.orderNo} 已更新为${statusTextMap[body.status]}` },
      { headers: PRIVATE_NO_STORE },
    )
  } catch (err) {
    console.error('[admin/orders POST] error:', err)
    return NextResponse.json({ error: '订单状态更新失败' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}
