import crypto from 'node:crypto'
import { after, NextResponse } from 'next/server'

import { signPayloadJwtToken } from '@/access/roles'
import { shouldUseSecureCookie } from '@/lib/cookies'
import { isEmailConfigured, sendEmailVerificationMail } from '@/lib/email'
import {
  buildEmailVerificationUrl,
  createEmailVerificationToken,
  EMAIL_VERIFY_TTL_HOURS,
} from '@/lib/emailVerification'
import { withLock } from '@/lib/lock'
import { getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { findMatchedBlockedEmailDomain, forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'
import type { User } from '@/payload-types'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }
let cachedHasAdminUser = false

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
    if (!cachedHasAdminUser) {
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
      cachedHasAdminUser = true
    }

    const verifyTokenBundle = requireEmailVerification ? createEmailVerificationToken() : null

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
        return { duplicate: true as const, user: null }
      }

      const newUser = (await payload.create({
        collection: 'users',
        data: {
          email,
          password,
          nickname: (nickname || email.split('@')[0]).slice(0, 32),
          role: 'member',
          emailVerified: !requireEmailVerification,
          ...(requireEmailVerification && verifyTokenBundle
            ? {
                emailVerifyTokenHash: verifyTokenBundle.tokenHash,
                emailVerifyExpiresAt: verifyTokenBundle.expiresAt,
              }
            : { emailVerifiedAt: new Date().toISOString() }),
        } as unknown as Omit<User, 'id' | 'createdAt' | 'updatedAt'>,
        context: { fromPublicRegister: true },
        overrideAccess: true,
      })) as User
      return { duplicate: false as const, user: newUser }
    })

    if (created.duplicate || !created.user) {
      return NextResponse.json({ error: '该邮箱已被注册，请直接登录' }, { status: 409, headers: NO_STORE_HEADERS })
    }

    if (requireEmailVerification && verifyTokenBundle) {
      const verifyUrl = buildEmailVerificationUrl(verifyTokenBundle.rawToken)
      const siteName = settings.siteName || 'DCLILI'
      after(async () => {
        try {
          await sendEmailVerificationMail({
            to: email,
            siteName,
            verifyUrl,
            ttlHours: EMAIL_VERIFY_TTL_HOURS,
          })
        } catch (mailErr) {
          console.error('[register] async verification email failed:', mailErr)
        }
      })

      return NextResponse.json(
        {
          ok: true,
          requiresEmailVerification: true,
          email,
          message: '注册成功！验证邮件正在发送至你的邮箱，请在 24 小时内点击链接完成验证后再登录。',
        },
        { headers: NO_STORE_HEADERS },
      )
    }

    // 免邮箱验证分支直接写入会话并签发 JWT，避免再次触发 payload.login() 重复执行 60 万次 PBKDF2 哈希
    const newUser = created.user
    let sessionToken: string | null = null
    const pool = (
      payload.db as unknown as {
        pool?: { query: (sql: string, params: unknown[]) => Promise<unknown> }
      }
    ).pool
    if (pool?.query) {
      const sid = crypto.randomUUID()
      const expiresAt = new Date(Date.now() + 60 * 60 * 24 * 7 * 1000).toISOString()
      await pool.query(
        `INSERT INTO "users_sessions" ("_order", "_parent_id", "id", "created_at", "expires_at")
         VALUES (1, $1, $2, NOW(), $3)`,
        [newUser.id, sid, expiresAt],
      )
      sessionToken = signPayloadJwtToken({
        id: newUser.id,
        collection: 'users',
        email: newUser.email,
        sid,
        sessionVersion: Number(newUser.sessionVersion ?? 0),
      })
    } else {
      const loginResult = await payload.login({
        collection: 'users',
        data: { email, password },
      })
      sessionToken = loginResult.token || null
    }

    const response = NextResponse.json(
      {
        ok: true,
        requiresEmailVerification: false,
        user: {
          id: newUser.id,
          email: newUser.email,
          nickname: newUser.nickname ?? null,
          role: newUser.role ?? 'member',
        },
      },
      { headers: NO_STORE_HEADERS },
    )

    if (sessionToken) {
      response.cookies.set('payload-token', sessionToken, {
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
