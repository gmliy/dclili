import { after, NextResponse } from 'next/server'

import { withLock } from '@/lib/lock'
import { notifyAdmins } from '@/lib/notifications'
import { getCurrentUser, getDisplayName, getPayloadClient, isDocScheduledForFuture } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'

const VALID_TARGETS = ['videos', 'galleries', 'articles', 'comments'] as const
const VALID_REASONS = ['broken_link', 'inappropriate', 'copyright', 'spam', 'other'] as const

const REASON_LABEL: Record<(typeof VALID_REASONS)[number], string> = {
  broken_link: '资源失效/无法播放',
  inappropriate: '违规或不当内容',
  copyright: '侵权/版权问题',
  spam: '垃圾广告',
  other: '其他问题',
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  const rate = checkRateLimit(request, 'engage:report', {
    limit: 10,
    directLimit: 60,
    windowMs: 15 * 60 * 1000,
    ...(user ? { keySuffix: `u:${user.id}` } : {}),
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
      targetType?: (typeof VALID_TARGETS)[number]
      targetId?: number
      reason?: (typeof VALID_REASONS)[number]
      details?: string
      turnstileToken?: string
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400 })
    }

    const targetType = body.targetType
    const targetId = Number(body.targetId)
    const reason = body.reason || 'broken_link'
    const details = (typeof body.details === 'string' ? body.details : '').trim().slice(0, 500)

    if (
      !targetType ||
      !VALID_TARGETS.includes(targetType) ||
      !Number.isInteger(targetId) ||
      targetId <= 0
    ) {
      return NextResponse.json({ error: '无效的反馈对象' }, { status: 400 })
    }

    if (!VALID_REASONS.includes(reason)) {
      return NextResponse.json({ error: '无效的反馈类型' }, { status: 400 })
    }

    const payload = await getPayloadClient()

    // 校验反馈目标是否真实存在，防止恶意伪造 ID 灌入垃圾举报
    const targetDoc = (await payload
      .findByID({
        collection: targetType,
        id: targetId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as {
      status?: string
      approved?: boolean
      publishedAt?: string | null
      title?: string | null
      slug?: string | null
      content?: string | null
    } | null

    const isVisibleTarget =
      Boolean(targetDoc) &&
      (user?.role === 'admin' ||
        (targetType === 'comments'
          ? targetDoc?.approved === true
          : targetDoc?.status === 'published' && !isDocScheduledForFuture(targetDoc)))

    if (!isVisibleTarget) {
      return NextResponse.json({ error: '反馈的目标内容不存在' }, { status: 404 })
    }

    const createReport = async (): Promise<{ duplicate: boolean }> => {
      if (user) {
        const existingPending = await payload.find({
          collection: 'reports',
          where: {
            and: [
              { reporter: { equals: user.id } },
              { targetType: { equals: targetType } },
              { targetId: { equals: targetId } },
              { status: { equals: 'pending' } },
            ],
          },
          limit: 1,
          pagination: false,
          depth: 0,
          select: {},
          overrideAccess: true,
        })
        if (existingPending.docs.length > 0) {
          return { duplicate: true }
        }
      }

      await payload.create({
        collection: 'reports',
        data: {
          ...(user ? { reporter: user.id } : {}),
          targetType,
          targetId,
          reason,
          details,
          status: 'pending',
        },
        overrideAccess: true,
      })
      return { duplicate: false }
    }

    const result = user
      ? await withLock(`report:${user.id}:${targetType}:${targetId}`, createReport)
      : await createReport()

    if (result.duplicate) {
      return NextResponse.json(
        { error: '你已提交过该内容的反馈，管理员正在处理中，请勿重复提交' },
        { status: 409 },
      )
    }

    // 自动通知管理员有新举报待处理（展示真实作品标题并支持直达作品页）
    const targetLabel =
      targetType === 'comments'
        ? `评论「${(targetDoc?.content || '').trim().slice(0, 36) || '内容评论'}」`
        : targetDoc?.title?.trim()
          ? `《${targetDoc.title.trim()}》`
          : targetType === 'videos'
            ? '视频作品'
            : targetType === 'galleries'
              ? '写真/图集作品'
              : '精选文章'

    const targetLink =
      targetType !== 'comments' && targetDoc?.slug?.trim()
        ? `/${targetType === 'galleries' ? 'photos' : targetType}/${encodeURIComponent(targetDoc.slug.trim())}`
        : '/admin/collections/reports'

    after(async () => {
      try {
        await notifyAdmins({
          actorId: user?.id ?? null,
          type: 'system',
          title: `收到新反馈举报：${REASON_LABEL[reason]}`,
          message: `${user ? getDisplayName(user) : '访客'} 举报了 ${targetLabel}${details ? `：${details.slice(0, 80)}` : ''}`,
          link: targetLink,
        })
      } catch {
        // 异步管理员告警失败不影响反馈主流程
      }
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[engage/report] error:', err)
    return NextResponse.json({ error: '提交反馈失败，请稍后重试' }, { status: 500 })
  }
}
