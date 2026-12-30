import { NextResponse } from 'next/server'

import { shouldUseSecureCookie } from '@/lib/cookies'
import { isEmailConfigured } from '@/lib/email'
import { issueAndSendVerificationEmail } from '@/lib/emailVerification'
import { withLock } from '@/lib/lock'
import { getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { findMatchedBlockedEmailDomain, forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'
import type { User } from '@/payload-types'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const ipRate = checkRateLimit(request, 'auth:register', {
    limit: 5,
    directLimit: 50,
    windowMs: 15 * 60 * 1000,
  })
  if (!ipRate.allowed) {
    return rateLimitExceededResponse(ipRate.retryAfterSeconds)
  }

  try {
    const settings = await getSiteSettings()
    if (settings.allowRegistration === false) {
      return NextResponse.json(
        { error: '站点当前已暂停新用户注册，请联系管理员' },
        { status: 403, headers: NO_STORE_HEADERS },
      )
    }

    const requireEmailVerification = settings.requireEmailVerification === true
    if (requireEmailVerification && !(await isEmailConfigured())) {
      return NextResponse.json(
        { error: '站点已开启注册邮箱验证，但尚未配置发信服务（SMTP / Resend），请联系管理员' },
        { status: 503, headers: NO_STORE_HEADERS },
      )
    }

    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const body = rawBody as {
      email?: string
      password?: string
      nickname?: string
      turnstileToken?: string
    }

    const email = (typeof body.email === 'string' ? body.email : '').trim().toLowerCase()
    const password = typeof body.password === 'string' ? body.password : ''
    const nickname = (typeof body.nickname === 'string' ? body.nickname : '').trim()

    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: '请输入有效的邮箱地址' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    if (findMatchedBlockedEmailDomain(email, settings.blockedEmailDomains)) {
      return NextResponse.json(
        { error: '暂不支持使用该邮箱域名注册，请更换常用邮箱后重试' },
        { status: 403, headers: NO_STORE_HEADERS },
      )
    }

    const emailRate = checkRateLimit(request, 'auth:register:email', {
      limit: 5,
      windowMs: 15 * 60 * 1000,
      keySuffix: `email:${email}`,
    })
    if (!emailRate.allowed) {
      return rateLimitExceededResponse(emailRate.retryAfterSeconds)
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    if (password.length < 8 || password.length > 128) {
      return NextResponse.json({ error: '密码长度需在 8 到 128 位之间' }, { status: 400, headers: NO_STORE_HEADERS })
    }
    if (nickname.length > 32) {
      return NextResponse.json({ error: '昵称长度不能超过 32 个字符' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const payload = await getPayloadClient()

    // 防止在站长尚未通过 /admin 完成首个管理员初始化前，前台注册抢先写入普通账号导致后台初始化向导被锁死
    const adminCount = await payload.count({
      collection: 'users',
      where: { role: { equals: 'admin' } },
      overrideAccess: true,
    })
    if (adminCount.totalDocs === 0) {
      return NextResponse.json(
        { error: '站点尚未完成初始化，请管理员先访问 /admin 创建首个管理员账号' },
        { status: 503, headers: NO_STORE_HEADERS },
      )
    }

    const created = await withLock(`auth:register:${email}`, async () => {
      const existing = await payload.find({
        collection: 'users',
        where: { email: { equals: email } },
        limit: 1,
        pagination: false,
        depth: 0,
        select: { id: true } as never,
        overrideAccess: true,
      })

      if (existing.docs.length > 0) {
        return { duplicate: true as const, userId: null }
      }

      const newUser = await payload.create({
        collection: 'users',
        data: {
          email,
          password,
          nickname: (nickname || email.split('@')[0]).slice(0, 32),
          role: 'member',
          emailVerified: !requireEmailVerification,
          ...(requireEmailVerification ? {} : { emailVerifiedAt: new Date().toISOString() }),
        } as unknown as Omit<User, 'id' | 'createdAt' | 'updatedAt'>,
        context: { fromPublicRegister: true },
        overrideAccess: true,
      })
      return { duplicate: false as const, userId: newUser.id }
    })

    if (created.duplicate || created.userId === null) {
      return NextResponse.json({ error: '该邮箱已被注册，请直接登录' }, { status: 409, headers: NO_STORE_HEADERS })
    }

    if (requireEmailVerification) {
      try {
        await issueAndSendVerificationEmail({
          payload,
          userId: created.userId,
          email,
          siteName: settings.siteName || 'DCLILI',
        })
      } catch (mailErr) {
        console.error('[register] send verification email failed:', mailErr)
        // 验证邮件发送失败时回滚刚创建的未激活账号，避免邮箱被占坑
        await payload
          .delete({
            collection: 'users',
            id: created.userId,
            overrideAccess: true,
          })
          .catch(() => null)
        return NextResponse.json(
          { error: '验证邮件发送失败，请检查邮箱地址或稍后重试' },
          { status: 502, headers: NO_STORE_HEADERS },
        )
      }

      return NextResponse.json(
        {
          ok: true,
          requiresEmailVerification: true,
          email,
          message: '注册成功！验证邮件已发送至你的邮箱，请在 24 小时内点击链接完成验证后再登录。',
        },
        { headers: NO_STORE_HEADERS },
      )
    }

    const loginResult = await payload.login({
      collection: 'users',
      data: { email, password },
    })

    const loggedInUser = loginResult.user as User | undefined
    const response = NextResponse.json(
      {
        ok: true,
        requiresEmailVerification: false,
        user: {
          id: loggedInUser?.id,
          email: loggedInUser?.email,
          nickname: loggedInUser?.nickname ?? null,
          role: loggedInUser?.role ?? 'member',
        },
      },
      { headers: NO_STORE_HEADERS },
    )

    if (loginResult.token) {
      response.cookies.set('payload-token', loginResult.token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: shouldUseSecureCookie(request),
        maxAge: 60 * 60 * 24 * 7,
      })
    }

    return response
  } catch (err) {
    console.error('[register] error:', err)
    return NextResponse.json({ error: '注册失败，请稍后重试' }, { status: 500, headers: NO_STORE_HEADERS })
  }
}
