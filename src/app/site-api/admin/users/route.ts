import { NextResponse } from 'next/server'
import type { Where } from 'payload'

import { recordAdminAudit } from '@/lib/auditLog'
import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import {
  formatDate,
  getCurrentUser,
  getDisplayName,
  getPayloadClient,
  getVipRemainingDays,
  hasVipAccess,
} from '@/lib/payload'
import { computeNextVipState } from '@/lib/payment'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import {
  computeRestrictionUntilIso,
  formatRestrictionTime,
  getAccountBanStatus,
  getCommentRestrictionStatus,
  getSubmitRestrictionStatus,
  parseRestrictionDurationDays,
} from '@/lib/userRestrictions'
import type { Comment, Order, RedeemCode, User } from '@/payload-types'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

type ExtendedUser = User & { lockUntil?: string | null; sessionVersion?: number | null }

function serializeAdminUser(u: ExtendedUser, currentAdminId: number) {
  const ban = getAccountBanStatus(u)
  const commentBan = getCommentRestrictionStatus(u)
  const submitBan = getSubmitRestrictionStatus(u)
  return {
    id: u.id,
    email: u.email,
    nickname: u.nickname || '',
    displayName: getDisplayName(u),
    role: u.role,
    isSelf: u.id === currentAdminId,
    isVipActive: hasVipAccess(u),
    vipExpiresAt: u.vipExpiresAt || null,
    vipDaysLeft: getVipRemainingDays(u),
    emailVerified: u.emailVerified !== false,
    isBanned: ban.active,
    bannedUntil: ban.until,
    isPermanentBan: ban.active && ban.isPermanent,
    isCommentBanned: commentBan.active,
    commentBannedUntil: commentBan.until,
    isPermanentCommentBan: commentBan.active && commentBan.isPermanent,
    isSubmitBanned: submitBan.active,
    submitBannedUntil: submitBan.until,
    isPermanentSubmitBan: submitBan.active && submitBan.isPermanent,
    lockUntil: u.lockUntil || null,
    createdAt: u.createdAt,
    adminUrl: `/admin/collections/users/${u.id}`,
  }
}

function formatDurationLabel(days: number): string {
  return days === 0 ? '永久' : `${days} 天`
}

export async function GET(request: Request) {
  const admin = await getCurrentUser()
  if (!admin) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (admin.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可访问用户管理' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:users:get', {
    limit: 90,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${admin.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const url = new URL(request.url)
    const userIdParam = Number(url.searchParams.get('userId') || 0)
    const payload = await getPayloadClient()

    // 单用户详情：VIP 状态 + 订单记录 + 评论记录 + 卡密核销记录
    if (Number.isInteger(userIdParam) && userIdParam > 0) {
      const target = (await payload
        .findByID({
          collection: 'users',
          id: userIdParam,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => null)) as (User & { lockUntil?: string | null }) | null

      if (!target) {
        return NextResponse.json({ error: '用户不存在' }, { status: 404, headers: PRIVATE_NO_STORE })
      }

      const [ordersRes, commentsRes, codesRes] = await Promise.all([
        payload.find({
          collection: 'orders',
          where: { user: { equals: userIdParam } },
          sort: '-createdAt',
          limit: 30,
          depth: 0,
          overrideAccess: true,
        }),
        payload.find({
          collection: 'comments',
          where: { user: { equals: userIdParam } },
          sort: '-createdAt',
          limit: 30,
          depth: 0,
          overrideAccess: true,
        }),
        payload.find({
          collection: 'redeem-codes',
          where: { usedBy: { equals: userIdParam } },
          sort: '-usedAt',
          limit: 20,
          depth: 0,
          overrideAccess: true,
        }),
      ])

      const rawComments = commentsRes.docs as Comment[]
      const targetIdsByType: Record<'videos' | 'galleries' | 'articles', number[]> = {
        videos: [],
        galleries: [],
        articles: [],
      }
      for (const c of rawComments) {
        if (
          (c.targetType === 'videos' || c.targetType === 'galleries' || c.targetType === 'articles') &&
          Number.isInteger(c.targetId) &&
          c.targetId > 0
        ) {
          targetIdsByType[c.targetType].push(c.targetId)
        }
      }

      const slugMap = new Map<string, { slug: string; title: string }>()
      await Promise.all(
        (['videos', 'galleries', 'articles'] as const).map(async (col) => {
          const ids = Array.from(new Set(targetIdsByType[col]))
          if (ids.length === 0) return
          const resDocs = await payload
            .find({
              collection: col,
              where: { id: { in: ids } },
              limit: ids.length,
              pagination: false,
              depth: 0,
              select: { slug: true, title: true } as never,
              overrideAccess: true,
            })
            .catch(() => null)
          if (!resDocs) return
          for (const d of resDocs.docs as Array<{ id: number; slug?: string | null; title?: string | null }>) {
            slugMap.set(`${col}:${d.id}`, {
              slug: typeof d.slug === 'string' ? d.slug : '',
              title: typeof d.title === 'string' ? d.title : '',
            })
          }
        }),
      )

      return NextResponse.json(
        {
          ok: true,
          currentAdminId: admin.id,
          user: serializeAdminUser(target, admin.id),
          orders: (ordersRes.docs as Order[]).map((o) => ({
            id: o.id,
            orderNo: o.orderNo,
            planName: o.planName,
            amountCents: o.amountCents,
            currency: o.currency,
            provider: o.provider,
            status: o.status,
            durationDays: o.durationDays,
            createdAt: o.createdAt,
            paidAt: o.paidAt || null,
          })),
          comments: rawComments.map((c) => {
            const meta = slugMap.get(`${c.targetType}:${c.targetId}`)
            const routePrefix = c.targetType === 'galleries' ? 'photos' : c.targetType
            const targetUrl = meta?.slug
              ? `/${routePrefix}/${encodeURIComponent(meta.slug)}`
              : `/admin/collections/${c.targetType}/${c.targetId}`
            return {
              id: c.id,
              targetType: c.targetType,
              targetId: c.targetId,
              targetTitle: meta?.title || '',
              targetUrl,
              content: c.content,
              approved: c.approved !== false,
              createdAt: c.createdAt,
            }
          }),
          redeemCodes: (codesRes.docs as RedeemCode[]).map((rc) => ({
            id: rc.id,
            code: rc.code,
            durationDays: rc.durationDays,
            note: rc.note || '',
            usedAt: rc.usedAt || null,
          })),
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    // 用户列表搜索与筛选
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80)
    const roleFilter = (url.searchParams.get('role') || 'all').trim()
    const statusFilter = (url.searchParams.get('status') || 'all').trim()
    const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1)
    const limit = Math.min(50, Math.max(10, Number.parseInt(url.searchParams.get('limit') || '20', 10) || 20))
    const nowIso = new Date().toISOString()

    const conditions: Where[] = []
    if (roleFilter === 'admin' || roleFilter === 'vip' || roleFilter === 'member') {
      conditions.push({ role: { equals: roleFilter } })
    }
    if (statusFilter === 'banned') {
      conditions.push({
        or: [{ bannedUntil: { greater_than: nowIso } }, { lockUntil: { greater_than: nowIso } }],
      })
    } else if (statusFilter === 'active') {
      conditions.push({
        and: [
          { or: [{ bannedUntil: { exists: false } }, { bannedUntil: { less_than_equal: nowIso } }] },
          { or: [{ lockUntil: { exists: false } }, { lockUntil: { less_than_equal: nowIso } }] },
        ],
      })
    } else if (statusFilter === 'restricted') {
      conditions.push({
        or: [{ commentBannedUntil: { greater_than: nowIso } }, { submitBannedUntil: { greater_than: nowIso } }],
      })
    } else if (statusFilter === 'unverified') {
      conditions.push({ emailVerified: { equals: false } })
    }
    if (q) {
      const orConds: Where[] = [
        { email: { contains: q } },
        { nickname: { contains: q } },
      ]
      if (/^\d+$/.test(q)) {
        orConds.push({ id: { equals: Number(q) } })
      }
      conditions.push({ or: orConds })
    }

    const where: Where | undefined =
      conditions.length > 1 ? { and: conditions } : conditions.length === 1 ? conditions[0] : undefined

    const res = await payload.find({
      collection: 'users',
      ...(where ? { where } : {}),
      sort: '-createdAt',
      page,
      limit,
      depth: 0,
      overrideAccess: true,
    })

    const items = (res.docs as ExtendedUser[]).map((u) => serializeAdminUser(u, admin.id))

    return NextResponse.json(
      {
        ok: true,
        items,
        page: res.page || 1,
        totalPages: res.totalPages || 1,
        totalDocs: res.totalDocs || 0,
      },
      { headers: PRIVATE_NO_STORE },
    )
  } catch (err) {
    console.error('[admin/users GET] error:', err)
    return NextResponse.json({ error: '读取用户列表失败' }, { status: 500, headers: PRIVATE_NO_STORE })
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
    return NextResponse.json({ error: '仅管理员可执行用户管理操作' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:users:post', {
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
      action?:
        | 'ban'
        | 'unban'
        | 'restrict_comment'
        | 'unrestrict_comment'
        | 'restrict_submit'
        | 'unrestrict_submit'
        | 'reset_password'
        | 'grant_vip'
        | 'set_role'
        | 'revoke_vip'
      userId?: number
      role?: 'member' | 'vip' | 'admin'
      reason?: string
      newPassword?: string
      durationDays?: number
      note?: string
    }

    const userId = Number(body.userId)
    if (!Number.isInteger(userId) || userId <= 0) {
      return NextResponse.json({ error: '无效的用户 ID' }, { status: 400, headers: PRIVATE_NO_STORE })
    }

    const payload = await getPayloadClient()
    const target = (await payload
      .findByID({
        collection: 'users',
        id: userId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as (User & { lockUntil?: string | null; sessionVersion?: number | null }) | null

    if (!target) {
      return NextResponse.json({ error: '用户不存在' }, { status: 404, headers: PRIVATE_NO_STORE })
    }

    if (body.action === 'ban') {
      if (target.id === admin.id || target.role === 'admin') {
        return NextResponse.json({ error: '禁止封禁管理员账号' }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      const durationDays =
        body.durationDays === undefined ? 0 : parseRestrictionDurationDays(body.durationDays)
      if (durationDays === null) {
        return NextResponse.json(
          { error: '封禁时长仅支持 1 天、3 天、7 天、30 天或永久（0）' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }
      const reason = (typeof body.reason === 'string' ? body.reason : '').trim().slice(0, 200)
      const bannedUntil = computeRestrictionUntilIso(durationDays)
      const nextSessionVersion = (Number(target.sessionVersion ?? 0) || 0) + 1
      const updated = (await payload.update({
        collection: 'users',
        id: target.id,
        data: {
          bannedUntil,
          lockUntil: null,
          sessionVersion: nextSessionVersion,
        } as never,
        overrideAccess: true,
      })) as ExtendedUser

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_ban',
        targetType: 'users',
        targetCount: 1,
        summary: `封禁用户 ${target.email}（${formatDurationLabel(durationDays)}）${reason ? ` · 原因：${reason}` : ''}`,
        details: { userId: target.id, email: target.email, durationDays, bannedUntil, reason },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message:
            durationDays === 0
              ? `已永久封禁用户 ${target.email}，其现有登录态已立即失效`
              : `已封禁用户 ${target.email}（${durationDays} 天，至 ${formatRestrictionTime(bannedUntil)}），其现有登录态已立即失效`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'unban') {
      const updated = (await payload.update({
        collection: 'users',
        id: target.id,
        data: {
          bannedUntil: null,
          lockUntil: null,
          loginAttempts: 0,
        } as never,
        overrideAccess: true,
      })) as ExtendedUser

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_unban',
        targetType: 'users',
        targetCount: 1,
        summary: `解除封禁用户 ${target.email}`,
        details: { userId: target.id, email: target.email },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message: `已解除封禁用户 ${target.email}`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'restrict_comment') {
      if (target.id === admin.id || target.role === 'admin') {
        return NextResponse.json({ error: '禁止限制管理员账号' }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      const durationDays =
        body.durationDays === undefined ? 0 : parseRestrictionDurationDays(body.durationDays)
      if (durationDays === null) {
        return NextResponse.json(
          { error: '禁评时长仅支持 1 天、3 天、7 天、30 天或永久（0）' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }
      const commentBannedUntil = computeRestrictionUntilIso(durationDays)
      const updated = (await payload.update({
        collection: 'users',
        id: target.id,
        data: { commentBannedUntil } as never,
        overrideAccess: true,
      })) as ExtendedUser

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_restrict_comment',
        targetType: 'users',
        targetCount: 1,
        summary: `禁止用户 ${target.email} 评论（${formatDurationLabel(durationDays)}）`,
        details: { userId: target.id, email: target.email, durationDays, commentBannedUntil },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message:
            durationDays === 0
              ? `已永久禁止 ${target.email} 发表评论`
              : `已禁止 ${target.email} 发表评论（${durationDays} 天，至 ${formatRestrictionTime(commentBannedUntil)}）`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'unrestrict_comment') {
      const updated = (await payload.update({
        collection: 'users',
        id: target.id,
        data: { commentBannedUntil: null } as never,
        overrideAccess: true,
      })) as ExtendedUser

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_unrestrict_comment',
        targetType: 'users',
        targetCount: 1,
        summary: `解除用户 ${target.email} 禁止评论限制`,
        details: { userId: target.id, email: target.email },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message: `已解除 ${target.email} 的禁止评论限制`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'restrict_submit') {
      if (target.id === admin.id || target.role === 'admin') {
        return NextResponse.json({ error: '禁止限制管理员账号' }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      const durationDays =
        body.durationDays === undefined ? 0 : parseRestrictionDurationDays(body.durationDays)
      if (durationDays === null) {
        return NextResponse.json(
          { error: '禁投时长仅支持 1 天、3 天、7 天、30 天或永久（0）' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }
      const submitBannedUntil = computeRestrictionUntilIso(durationDays)
      const updated = (await payload.update({
        collection: 'users',
        id: target.id,
        data: { submitBannedUntil } as never,
        overrideAccess: true,
      })) as ExtendedUser

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_restrict_submit',
        targetType: 'users',
        targetCount: 1,
        summary: `禁止用户 ${target.email} 投稿（${formatDurationLabel(durationDays)}）`,
        details: { userId: target.id, email: target.email, durationDays, submitBannedUntil },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message:
            durationDays === 0
              ? `已永久禁止 ${target.email} 提交投稿`
              : `已禁止 ${target.email} 提交投稿（${durationDays} 天，至 ${formatRestrictionTime(submitBannedUntil)}）`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'unrestrict_submit') {
      const updated = (await payload.update({
        collection: 'users',
        id: target.id,
        data: { submitBannedUntil: null } as never,
        overrideAccess: true,
      })) as ExtendedUser

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_unrestrict_submit',
        targetType: 'users',
        targetCount: 1,
        summary: `解除用户 ${target.email} 禁止投稿限制`,
        details: { userId: target.id, email: target.email },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message: `已解除 ${target.email} 的禁止投稿限制`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'reset_password') {
      if (target.role === 'admin' && target.id !== admin.id) {
        return NextResponse.json({ error: '不能直接重置其他管理员的密码' }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : ''
      if (newPassword.length < 8 || newPassword.length > 128) {
        return NextResponse.json({ error: '新密码长度需在 8 到 128 个字符之间' }, { status: 400, headers: PRIVATE_NO_STORE })
      }

      await payload.update({
        collection: 'users',
        id: target.id,
        data: { password: newPassword } as never,
        overrideAccess: true,
      })

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_reset_password',
        targetType: 'users',
        targetCount: 1,
        summary: `重置用户 ${target.email} 的登录密码并强制下线旧会话`,
        details: { userId: target.id, email: target.email },
      })

      return NextResponse.json(
        { ok: true, message: `已重置用户 ${target.email} 的密码，原有登录态已失效` },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'grant_vip') {
      const durationDays = Number.parseInt(String(body.durationDays ?? 30), 10)
      const note = (typeof body.note === 'string' ? body.note : '').trim().slice(0, 120)
      if (!Number.isFinite(durationDays) || durationDays < 0 || durationDays > 3650) {
        return NextResponse.json({ error: '有效天数需在 0（永久）到 3650 之间' }, { status: 400, headers: PRIVATE_NO_STORE })
      }

      const { nextExpiry, updated } = await withLock(`user:vip:${target.id}`, async () => {
        const fresh = (await payload.findByID({
          collection: 'users',
          id: target.id,
          depth: 0,
          overrideAccess: true,
        })) as User
        const nextState = computeNextVipState(fresh, durationDays)
        const updatedDoc = (await payload.update({
          collection: 'users',
          id: target.id,
          data: {
            role: nextState.nextRole,
            vipExpiresAt: nextState.nextExpiry,
          },
          overrideAccess: true,
        })) as ExtendedUser
        return { ...nextState, updated: updatedDoc }
      })

      await createNotification({
        recipientId: target.id,
        actorId: admin.id,
        type: 'vip',
        title:
          durationDays === 0
            ? '管理员已为你开通永久 VIP'
            : `管理员已为你赠送 ${durationDays} 天 VIP 会员`,
        message: [
          nextExpiry ? `当前 VIP 有效期至 ${formatDate(nextExpiry)}` : '你已获得永久 VIP 会员权益',
          note ? `备注：${note}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        link: '/account',
      })

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_vip_grant',
        targetType: 'users',
        targetCount: 1,
        summary: `用户管理页为 ${target.email} 开通/延期 VIP（${durationDays === 0 ? '永久' : `${durationDays} 天`}）${note ? ` · ${note}` : ''}`,
        details: { userId: target.id, email: target.email, durationDays, note },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message: nextExpiry
            ? `已为 ${target.email} 延期 VIP，当前有效期至 ${formatDate(nextExpiry)}`
            : `已为 ${target.email} 开通永久 VIP`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'set_role') {
      const nextRole = body.role
      if (nextRole !== 'member' && nextRole !== 'vip' && nextRole !== 'admin') {
        return NextResponse.json({ error: '无效的用户角色' }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      if (target.id === admin.id && nextRole !== 'admin') {
        return NextResponse.json({ error: '禁止降权当前登录的管理员账号' }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      if (target.role === nextRole) {
        return NextResponse.json({ ok: true, message: '用户角色未发生变化' }, { headers: PRIVATE_NO_STORE })
      }

      const updated = (await payload.update({
        collection: 'users',
        id: target.id,
        data: {
          role: nextRole,
          ...(nextRole === 'member' ? { vipExpiresAt: null } : {}),
        },
        overrideAccess: true,
      })) as ExtendedUser

      const roleNameMap: Record<'member' | 'vip' | 'admin', string> = {
        member: '普通用户',
        vip: 'VIP 会员',
        admin: '管理员',
      }
      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_role_change',
        targetType: 'users',
        targetCount: 1,
        summary: `调整用户 ${target.email} 角色：${roleNameMap[target.role]} -> ${roleNameMap[nextRole]}`,
        details: { userId: target.id, email: target.email, fromRole: target.role, toRole: nextRole },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message: `已将 ${target.email} 的角色更新为「${roleNameMap[nextRole]}」`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'revoke_vip') {
      if (target.id === admin.id || target.role === 'admin') {
        return NextResponse.json(
          { error: '管理员账号不支持直接回收 VIP，请先调整角色' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }

      const updated = await withLock(`user:vip:${target.id}`, async () => {
        return (await payload.update({
          collection: 'users',
          id: target.id,
          data: {
            role: 'member',
            vipExpiresAt: null,
          },
          overrideAccess: true,
        })) as ExtendedUser
      })

      await createNotification({
        recipientId: target.id,
        actorId: admin.id,
        type: 'vip',
        title: 'VIP 会员权益已回收',
        message: '管理员已取消你的 VIP 会员权益，如有疑问请联系站点管理员。',
        link: '/account',
      })

      await recordAdminAudit({
        payload,
        operator: admin,
        action: 'user_revoke_vip',
        targetType: 'users',
        targetCount: 1,
        summary: `取消/回收用户 ${target.email} 的 VIP 权益`,
        details: { userId: target.id, email: target.email, prevRole: target.role, prevVipExpiresAt: target.vipExpiresAt || null },
      })

      return NextResponse.json(
        {
          ok: true,
          user: serializeAdminUser(updated, admin.id),
          message: `已取消并清零 ${target.email} 的 VIP 权益`,
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    return NextResponse.json({ error: '不支持的操作类型' }, { status: 400, headers: PRIVATE_NO_STORE })
  } catch (err) {
    console.error('[admin/users POST] error:', err)
    return NextResponse.json({ error: '操作失败，请稍后重试' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}
