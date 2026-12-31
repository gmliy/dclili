import { NextResponse } from 'next/server'

import { notifyAdmins } from '@/lib/notifications'
import { getCurrentUser, getDisplayName, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'

const VALID_CATEGORIES = ['cooperation', 'suggestion', 'copyright', 'other'] as const
type ContactCategory = (typeof VALID_CATEGORIES)[number]

const CATEGORY_LABEL: Record<ContactCategory, string> = {
  cooperation: '合作咨询',
  suggestion: '内容建议',
  copyright: '版权反馈',
  other: '其他留言',
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  const rate = checkRateLimit(request, 'site:contact', {
    limit: 5,
    directLimit: 30,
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
      category?: string
      name?: string
      email?: string
      message?: string
      turnstileToken?: string
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400 })
    }

    const category: ContactCategory = VALID_CATEGORIES.includes(body.category as ContactCategory)
      ? (body.category as ContactCategory)
      : 'suggestion'
    const rawName = (typeof body.name === 'string' ? body.name : '').trim().slice(0, 40)
    const rawEmail = (typeof body.email === 'string' ? body.email : '').trim().slice(0, 120)
    const message = (typeof body.message === 'string' ? body.message : '').trim()

    if (message.length < 5) {
      return NextResponse.json({ error: '留言内容至少需要 5 个字' }, { status: 400 })
    }
    if (message.length > 400) {
      return NextResponse.json({ error: '留言内容请控制在 400 字以内' }, { status: 400 })
    }
    if (rawEmail && !EMAIL_RE.test(rawEmail)) {
      return NextResponse.json({ error: '联系邮箱格式无效' }, { status: 400 })
    }

    const resolvedName = rawName || (user ? getDisplayName(user) : '')
    const resolvedEmail = rawEmail || user?.email || ''

    const metaParts: string[] = []
    if (resolvedName) metaParts.push(`称呼：${resolvedName}`)
    if (resolvedEmail) metaParts.push(`邮箱：${resolvedEmail}`)
    const headerLine = `【在线留言·${CATEGORY_LABEL[category]}】${metaParts.length > 0 ? ` ${metaParts.join('｜')}` : ''}`
    const details = `${headerLine}\n${message}`.slice(0, 500)

    const payload = await getPayloadClient()
    // 复用现有 reports 集合（targetId = 0 标识全站在线留言，零表结构变更）
    await payload.create({
      collection: 'reports',
      data: {
        ...(user ? { reporter: user.id } : {}),
        targetType: 'articles',
        targetId: 0,
        reason: category === 'copyright' ? 'copyright' : 'other',
        details,
        status: 'pending',
      },
      overrideAccess: true,
    })

    await notifyAdmins({
      actorId: user?.id ?? null,
      type: 'system',
      title: `收到新在线留言：${CATEGORY_LABEL[category]}`,
      message: `${resolvedName || '访客'}${resolvedEmail ? ` (${resolvedEmail})` : ''}：${message.slice(0, 80)}`,
      link: '/admin-tools?tab=moderation',
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[site-api/contact] error:', err)
    return NextResponse.json({ error: '提交留言失败，请稍后重试' }, { status: 500 })
  }
}
