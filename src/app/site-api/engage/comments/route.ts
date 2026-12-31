import { after, NextResponse } from 'next/server'

import { fetchApprovedCommentsPage } from '@/lib/comments'
import { withLock } from '@/lib/lock'
import { createNotification, notifyAdmins } from '@/lib/notifications'
import {
  getCurrentUser,
  getDisplayName,
  getPayloadClient,
  getSiteSettings,
  hasVipAccess,
  isDocScheduledForFuture,
  resolveMediaUrl,
} from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateCommentsCache } from '@/lib/runtimeCache'
import { findMatchedBlockedWord, forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'
import { formatCommentBanError, getCommentRestrictionStatus } from '@/lib/userRestrictions'
import type { Comment, TargetCollection } from '@/payload-types'

export const dynamic = 'force-dynamic'

const VALID_TYPES: TargetCollection[] = ['videos', 'galleries', 'articles']

const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }

export async function GET(request: Request) {
  const rate = checkRateLimit(request, 'engage:comments:get', {
    limit: 120,
    directLimit: 360,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  const { searchParams } = new URL(request.url)
  const targetType = searchParams.get('targetType') as TargetCollection | null
  const targetId = Number(searchParams.get('targetId'))
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1)
  const limit = Math.min(50, Math.max(1, Number.parseInt(searchParams.get('limit') || '30', 10) || 30))

  if (!targetType || !VALID_TYPES.includes(targetType) || !Number.isInteger(targetId) || targetId <= 0) {
    return NextResponse.json({ error: '无效的查询参数' }, { status: 400, headers: privateHeaders })
  }

  try {
    const [payload, currentUser] = await Promise.all([getPayloadClient(), getCurrentUser()])
    const targetDoc = (await payload
      .findByID({
        collection: targetType,
        id: targetId,
        depth: 0,
        select: { status: true, publishedAt: true } as never,
        overrideAccess: true,
      })
      .catch(() => null)) as { status?: string; publishedAt?: string | null } | null

    if (
      !targetDoc ||
      ((targetDoc.status !== 'published' || isDocScheduledForFuture(targetDoc)) &&
        currentUser?.role !== 'admin')
    ) {
      return NextResponse.json({ error: '目标内容不存在' }, { status: 404, headers: privateHeaders })
    }

    const result = await fetchApprovedCommentsPage(targetType, targetId, page, limit)
    const isPublicCacheable =
      targetDoc.status === 'published' && !isDocScheduledForFuture(targetDoc)

    return NextResponse.json(
      {
        ok: true,
        items: result.items,
        totalDocs: result.totalDocs,
        page: result.page,
        hasNextPage: result.hasNextPage,
      },
      {
        headers: isPublicCacheable
          ? { 'Cache-Control': 'public, max-age=15, stale-while-revalidate=30' }
          : privateHeaders,
      },
    )
  } catch (err) {
    console.error('[engage/comments GET] error:', err)
    return NextResponse.json(
      { error: '加载评论列表失败，请稍后重试' },
      { status: 500, headers: privateHeaders },
    )
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录后再发表评论' }, { status: 401, headers: privateHeaders })
  }

  if (user.role !== 'admin') {
    const commentBan = getCommentRestrictionStatus(user)
    if (commentBan.active) {
      return NextResponse.json(
        { error: formatCommentBanError(commentBan) },
        { status: 403, headers: privateHeaders },
      )
    }
  }

  const rate = checkRateLimit(request, 'engage:comments', {
    limit: 15,
    windowMs: 5 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const settings = await getSiteSettings()
    if (settings.allowComments === false) {
      return NextResponse.json({ error: '站点当前已关闭评论功能' }, { status: 403, headers: privateHeaders })
    }

    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400, headers: privateHeaders })
    }
    const body = rawBody as {
      targetType?: TargetCollection
      targetId?: number
      parentId?: number | null
      content?: string
      turnstileToken?: string
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: privateHeaders })
    }

    const targetType = body.targetType
    const targetId = Number(body.targetId)
    const rawParentId = body.parentId ? Number(body.parentId) : null
    const content = (typeof body.content === 'string' ? body.content : '').trim()

    if (!targetType || !VALID_TYPES.includes(targetType) || !Number.isInteger(targetId) || targetId <= 0) {
      return NextResponse.json({ error: '无效的内容参数' }, { status: 400, headers: privateHeaders })
    }
    if (content.length < 2) {
      return NextResponse.json({ error: '评论内容至少需要 2 个字' }, { status: 400, headers: privateHeaders })
    }
    if (content.length > 1000) {
      return NextResponse.json({ error: '评论内容不能超过 1000 字' }, { status: 400, headers: privateHeaders })
    }
    if (findMatchedBlockedWord(content, settings.commentBlockedWords)) {
      return NextResponse.json(
        { error: '评论内容包含敏感词，请修改后再发布' },
        { status: 400, headers: privateHeaders },
      )
    }

    const payload = await getPayloadClient()

    const targetDoc = (await payload
      .findByID({
        collection: targetType,
        id: targetId,
        depth: 0,
        select: { title: true, slug: true, status: true, publishedAt: true, author: true } as never,
        overrideAccess: true,
      })
      .catch(() => null)) as {
      title?: string
      slug?: string
      status?: string
      publishedAt?: string | null
      author?: number | { id: number } | null
    } | null

    if (
      !targetDoc ||
      ((targetDoc.status !== 'published' || isDocScheduledForFuture(targetDoc)) &&
        user.role !== 'admin')
    ) {
      return NextResponse.json({ error: '评论目标内容不存在或尚未发布' }, { status: 404, headers: privateHeaders })
    }

    let resolvedParentId: number | null = null
    let parentAuthorId: number | null = null

    if (rawParentId && Number.isInteger(rawParentId) && rawParentId > 0) {
      try {
        const parentDoc = (await payload.findByID({
          collection: 'comments',
          id: rawParentId,
          depth: 0,
          overrideAccess: true,
        })) as Comment | null

        if (
          parentDoc &&
          parentDoc.approved === true &&
          parentDoc.targetType === targetType &&
          parentDoc.targetId === targetId
        ) {
          // 统一归入二级回复：若回复的是子评论，则挂在其顶层父评论下
          resolvedParentId =
            typeof parentDoc.parent === 'number'
              ? parentDoc.parent
              : typeof parentDoc.parent === 'object' && parentDoc.parent
                ? parentDoc.parent.id
                : parentDoc.id
          parentAuthorId =
            parentDoc.user && typeof parentDoc.user === 'object' ? parentDoc.user.id : parentDoc.user ?? null
        }
      } catch {
        resolvedParentId = null
      }
    }

    const autoApproved = user.role === 'admin' || settings.commentRequireApproval !== true

    // 使用进程级互斥锁串行化同用户对同作品的评论提交，防止并发绕过 60 秒防重校验
    const createOutcome = await withLock(`comment:${user.id}:${targetType}:${targetId}`, async () => {
      const duplicateSinceIso = new Date(Date.now() - 60_000).toISOString()
      const recentSame = await payload.find({
        collection: 'comments',
        where: {
          and: [
            { user: { equals: user.id } },
            { targetType: { equals: targetType } },
            { targetId: { equals: targetId } },
            { content: { equals: content } },
            { createdAt: { greater_than_equal: duplicateSinceIso } },
          ],
        },
        limit: 1,
        pagination: false,
        depth: 0,
        select: {},
        overrideAccess: true,
      })
      if (recentSame.docs.length > 0) {
        return { duplicate: true as const, created: null }
      }

      const doc = await payload.create({
        collection: 'comments',
        data: {
          user: user.id,
          ...(resolvedParentId ? { parent: resolvedParentId } : {}),
          targetType,
          targetId,
          content,
          approved: autoApproved,
        },
        overrideAccess: true,
      })
      return { duplicate: false as const, created: doc }
    })
    if (createOutcome.duplicate || !createOutcome.created) {
      return NextResponse.json({ error: '请勿重复提交相同的评论内容' }, { status: 409, headers: privateHeaders })
    }
    const created = createOutcome.created
    if (autoApproved) {
      invalidateCommentsCache(targetType, targetId)
    }

    // 审核通过的评论通知被回复者和作品作者；待审核评论通知管理员（全部移入 after() 避免阻塞响应）
    const actorName = getDisplayName(user)
    const actorId = user.id
    const targetTitle = targetDoc?.title || '作品'
    const targetSlug = targetDoc?.slug ? String(targetDoc.slug) : ''
    const authorId =
      typeof targetDoc?.author === 'object' ? targetDoc.author?.id : targetDoc?.author

    after(async () => {
      try {
        if (autoApproved) {
          const link = targetSlug
            ? `/${targetType === 'galleries' ? 'photos' : targetType}/${encodeURIComponent(targetSlug)}`
            : ''
          const notifiedIds = new Set<number>([actorId])

          if (parentAuthorId && !notifiedIds.has(parentAuthorId)) {
            notifiedIds.add(parentAuthorId)
            await createNotification({
              recipientId: parentAuthorId,
              actorId,
              type: 'comment',
              title: `${actorName} 回复了你的评论`,
              message: `「${targetTitle}」：${content.slice(0, 80)}`,
              link,
            })
          }

          if (authorId && !notifiedIds.has(authorId)) {
            await createNotification({
              recipientId: authorId,
              actorId,
              type: 'comment',
              title: `${actorName} 评论了你的作品`,
              message: `「${targetTitle}」：${content.slice(0, 80)}`,
              link,
            })
          }
        } else {
          await notifyAdmins({
            actorId,
            type: 'comment',
            title: `收到待审核评论：${targetTitle.slice(0, 36)}`,
            message: `${actorName}：${content.slice(0, 80)}`,
            link: '/admin/collections/comments',
          })
        }
      } catch {
        // 异步通知发送失败不影响评论主流程
      }
    })

    const authorAvatarUrl = autoApproved ? await resolveMediaUrl(user.avatar, 'thumbnail') : null

    return NextResponse.json({
      ok: true,
      pendingApproval: !autoApproved,
      message: autoApproved ? undefined : '评论已提交，将在管理员审核通过后公开展示。',
      comment: autoApproved
        ? {
            id: created.id,
            parentId: resolvedParentId,
            content: created.content,
            createdAt: created.createdAt,
            author: {
              id: user.id,
              name: getDisplayName(user),
              role: user.role,
              isVipActive: hasVipAccess(user),
              avatarUrl: authorAvatarUrl,
            },
          }
        : undefined,
    }, { headers: privateHeaders })
  } catch (err) {
    console.error('[engage/comments] error:', err)
    return NextResponse.json({ error: '评论发表失败，请稍后重试' }, { status: 500, headers: privateHeaders })
  }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: privateHeaders })
  }

  const rate = checkRateLimit(request, 'engage:comments:delete', {
    limit: 30,
    windowMs: 5 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as { id?: number }
    const commentId = Number(body.id)
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return NextResponse.json({ error: '无效的评论 ID' }, { status: 400, headers: privateHeaders })
    }

    const payload = await getPayloadClient()
    const target = (await payload
      .findByID({
        collection: 'comments',
        id: commentId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as Comment | null

    if (!target) {
      return NextResponse.json({ error: '评论不存在' }, { status: 404, headers: privateHeaders })
    }

    const ownerId = target.user && typeof target.user === 'object' ? target.user.id : target.user ?? null
    if (ownerId !== user.id && user.role !== 'admin') {
      return NextResponse.json({ error: '无权删除他人评论' }, { status: 403, headers: privateHeaders })
    }

    // 子回复与关联举报的级联清理及缓存失效由 Comments 集合 afterDelete 钩子统一执行
    await payload.delete({
      collection: 'comments',
      id: commentId,
      overrideAccess: true,
    })

    return NextResponse.json({ ok: true, id: commentId }, { headers: privateHeaders })
  } catch (err) {
    console.error('[engage/comments DELETE] error:', err)
    return NextResponse.json({ error: '删除评论失败，请稍后重试' }, { status: 500, headers: privateHeaders })
  }
}
