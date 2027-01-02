import { after, NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { isEmailConfigured, sendReportReplyEmail } from '@/lib/email'
import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import { extractLexicalMediaIds, extractMediaId } from '@/lib/mediaAccess'
import { getCurrentUser, getDisplayName, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import {
  extractReportContactEmail,
  getReportReasonLabel,
  getReportTargetTypeLabel,
  maskEmailAddress,
  parseContactMessageDetails,
} from '@/lib/reportLabels'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Gallery, User } from '@/payload-types'

type ModeratePayload = {
  type?: 'videos' | 'galleries' | 'articles' | 'comments' | 'reports'
  id?: number
  ids?: number[]
  action?: 'approve' | 'reject' | 'delete' | 'resolve' | 'dismiss'
  reason?: string
  notifyReporter?: boolean
  sendEmail?: boolean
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
    return NextResponse.json({ error: '仅管理员可执行审核操作' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:moderate', {
    limit: 120,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as ModeratePayload
    const { type, action } = body
    const id = Number(body.id)
    const batchIds = Array.isArray(body.ids)
      ? Array.from(new Set(body.ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))).slice(0, 50)
      : []
    const reason = (typeof body.reason === 'string' ? body.reason : '').trim().slice(0, 300)
    const notifyReporter = body.notifyReporter === true
    const shouldSendEmail = body.sendEmail === true

    if (!type || !action || (batchIds.length === 0 && (!Number.isInteger(id) || id <= 0))) {
      return NextResponse.json({ error: '无效的审核参数' }, { status: 400 })
    }

    // 批量审核分支（支持批量通过/删除评论，批量标记举报已处理/已忽略，批量通过稿件）
    if (batchIds.length > 0) {
      const payload = await getPayloadClient()
      let count = 0

      if (type === 'comments' && (action === 'approve' || action === 'delete' || action === 'reject')) {
        for (const cid of batchIds) {
          if (action === 'approve') {
            await payload
              .update({ collection: 'comments', id: cid, data: { approved: true }, overrideAccess: true })
              .then(() => { count += 1 })
              .catch(() => {})
          } else {
            await payload
              .delete({ collection: 'comments', id: cid, overrideAccess: true })
              .then(() => { count += 1 })
              .catch(() => {})
          }
        }
        void recordAdminAudit({
          payload,
          operator: { id: user.id, email: user.email },
          action: action === 'approve' ? 'moderate_comment_approve' : 'moderate_comment_delete',
          targetType: 'comments',
          targetCount: count,
          summary: `批量${action === 'approve' ? '审核通过' : '删除'} ${count} 条评论`,
          details: { ids: batchIds },
        })
        return NextResponse.json({
          ok: true,
          count,
          message: `已批量${action === 'approve' ? '通过' : '删除'} ${count} 条评论`,
        })
      }

      if (type === 'reports' && (action === 'resolve' || action === 'dismiss')) {
        const targetStatus = action === 'resolve' ? 'resolved' : 'dismissed'
        for (const rid of batchIds) {
          await payload
            .update({ collection: 'reports', id: rid, data: { status: targetStatus }, overrideAccess: true })
            .then(() => { count += 1 })
            .catch(() => {})
        }
        void recordAdminAudit({
          payload,
          operator: { id: user.id, email: user.email },
          action: action === 'resolve' ? 'moderate_report_resolve' : 'moderate_report_dismiss',
          targetType: 'reports',
          targetCount: count,
          summary: `批量${action === 'resolve' ? '处理' : '忽略'} ${count} 条举报${reason ? `（备注：${reason}）` : ''}`,
          details: { reportIds: batchIds, status: targetStatus, ...(reason ? { note: reason } : {}) },
        })
        return NextResponse.json({
          ok: true,
          count,
          message: `已批量将 ${count} 条举报标记为${action === 'resolve' ? '已处理' : '已忽略'}`,
        })
      }

      if ((type === 'videos' || type === 'galleries' || type === 'articles') && action === 'approve') {
        const nowIso = new Date().toISOString()
        for (const did of batchIds) {
          await payload
            .update({
              collection: type,
              id: did,
              data: { status: 'published', publishedAt: nowIso },
              overrideAccess: true,
            })
            .then(() => { count += 1 })
            .catch(() => {})
        }
        void recordAdminAudit({
          payload,
          operator: { id: user.id, email: user.email },
          action: 'moderate_approve',
          targetType: type,
          targetCount: count,
          summary: `批量审核通过并发布 ${count} 条稿件`,
          details: { ids: batchIds },
        })
        return NextResponse.json({
          ok: true,
          count,
          message: `已批量通过并发布 ${count} 条投稿`,
        })
      }

      return NextResponse.json({ error: '不支持的批量审核操作类型' }, { status: 400 })
    }

    return await withLock(`moderate:${type}:${id}`, async () => {
    const payload = await getPayloadClient()

    if (type === 'videos' || type === 'galleries' || type === 'articles') {
      const doc = (await payload
        .findByID({
          collection: type,
          id,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => null)) as {
        id: number
        title?: string
        slug?: string
        author?: number | { id: number } | null
        status?: string
        images?: Gallery['images']
        coverImage?: number | { id: number } | null
        content?: unknown
      } | null

      if (!doc) {
        return NextResponse.json({ error: '目标内容不存在' }, { status: 404 })
      }

      if (action === 'approve') {
        if (doc.status === 'published') {
          return NextResponse.json({ ok: true, message: '该内容已是发布状态' })
        }

        const updated = (await payload.update({
          collection: type,
          id,
          data: {
            status: 'published',
            publishedAt: new Date().toISOString(),
          },
          context: { skipApprovalNotification: true },
          overrideAccess: true,
        })) as { slug?: string; title?: string }

        const authorId =
          typeof doc.author === 'object' && doc.author ? doc.author.id : doc.author
        if (typeof authorId === 'number' && authorId > 0 && authorId !== user.id) {
          const finalSlug = updated?.slug || doc.slug || ''
          const detailLink = finalSlug ? `/${type === 'galleries' ? 'photos' : type}/${encodeURIComponent(finalSlug)}` : '/'
          await createNotification({
            recipientId: authorId,
            actorId: user.id,
            type: 'system',
            title: `你的投稿已审核通过：${String(updated?.title || doc.title || '').slice(0, 40)}`,
            message: '内容已正式发布上线，点击即可查看。',
            link: detailLink,
          })
        }

        void recordAdminAudit({
          payload,
          operator: { id: user.id, email: user.email },
          action: 'moderate_approve',
          targetType: type,
          targetCount: 1,
          summary: `审核通过发布：${String(updated?.title || doc.title || `#${id}`).slice(0, 80)}`,
        })
        return NextResponse.json({ ok: true, message: '已审核通过并发布' })
      }

      if (action === 'reject') {
        if (doc.status !== 'draft') {
          return NextResponse.json(
            { error: '仅草稿投稿支持驳回清理，已发布内容请前往内容管理操作' },
            { status: 409 },
          )
        }

        const authorId =
          typeof doc.author === 'object' && doc.author ? doc.author.id : doc.author

        if (typeof authorId === 'number' && authorId > 0 && authorId !== user.id) {
          await createNotification({
            recipientId: authorId,
            actorId: user.id,
            type: 'system',
            title: `你的投稿未通过审核：${String(doc.title || '').slice(0, 40)}`,
            message: reason
              ? `驳回原因：${reason}`
              : '内容暂不符合平台发布规范，已被管理员退回清理。',
            link: '/submit',
          })
        }

        // 收集草稿投稿关联的私密媒体 ID（封面图/图集图片/文章插图）以便删除后安全清理
        const draftPrivateMediaIdSet = new Set<number>()
        const coverId = extractMediaId(doc.coverImage)
        if (coverId) draftPrivateMediaIdSet.add(coverId)
        if (type === 'galleries' && Array.isArray(doc.images)) {
          for (const entry of doc.images) {
            const mid = extractMediaId(entry?.image)
            if (mid) draftPrivateMediaIdSet.add(mid)
          }
        }
        if (type === 'articles' && doc.content) {
          for (const mid of extractLexicalMediaIds(doc.content)) {
            draftPrivateMediaIdSet.add(mid)
          }
        }
        const draftPrivateMediaIds = Array.from(draftPrivateMediaIdSet)

        await payload.delete({
          collection: type,
          id,
          context: { skipMediaAccessSync: true },
          overrideAccess: true,
        })

        // 仅清理仍为 private 且不再被其他视频/图集/文章(含正文)/合集/头像/站点设置引用的草稿上传图片
        // 核查过程遵循 fail-closed：任一引用查询失败或文章扫描触及分页上限时跳过自动删图，避免误删仍在使用的媒体
        if (draftPrivateMediaIds.length > 0) {
          try {
            const [refVideos, refGalleries, refSeries, refUsers, siteSettings] = await Promise.all([
              payload.find({
                collection: 'videos',
                where: { coverImage: { in: draftPrivateMediaIds } },
                limit: draftPrivateMediaIds.length,
                pagination: false,
                depth: 0,
                select: { coverImage: true } as never,
                overrideAccess: true,
              }),
              payload.find({
                collection: 'galleries',
                where: {
                  or: [
                    { coverImage: { in: draftPrivateMediaIds } },
                    { 'images.image': { in: draftPrivateMediaIds } },
                  ],
                },
                limit: draftPrivateMediaIds.length,
                pagination: false,
                depth: 0,
                select: { coverImage: true, images: true } as never,
                overrideAccess: true,
              }),
              payload.find({
                collection: 'series',
                where: { coverImage: { in: draftPrivateMediaIds } },
                limit: draftPrivateMediaIds.length,
                pagination: false,
                depth: 0,
                select: { coverImage: true } as never,
                overrideAccess: true,
              }),
              payload.find({
                collection: 'users',
                where: { avatar: { in: draftPrivateMediaIds } },
                limit: draftPrivateMediaIds.length,
                pagination: false,
                depth: 0,
                select: { avatar: true } as never,
                overrideAccess: true,
              }),
              payload.findGlobal({
                slug: 'site-settings',
                depth: 0,
                overrideAccess: true,
              }),
            ])

            const stillReferenced = new Set<number>()
            for (const v of refVideos.docs as Array<{ coverImage?: unknown }>) {
              const mid = extractMediaId(v.coverImage)
              if (mid) stillReferenced.add(mid)
            }
            for (const g of refGalleries.docs as Array<{ coverImage?: unknown; images?: Gallery['images'] }>) {
              const cid = extractMediaId(g.coverImage)
              if (cid) stillReferenced.add(cid)
              if (Array.isArray(g.images)) {
                for (const entry of g.images) {
                  const mid = extractMediaId(entry?.image)
                  if (mid) stillReferenced.add(mid)
                }
              }
            }
            for (const s of refSeries.docs as Array<{ coverImage?: unknown }>) {
              const mid = extractMediaId(s.coverImage)
              if (mid) stillReferenced.add(mid)
            }
            for (const u of refUsers.docs as Array<{ avatar?: unknown }>) {
              const mid = extractMediaId(u.avatar)
              if (mid) stillReferenced.add(mid)
            }
            if (siteSettings && typeof siteSettings === 'object') {
              const settingsObj = siteSettings as {
                seoDefaultImage?: unknown
                heroBanners?: Array<{ image?: unknown }> | null
              }
              const seoImgId = extractMediaId(settingsObj.seoDefaultImage)
              if (seoImgId) stillReferenced.add(seoImgId)
              if (Array.isArray(settingsObj.heroBanners)) {
                for (const b of settingsObj.heroBanners) {
                  const bid = extractMediaId(b?.image)
                  if (bid) stillReferenced.add(bid)
                }
              }
            }

            // 分页扫描全部文章的封面与 Lexical 正文引用（每批 200 篇，上限 25 页 = 5000 篇）
            let articlesTruncated = false
            const MAX_ARTICLE_PAGES = 25
            for (let page = 1; page <= MAX_ARTICLE_PAGES; page += 1) {
              const refArticles = await payload.find({
                collection: 'articles',
                limit: 200,
                page,
                depth: 0,
                select: { coverImage: true, content: true } as never,
                overrideAccess: true,
              })
              for (const a of refArticles.docs as Array<{ coverImage?: unknown; content?: unknown }>) {
                const mid = extractMediaId(a.coverImage)
                if (mid) stillReferenced.add(mid)
                for (const lid of extractLexicalMediaIds(a.content)) {
                  stillReferenced.add(lid)
                }
              }
              if (!refArticles.hasNextPage) break
              if (page === MAX_ARTICLE_PAGES) {
                articlesTruncated = true
              }
            }

            if (articlesTruncated) {
              console.warn('[admin/moderate] 文章数量超过引用核查上限，已跳过自动清理私密媒体，请使用后台孤立媒体巡检清理')
            } else {
              const deletableIds = draftPrivateMediaIds.filter((mid) => !stillReferenced.has(mid))
              if (deletableIds.length > 0) {
                await payload
                  .delete({
                    collection: 'media',
                    where: {
                      and: [
                        { id: { in: deletableIds } },
                        { accessLevel: { equals: 'private' } },
                      ],
                    },
                    overrideAccess: true,
                  })
                  .catch(() => {})
              }
            }
          } catch (cleanupErr) {
            console.error('[admin/moderate] 退稿媒体引用核查失败，已跳过自动清理以防误删:', cleanupErr)
          }
        }

        void recordAdminAudit({
          payload,
          operator: { id: user.id, email: user.email },
          action: 'moderate_reject',
          targetType: type,
          targetCount: 1,
          summary: `驳回并清理草稿：${String(doc.title || `#${id}`).slice(0, 80)}`,
          details: reason ? { reason } : undefined,
        })
        return NextResponse.json({ ok: true, message: '已驳回并清理草稿' })
      }

      return NextResponse.json({ error: '不支持的操作类型' }, { status: 400 })
    }

    if (type === 'comments') {
      const existingComment = await payload
        .findByID({ collection: 'comments', id, depth: 0, overrideAccess: true })
        .catch(() => null)
      if (!existingComment) {
        return NextResponse.json({ error: '评论不存在或已被删除' }, { status: 404 })
      }
      if (action === 'approve') {
        if (existingComment.approved === true) {
          return NextResponse.json({ ok: true, message: '评论已是已审核状态' })
        }
        await payload.update({
          collection: 'comments',
          id,
          data: { approved: true },
          overrideAccess: true,
        })
        void recordAdminAudit({
          payload,
          operator: { id: user.id, email: user.email },
          action: 'moderate_comment_approve',
          targetType: 'comments',
          targetCount: 1,
          summary: `审核通过评论 #${id}`,
        })
        return NextResponse.json({ ok: true, message: '评论已审核通过' })
      }
      if (action === 'delete' || action === 'reject') {
        await payload.delete({
          collection: 'comments',
          id,
          overrideAccess: true,
        })
        void recordAdminAudit({
          payload,
          operator: { id: user.id, email: user.email },
          action: 'moderate_comment_delete',
          targetType: 'comments',
          targetCount: 1,
          summary: `删除评论 #${id}`,
        })
        return NextResponse.json({ ok: true, message: '评论已删除' })
      }
      return NextResponse.json({ error: '不支持的操作类型' }, { status: 400 })
    }

    if (type === 'reports') {
      const existingReport = (await payload
        .findByID({ collection: 'reports', id, depth: 1, overrideAccess: true })
        .catch(() => null)) as {
        id: number
        status?: string | null
        targetType?: string | null
        targetId?: number | null
        reason?: string | null
        details?: string | null
        createdAt?: string | null
        reporter?: number | User | null
      } | null
      if (!existingReport) {
        return NextResponse.json({ error: '举报记录不存在或已被删除' }, { status: 404 })
      }
      if (action === 'resolve' || action === 'dismiss') {
        const targetStatus = action === 'resolve' ? 'resolved' : 'dismissed'
        if (existingReport.status === targetStatus) {
          return NextResponse.json({
            ok: true,
            message: targetStatus === 'resolved' ? '举报已是已处理状态' : '举报已是已忽略状态',
          })
        }
        await payload.update({
          collection: 'reports',
          id,
          data: { status: targetStatus },
          overrideAccess: true,
        })

        const reporterObj =
          existingReport.reporter && typeof existingReport.reporter === 'object'
            ? (existingReport.reporter as User)
            : null
        const reporterId = reporterObj
          ? reporterObj.id
          : typeof existingReport.reporter === 'number'
            ? existingReport.reporter
            : null

        let notified = false
        if (action === 'resolve' && notifyReporter) {
          if (typeof reporterId === 'number' && reporterId > 0) {
            await createNotification({
              recipientId: reporterId,
              actorId: reporterId === user.id ? null : user.id,
              type: 'system',
              title: '您的反馈已处理',
              message: reason
                ? `处理状态：已处理\n管理员回复：${reason}`
                : '处理状态：已处理\n您的反馈已处理，感谢您的反馈与支持。',
              link: '/notifications',
            })
            notified = true
          }
        }

        let emailStatus: 'skipped' | 'queued' | 'unconfigured' | 'no_email' = 'skipped'
        let maskedRecipientEmail: string | null = null
        if (action === 'resolve' && shouldSendEmail) {
          const recipientEmail = extractReportContactEmail(existingReport.details, reporterObj?.email)
          if (!recipientEmail) {
            emailStatus = 'no_email'
          } else {
            maskedRecipientEmail = maskEmailAddress(recipientEmail)
            const emailReady = await isEmailConfigured().catch(() => false)
            if (!emailReady) {
              emailStatus = 'unconfigured'
            } else {
              const siteSettings = (await payload
                .findGlobal({ slug: 'site-settings', depth: 0, overrideAccess: true })
                .catch(() => null)) as { siteName?: string | null } | null
              const siteName = (siteSettings?.siteName || 'DCLILI').trim() || 'DCLILI'
              const siteUrl = (
                process.env.SERVER_URL ||
                process.env.NEXT_PUBLIC_SERVER_URL ||
                'https://gitxx.xyz'
              )
                .trim()
                .replace(/\/+$/, '')

              const isOnlineMessage =
                existingReport.targetType === 'site' || Number(existingReport.targetId) === 0
              const parsedContact = parseContactMessageDetails(existingReport.details)
              const recipientName =
                parsedContact.name || (reporterObj ? getDisplayName(reporterObj) : '')
              const reasonLabel = getReportReasonLabel(
                existingReport.reason,
                existingReport.targetType,
                existingReport.targetId,
              )

              let actionUrl = siteUrl
              let actionLabel = `访问 ${siteName}`
              let targetSummary = ''
              const targetIdNum = Number(existingReport.targetId)
              if (
                !isOnlineMessage &&
                Number.isInteger(targetIdNum) &&
                targetIdNum > 0 &&
                (existingReport.targetType === 'videos' ||
                  existingReport.targetType === 'galleries' ||
                  existingReport.targetType === 'articles')
              ) {
                const targetDoc = (await payload
                  .findByID({
                    collection: existingReport.targetType,
                    id: targetIdNum,
                    depth: 0,
                    select: { title: true, slug: true } as never,
                    overrideAccess: true,
                  })
                  .catch(() => null)) as { title?: string | null; slug?: string | null } | null
                if (targetDoc) {
                  const cleanTitle = typeof targetDoc.title === 'string' ? targetDoc.title.trim() : ''
                  const cleanSlug = typeof targetDoc.slug === 'string' ? targetDoc.slug.trim() : ''
                  if (cleanTitle) {
                    targetSummary = `${getReportTargetTypeLabel(existingReport.targetType)} · ${cleanTitle}`
                  }
                  if (cleanSlug) {
                    const prefix =
                      existingReport.targetType === 'galleries' ? 'photos' : existingReport.targetType
                    actionUrl = `${siteUrl}/${prefix}/${encodeURIComponent(cleanSlug)}`
                    actionLabel = '查看相关内容'
                  }
                }
              }

              const submittedAt = existingReport.createdAt
                ? new Date(existingReport.createdAt).toLocaleString('zh-CN', {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                    timeZone: 'Asia/Shanghai',
                  })
                : ''

              const originalMessage = isOnlineMessage
                ? parsedContact.body
                : (existingReport.details || '').trim()

              after(async () => {
                try {
                  await sendReportReplyEmail({
                    to: recipientEmail,
                    siteName,
                    siteUrl,
                    actionUrl,
                    actionLabel,
                    recipientName,
                    isOnlineMessage,
                    reasonLabel,
                    replyContent: reason,
                    originalMessage,
                    submittedAt,
                    targetSummary,
                  })
                } catch (mailErr) {
                  console.error(
                    `[admin/moderate] async sendReportReplyEmail failed for report #${id}:`,
                    mailErr,
                  )
                }
              })
              emailStatus = 'queued'
            }
          }
        }

        const auditExtras: string[] = []
        if (notified) auditExtras.push('已发站内信')
        if (emailStatus === 'queued') auditExtras.push('已异步发邮件')
        if (emailStatus === 'unconfigured') auditExtras.push('邮件通道未启用')

        void recordAdminAudit({
          payload,
          operator: { id: user.id, email: user.email },
          action: action === 'resolve' ? 'moderate_report_resolve' : 'moderate_report_dismiss',
          targetType: 'reports',
          targetCount: 1,
          summary: `${action === 'resolve' ? `标记举报 #${id} 为已处理` : `忽略举报 #${id}`}${reason ? ` · 备注：${reason}` : ''}${auditExtras.length > 0 ? `（${auditExtras.join('，')}）` : ''}`,
          details: {
            reportId: id,
            status: targetStatus,
            ...(reason ? { note: reason } : {}),
            ...(notified ? { notifiedReporter: true } : {}),
            ...(emailStatus !== 'skipped' ? { emailStatus } : {}),
            ...(maskedRecipientEmail ? { recipientEmail: maskedRecipientEmail } : {}),
          },
        })

        let responseMessage = '举报已忽略'
        if (action === 'resolve') {
          if (emailStatus === 'unconfigured') {
            responseMessage = notified
              ? '已处理并发送站内信（邮件通道未启用，未发邮件）'
              : '已处理（邮件通道未启用，未发邮件）'
          } else if (emailStatus === 'queued') {
            responseMessage = notified
              ? '已处理，已发送站内信并异步发送邮件通知反馈人'
              : '已处理并异步发送邮件通知反馈人'
          } else {
            responseMessage = notified ? '已处理并发送站内信通知反馈人' : '举报已标记为已处理'
          }
        }

        return NextResponse.json({
          ok: true,
          notified,
          emailQueued: emailStatus === 'queued',
          emailStatus,
          message: responseMessage,
        })
      }
      return NextResponse.json({ error: '不支持的操作类型' }, { status: 400 })
    }

    return NextResponse.json({ error: '无效的审核对象' }, { status: 400 })
    })
  } catch (err) {
    console.error('[admin/moderate] error:', err)
    return NextResponse.json({ error: '审核操作失败，请稍后重试' }, { status: 500 })
  }
}
