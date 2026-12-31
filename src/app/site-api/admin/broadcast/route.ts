import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { withLock } from '@/lib/lock'

import { isEmailConfigured, sendEmail } from '@/lib/email'
import { createNotification } from '@/lib/notifications'
import { getCurrentUser, getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import {
  escapeHtml,
  forbiddenOriginResponse,
  isBlockedPrivateHostAsync,
  isSameOriginRequest,
  isValidTelegramBotToken,
  sanitizeHref,
} from '@/lib/security'
import { readRuntimeWebhookSnapshot } from '@/lib/secretVault'
import { getEffectiveWebhookConfig, saveRuntimeWebhookConfig, sendAdminAlert } from '@/lib/webhook'
import type { User } from '@/payload-types'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

function buildWebhookPayload() {
  const cfg = getEffectiveWebhookConfig()
  const snap = readRuntimeWebhookSnapshot()
  return {
    enabled: cfg.enabled,
    hasCredentials: cfg.hasCredentials,
    state: !cfg.hasCredentials ? 'unconfigured' : cfg.enabled ? 'enabled' : 'configured_disabled',
    source: cfg.source,
    telegramChatId: snap ? snap.telegramChatId : cfg.telegramChatId,
    telegramTokenConfigured: Boolean(cfg.telegramBotToken),
    maskedTelegramToken: cfg.maskedTelegramToken,
    webhookUrlConfigured: Boolean(cfg.webhookUrl),
    maskedWebhookUrl: cfg.maskedWebhookUrl,
    envFallback: {
      telegram: Boolean(
        process.env.ADMIN_TELEGRAM_BOT_TOKEN?.trim() && process.env.ADMIN_TELEGRAM_CHAT_ID?.trim(),
      ),
      webhook: Boolean(process.env.ADMIN_WEBHOOK_URL?.trim()),
    },
  }
}

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可查看推送配置' }, { status: 403, headers: PRIVATE_NO_STORE })
  }
  const rate = checkRateLimit(request, 'admin:broadcast:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }
  const { searchParams } = new URL(request.url)
  const userQuery = (searchParams.get('userQuery') || '').trim().slice(0, 60)
  const includeHistory = searchParams.get('include') === 'history'

  if (userQuery) {
    const payload = await getPayloadClient()
    const usersRes = await payload.find({
      collection: 'users',
      where: {
        or: [
          { email: { contains: userQuery } },
          { nickname: { contains: userQuery } },
        ],
      },
      limit: 10,
      sort: '-createdAt',
      depth: 0,
      select: { id: true, email: true, nickname: true, role: true } as never,
      overrideAccess: true,
    })
    return NextResponse.json(
      {
        ok: true,
        users: (usersRes.docs as User[]).map((u) => ({
          id: u.id,
          email: u.email,
          nickname: u.nickname || '',
          role: u.role || 'member',
        })),
      },
      { headers: PRIVATE_NO_STORE },
    )
  }

  let recentBroadcasts: Array<{
    id: number
    createdAt: string
    audienceLabel: string
    title: string
    targetCount: number
  }> = []

  if (includeHistory) {
    try {
      const payload = await getPayloadClient()
      const logsRes = await payload.find({
        collection: 'admin-audit-logs',
        where: { action: { equals: 'broadcast_send' } },
        sort: '-createdAt',
        limit: 10,
        depth: 0,
        overrideAccess: true,
      })
      recentBroadcasts = logsRes.docs.map((doc) => {
        const record = doc as {
          id: number
          createdAt?: string
          summary?: string
          targetCount?: number | null
          details?: string | null
        }
        let audienceLabel = '站内群发'
        let title = record.summary || '站内通知'
        if (record.details) {
          try {
            const parsed = JSON.parse(record.details) as {
              audienceLabel?: string
              title?: string
            }
            if (typeof parsed.audienceLabel === 'string' && parsed.audienceLabel) {
              audienceLabel = parsed.audienceLabel
            }
            if (typeof parsed.title === 'string' && parsed.title) {
              title = parsed.title
            }
          } catch {
            // fallback to summary
          }
        } else if (record.summary) {
          const m = record.summary.match(/「([^」]+)」/)
          if (m?.[1]) title = m[1]
        }
        return {
          id: record.id,
          createdAt: record.createdAt || '',
          audienceLabel,
          title,
          targetCount: Number(record.targetCount || 0),
        }
      })
    } catch {
      recentBroadcasts = []
    }
  }

  return NextResponse.json(
    { ok: true, webhook: buildWebhookPayload(), ...(includeHistory ? { recentBroadcasts } : {}) },
    { headers: PRIVATE_NO_STORE },
  )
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
      action?: 'test_email' | 'test_webhook' | 'save_webhook' | 'notify'
      to?: string
      audience?: 'all' | 'vip' | 'member' | 'single'
      targetUserId?: number
      title?: string
      message?: string
      link?: string
      enabled?: boolean
      telegramBotToken?: string
      telegramChatId?: string
      webhookUrl?: string
      clearTelegramToken?: boolean
      clearWebhookUrl?: boolean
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

    if (body.action === 'save_webhook') {
      const existingSnap = readRuntimeWebhookSnapshot()
      const nextChatId =
        typeof body.telegramChatId === 'string' ? body.telegramChatId.trim().slice(0, 64) : existingSnap?.telegramChatId || ''
      const nextToken = body.clearTelegramToken
        ? ''
        : typeof body.telegramBotToken === 'string' && body.telegramBotToken.trim()
          ? body.telegramBotToken.trim().slice(0, 200)
          : existingSnap?.telegramBotToken || ''
      const rawHook = body.clearWebhookUrl
        ? ''
        : typeof body.webhookUrl === 'string' && body.webhookUrl.trim()
          ? body.webhookUrl.trim().slice(0, 500)
          : existingSnap?.webhookUrl || ''

      if (nextToken && !isValidTelegramBotToken(nextToken)) {
        return NextResponse.json(
          { error: 'Telegram Bot Token 格式无效，应为 数字:密钥 格式' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }

      if (rawHook && !/^https?:\/\/[^\s]+$/i.test(rawHook)) {
        return NextResponse.json(
          { error: 'Webhook 地址格式无效，需以 http:// 或 https:// 开头' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }
      if (rawHook && (await isBlockedPrivateHostAsync(rawHook))) {
        return NextResponse.json(
          { error: 'Webhook 地址不能指向本机、内网或保留地址' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }

      const wantEnabled = body.enabled === true
      const hasEffectiveTg = Boolean(
        (nextToken || (process.env.ADMIN_TELEGRAM_BOT_TOKEN || '').trim()) &&
          (nextChatId || (process.env.ADMIN_TELEGRAM_CHAT_ID || '').trim()),
      )
      const hasEffectiveHook = Boolean(rawHook || (process.env.ADMIN_WEBHOOK_URL || '').trim())
      if (wantEnabled && !hasEffectiveTg && !hasEffectiveHook) {
        return NextResponse.json(
          { error: '启用告警推送前，请至少完整填写 Telegram Bot Token + Chat ID 或 Webhook 地址' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }

      saveRuntimeWebhookConfig({
        enabled: wantEnabled,
        telegramBotToken: nextToken,
        telegramChatId: nextChatId,
        webhookUrl: rawHook,
      })

      const payload = await getPayloadClient()
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'update_webhook_alert',
        targetType: 'system-integrations',
        targetCount: 1,
        summary: `更新 Telegram / Webhook 手机告警配置（${wantEnabled ? '已启用' : '已停用'}）`,
        details: {
          changes: {
            enabled: { before: existingSnap?.enabled ?? false, after: wantEnabled },
            telegramChatId: { before: existingSnap?.telegramChatId || '', after: nextChatId },
            telegramBotToken: {
              before: existingSnap?.telegramBotToken ? '已配置' : '未配置',
              after: nextToken ? '已配置（脱敏）' : '未配置',
            },
            webhookUrl: {
              before: existingSnap?.webhookUrl ? '已配置' : '未配置',
              after: rawHook ? '已配置（脱敏）' : '未配置',
            },
          },
        },
      })

      return NextResponse.json(
        {
          ok: true,
          message: 'Telegram / Webhook 告警配置已加密保存并立即生效',
          webhook: buildWebhookPayload(),
        },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'test_webhook') {
      const cfg = getEffectiveWebhookConfig()
      if (!cfg.hasCredentials) {
        return NextResponse.json(
          { error: '尚未配置推送参数，请在上方表单填写 Telegram Bot 或 Webhook 地址并保存' },
          { status: 400 },
        )
      }
      if (!cfg.enabled) {
        return NextResponse.json(
          { error: '告警推送当前处于关闭状态，请先打开开关并保存后再测试' },
          { status: 400 },
        )
      }
      await sendAdminAlert({
        title: '站长推送通道测试成功',
        message: `来自 ${siteName} 管理后台的测试消息，收到即表示新订单/新投稿/新举报实时提醒已就绪。`,
        link: '/admin',
      })
      return NextResponse.json({ ok: true, message: '已触发推送测试，请检查你的 Telegram / Webhook 接收端' })
    }

    if (body.action === 'notify') {
      const title = (typeof body.title === 'string' ? body.title : '').trim().slice(0, 80)
      const message = (typeof body.message === 'string' ? body.message : '').trim().slice(0, 300)
      const rawLink = typeof body.link === 'string' ? body.link.trim() : ''
      const link = rawLink ? sanitizeHref(rawLink, '') : ''
      const audience =
        body.audience === 'vip' || body.audience === 'member' || body.audience === 'single'
          ? body.audience
          : 'all'

      if (title.length < 2) {
        return NextResponse.json({ error: '通知标题至少需要 2 个字' }, { status: 400 })
      }

      if (audience === 'single') {
        const targetUserId = Number(body.targetUserId)
        if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
          return NextResponse.json({ error: '请选择要发送的目标用户' }, { status: 400 })
        }
        return await withLock('admin:broadcast:notify', async () => {
          const payload = await getPayloadClient()
          const targetUser = (await payload
            .findByID({
              collection: 'users',
              id: targetUserId,
              depth: 0,
              overrideAccess: true,
            })
            .catch(() => null)) as User | null
          if (!targetUser) {
            return NextResponse.json({ error: '目标用户不存在或已注销' }, { status: 404 })
          }
          await createNotification({
            recipientId: targetUser.id,
            type: 'system',
            title,
            message,
            link,
          })
          const targetLabel = targetUser.nickname?.trim()
            ? `${targetUser.nickname.trim()} (${targetUser.email})`
            : targetUser.email
          await recordAdminAudit({
            payload,
            operator: user,
            action: 'broadcast_send',
            targetType: 'notifications',
            targetCount: 1,
            summary: `定向发送通知「${title}」至 ${targetLabel}`,
            details: {
              audience: 'single',
              audienceLabel: `指定用户 · ${targetLabel}`,
              title,
              targetUserId: targetUser.id,
            },
          })
          return NextResponse.json({
            ok: true,
            sentCount: 1,
            message: `已向 ${targetLabel} 发送站内通知`,
          })
        })
      }

      const audienceLabelMap: Record<'all' | 'vip' | 'member', string> = {
        all: '全部注册用户',
        vip: '仅有效 VIP',
        member: '仅普通用户',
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
        details: {
          audience,
          audienceLabel: `${audienceLabelMap[audience]} (${sentCount}人)`,
          title,
        },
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
