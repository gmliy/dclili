import { NextResponse } from 'next/server'
import { csvEscape } from '@/lib/csv'

import { recordAdminAudit } from '@/lib/auditLog'

import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import { formatDate, getCurrentUser, getPayloadClient } from '@/lib/payload'
import { computeNextVipState } from '@/lib/payment'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { RedeemCode, User } from '@/payload-types'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }


export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可执行此操作' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'admin:redeem-manage:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const { searchParams } = new URL(request.url)
    const rawStatus = searchParams.get('status') || 'unused'
    const safeStatus: 'unused' | 'used' | 'disabled' | 'all' =
      rawStatus === 'unused' || rawStatus === 'used' || rawStatus === 'disabled'
        ? rawStatus
        : 'all'
    const note = (searchParams.get('note') || '').trim().slice(0, 120)
    const exactBatch = (searchParams.get('batch') || '').trim().slice(0, 120)
    const mode = searchParams.get('mode') || ''
    const format = searchParams.get('format') || 'json'
    const isHeavyQuery = mode === 'batches' || format === 'txt' || format === 'csv'
    const rate = checkRateLimit(
      request,
      isHeavyQuery ? 'admin:redeem-codes:heavy' : 'admin:redeem-codes:get',
      {
        limit: isHeavyQuery ? 15 : 60,
        windowMs: 10 * 60 * 1000,
        keySuffix: `u:${user.id}`,
      },
    )
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds)
    }

    const payload = await getPayloadClient()

    if (mode === 'batches') {
      const batchMap = new Map<
        string,
        {
          batch: string
          total: number
          used: number
          unused: number
          disabled: number
          latestCreatedAt: string
        }
      >()
      let bPage = 1
      while (bPage <= 10) {
        const res = await payload.find({
          collection: 'redeem-codes',
          sort: '-createdAt',
          limit: 500,
          page: bPage,
          depth: 0,
          select: { status: true, note: true, createdAt: true } as never,
          overrideAccess: true,
        })
        for (const d of res.docs as RedeemCode[]) {
          const key = (d.note || '').trim() || '未分组批次'
          const cur = batchMap.get(key) || {
            batch: key,
            total: 0,
            used: 0,
            unused: 0,
            disabled: 0,
            latestCreatedAt: d.createdAt || '',
          }
          cur.total += 1
          if (d.status === 'used') cur.used += 1
          else if (d.status === 'disabled') cur.disabled += 1
          else cur.unused += 1
          if (d.createdAt && d.createdAt > cur.latestCreatedAt) {
            cur.latestCreatedAt = d.createdAt
          }
          batchMap.set(key, cur)
        }
        if (!res.hasNextPage) break
        bPage += 1
      }
      const batches = Array.from(batchMap.values())
        .map((b) => ({
          ...b,
          redeemRate: b.total > 0 ? Math.round((b.used / b.total) * 1000) / 10 : 0,
        }))
        .sort((a, b) => (b.latestCreatedAt > a.latestCreatedAt ? 1 : -1))
      return NextResponse.json(
        { ok: true, batches },
        { headers: { 'Cache-Control': 'private, no-store' } },
      )
    }

    const conditions: Record<string, unknown>[] = []
    if (safeStatus !== 'all') {
      conditions.push({ status: { equals: safeStatus } })
    }
    if (exactBatch === '__ungrouped__') {
      conditions.push({ or: [{ note: { exists: false } }, { note: { equals: '' } }] })
    } else if (exactBatch) {
      conditions.push({ note: { equals: exactBatch } })
    } else if (note) {
      conditions.push({ note: { contains: note } })
    }

    const isExport = format === 'txt' || format === 'csv'
    const docs: RedeemCode[] = []
    let totalDocs = 0
    let page = 1
    const maxPages = isExport ? 10 : 1

    while (page <= maxPages) {
      const res = await payload.find({
        collection: 'redeem-codes',
        ...(conditions.length > 0 ? { where: { and: conditions } as never } : {}),
        sort: '-createdAt',
        limit: 500,
        page,
        depth: 0,
        select: {
          code: true,
          durationDays: true,
          status: true,
          note: true,
          createdAt: true,
          usedAt: true,
        } as never,
        overrideAccess: true,
      })
      totalDocs = res.totalDocs
      docs.push(...(res.docs as RedeemCode[]))
      if (!res.hasNextPage) break
      page += 1
    }

    if (format === 'txt') {
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'redeem_manage',
        targetType: 'redeem-codes',
        targetCount: docs.length,
        summary: `导出卡密 TXT（状态：${safeStatus}${exactBatch ? `，批次：${exactBatch}` : note ? `，备注含：${note}` : ''}，共 ${docs.length} 条）`,
        details: { format: 'txt', status: safeStatus, batch: exactBatch || undefined, note: note || undefined, count: docs.length },
      })
      const text = docs.map((d) => d.code).join('\n')
      return new NextResponse(text, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="dclili-codes-${safeStatus}.txt"`,
          'Cache-Control': 'private, no-store',
        },
      })
    }

    if (format === 'csv') {
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'redeem_manage',
        targetType: 'redeem-codes',
        targetCount: docs.length,
        summary: `导出卡密 CSV（状态：${safeStatus}${exactBatch ? `，批次：${exactBatch}` : note ? `，备注含：${note}` : ''}，共 ${docs.length} 条）`,
        details: { format: 'csv', status: safeStatus, batch: exactBatch || undefined, note: note || undefined, count: docs.length },
      })
      const header = '兑换码,有效天数(0为永久),状态,备注,创建时间'
      const rows = docs.map((d) =>
        [
          csvEscape(d.code),
          String(d.durationDays),
          csvEscape(d.status),
          csvEscape(d.note || ''),
          csvEscape(d.createdAt || ''),
        ].join(','),
      )
      // 加 UTF-8 BOM 方便 Excel 直接打开不乱码
      const csvContent = `\uFEFF${[header, ...rows].join('\r\n')}`
      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="dclili-codes-${safeStatus}.csv"`,
          'Cache-Control': 'private, no-store',
        },
      })
    }

    return NextResponse.json({
      ok: true,
      totalDocs,
      items: docs.map((d) => ({
        id: d.id,
        code: d.code,
        durationDays: d.durationDays,
        status: d.status,
        note: d.note || '',
        createdAt: d.createdAt,
        usedAt: d.usedAt || null,
      })),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[admin/redeem-codes/manage GET] error:', err)
    return NextResponse.json({ error: '读取兑换码列表失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}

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

  const rate = checkRateLimit(request, 'admin:redeem-manage', {
    limit: 30,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as {
      action?: 'disable_batch' | 'grant_vip'
      note?: string
      email?: string
      durationDays?: number
    }

    const payload = await getPayloadClient()

    if (body.action === 'disable_batch') {
      const note = (typeof body.note === 'string' ? body.note : '').trim()
      if (!note) {
        return NextResponse.json({ error: '请输入要作废的批次备注（精确匹配）' }, { status: 400 })
      }

      const isUngrouped = note === '__ungrouped__' || note === '未分组批次'
      const batchWhere = isUngrouped
        ? {
            and: [
              { or: [{ note: { exists: false } }, { note: { equals: '' } }] },
              { status: { equals: 'unused' } },
            ],
          }
        : {
            and: [
              { note: { equals: note } },
              { status: { equals: 'unused' } },
            ],
          }
      const batchLabel = isUngrouped ? '未分组批次' : note

      const updated = await payload.update({
        collection: 'redeem-codes',
        where: batchWhere as never,
        data: { status: 'disabled' },
        overrideAccess: true,
      })

      await recordAdminAudit({
        payload,
        operator: user,
        action: 'redeem_manage',
        targetType: 'redeem-codes',
        targetCount: updated.docs.length,
        summary: `作废批次「${batchLabel}」下 ${updated.docs.length} 张未使用卡密`,
      })
      return NextResponse.json({
        ok: true,
        disabledCount: updated.docs.length,
        message: `已作废批次「${batchLabel}」下 ${updated.docs.length} 张未使用卡密`,
      })
    }

    if (body.action === 'grant_vip') {
      const email = (typeof body.email === 'string' ? body.email : '').trim().toLowerCase()
      const durationDays = Number.parseInt(String(body.durationDays ?? 30), 10)
      const grantNote = (typeof body.note === 'string' ? body.note : '').trim().slice(0, 120)

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: '请输入有效的用户邮箱' }, { status: 400 })
      }
      if (!Number.isFinite(durationDays) || durationDays < 0 || durationDays > 3650) {
        return NextResponse.json({ error: '有效天数需在 0（永久）到 3650 之间' }, { status: 400 })
      }

      const found = await payload.find({
        collection: 'users',
        where: { email: { equals: email } },
        limit: 1,
        pagination: false,
        depth: 0,
        select: { id: true } as never,
        overrideAccess: true,
      })
      const targetUser = found.docs[0] as User | undefined
      if (!targetUser) {
        return NextResponse.json({ error: '未找到该邮箱对应的用户' }, { status: 404 })
      }

      const { nextExpiry } = await withLock(`user:vip:${targetUser.id}`, async () => {
        const freshUser = (await payload.findByID({
          collection: 'users',
          id: targetUser.id,
          depth: 0,
          overrideAccess: true,
        })) as User
        const nextState = computeNextVipState(freshUser, durationDays)
        await payload.update({
          collection: 'users',
          id: targetUser.id,
          data: {
            role: nextState.nextRole,
            vipExpiresAt: nextState.nextExpiry,
          },
          overrideAccess: true,
        })
        return nextState
      })

      await createNotification({
        recipientId: targetUser.id,
        actorId: user.id,
        type: 'vip',
        title:
          durationDays === 0
            ? '管理员已为你开通永久 VIP'
            : `管理员已为你赠送 ${durationDays} 天 VIP 会员`,
        message: [
          nextExpiry ? `当前 VIP 有效期至 ${formatDate(nextExpiry)}` : '你已获得永久 VIP 会员权益',
          grantNote ? `备注：${grantNote}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        link: '/account',
      })

      await recordAdminAudit({
        payload,
        operator: user,
        action: 'redeem_manage',
        targetType: 'redeem-codes',
        targetCount: 1,
        summary: `${
          nextExpiry
            ? `手动为用户 ${email} 开通/延期 VIP（${durationDays} 天）`
            : `手动为用户 ${email} 开通永久 VIP`
        }${grantNote ? ` · 备注：${grantNote}` : ''}`,
        details: grantNote ? { email, durationDays, note: grantNote } : undefined,
      })
      return NextResponse.json({
        ok: true,
        message: nextExpiry
          ? `已为用户 ${email} 开通/延期 VIP，有效期至 ${formatDate(nextExpiry)}`
          : `已为用户 ${email} 开通永久 VIP`,
      })
    }

    return NextResponse.json({ error: '不支持的操作类型' }, { status: 400 })
  } catch (err) {
    console.error('[admin/redeem-codes/manage POST] error:', err)
    return NextResponse.json({ error: '操作失败，请稍后重试' }, { status: 500 })
  }
}
