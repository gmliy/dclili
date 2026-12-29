import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { withLock } from '@/lib/lock'

import { isEmailConfigured, sendEmail } from '@/lib/email'
import { createNotification } from '@/lib/notifications'
import { getCurrentUser, getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { escapeHtml, forbiddenOriginResponse, isSameOriginRequest, sanitizeHref } from '@/lib/security'
import { sendAdminAlert } from '@/lib/webhook'
import type { User } from '@/payload-types'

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

  const rate = checkRateLimit(request, 'admin:broadcast', {
    limit: 15,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as {
      action?: 'test_email' | 'test_webhook' | 'notify'
      to?: string
      audience?: 'all' | 'vip' | 'member'
      title?: string
      message?: string
      link?: string
    }

    const settings = await getSiteSettings()
    const siteName = settings.siteName || 'DCLILI'

    if (body.action === 'test_email') {
      if (!(await isEmailConfigured())) {
        return NextResponse.json(
          { error: '尚未配置发信服务，请先在后台「服务集成」或 .env 中填写 SMTP / Resend 参数' },
          { status: 400 },
        )
      }
      const rawTo = typeof body.to === 'string' && body.to.trim() ? body.to : user.email || ''
      const to = rawTo.trim()
      if (!to || to.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        return NextResponse.json({ error: '请输入有效的收件邮箱' }, { status: 400 })
      }
      await sendEmail({
        to,
        subject: `[${siteName}] 邮件服务连通性测试`,
        text: `这是一封来自 ${siteName} 运营工具箱的测试邮件，收到即表示你的 SMTP / Resend 配置已正常工作。`,
        html: `<p>这是一封来自 <strong>${escapeHtml(siteName)}</strong> 运营工具箱的测试邮件，收到即表示你的 SMTP / Resend 配置已正常工作。</p>`,
      })
      return NextResponse.json({ ok: true, message: `测试邮件已发送至 ${to}` })
    }

    if (body.action === 'test_webhook') {
      const hasTg = Boolean(
        process.env.ADMIN_TELEGRAM_BOT_TOKEN?.trim() && process.env.ADMIN_TELEGRAM_CHAT_ID?.trim(),
      )
      const hasHook = Boolean(process.env.ADMIN_WEBHOOK_URL?.trim())
      if (!hasTg && !hasHook) {
        return NextResponse.json(
          { error: '尚未配置推送参数，请在 .env 中填写 ADMIN_TELEGRAM_BOT_TOKEN + ADMIN_TELEGRAM_CHAT_ID 或 ADMIN_WEBHOOK_URL' },
          { status: 400 },
        )
      }
      await sendAdminAlert({
        title: '站长推送通道测试成功',
        message: `来自 ${siteName} 运营工具箱的测试消息，收到即表示新订单/新投稿/新举报实时提醒已就绪。`,
        link: '/admin-tools',
      })
      return NextResponse.json({ ok: true, message: '已触发推送测试，请检查你的 Telegram / Webhook 接收端' })
    }

    if (body.action === 'notify') {
      const title = (typeof body.title === 'string' ? body.title : '').trim().slice(0, 80)
      const message = (typeof body.message === 'string' ? body.message : '').trim().slice(0, 300)
      const rawLink = typeof body.link === 'string' ? body.link.trim() : ''
      const link = rawLink ? sanitizeHref(rawLink, '') : ''
      const audience = body.audience === 'vip' || body.audience === 'member' ? body.audience : 'all'

      if (title.length < 2) {
        return NextResponse.json({ error: '通知标题至少需要 2 个字' }, { status: 400 })
      }

      return await withLock('admin:broadcast:notify', async () => {
      const payload = await getPayloadClient()
      const nowIso = new Date().toISOString()
      const where =
        audience === 'vip'
          ? {
              and: [
                { role: { equals: 'vip' } },
                {
                  or: [
                    { vipExpiresAt: { exists: false } },
                    { vipExpiresAt: { greater_than: nowIso } },
                  ],
                },
              ],
            }
          : audience === 'member'
            ? {
                or: [
                  { role: { equals: 'member' } },
                  {
                    and: [
                      { role: { equals: 'vip' } },
                      { vipExpiresAt: { less_than_equal: nowIso } },
                    ],
                  },
                ],
              }
            : undefined

      let sentCount = 0
      let page = 1
      const pageSize = 500
      const chunkSize = 20

      while (page <= 50) {
        const usersRes = await payload.find({
          collection: 'users',
          ...(where ? { where: where as never } : {}),
          limit: pageSize,
          page,
          depth: 0,
          select: { id: true } as never,
          overrideAccess: true,
        })

        const recipients = usersRes.docs as User[]
        for (let i = 0; i < recipients.length; i += chunkSize) {
          const chunk = recipients.slice(i, i + chunkSize)
          await Promise.all(
            chunk.map((u) =>
              createNotification({
                recipientId: u.id,
                type: 'system',
                title,
                message,
                link,
              }),
            ),
          )
        }
        sentCount += recipients.length
        if (!usersRes.hasNextPage) break
        page += 1
      }

      await recordAdminAudit({
        payload,
        operator: user,
        action: 'broadcast_send',
        targetType: 'notifications',
        targetCount: sentCount,
        summary: `全站群发通知「${title}」至 ${sentCount} 位用户`,
      })

      return NextResponse.json({
        ok: true,
        sentCount,
        message: `已向 ${sentCount} 位用户发送站内通知`,
      })
      })
    }

    return NextResponse.json({ error: '不支持的操作类型' }, { status: 400 })
  } catch (err) {
    console.error('[admin/broadcast] error:', err)
    return NextResponse.json({ error: '操作失败，请稍后重试' }, { status: 500 })
  }
}
