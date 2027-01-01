import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { resetEmailTransporter, sendEmail, verifyEmailConnection } from '@/lib/email'
import {
  getEffectiveEmailConfig,
  getEffectivePaymentConfig,
  getEffectiveTurnstileConfig,
  getSystemIntegrationsDoc,
  invalidateIntegrationsCache,
  type SystemIntegrationsDoc,
} from '@/lib/integrations'
import { getCurrentUser, getPayloadClient, getServerUrl, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import {
  getRuntimeS3Config,
  isS3RestartRequired,
  syncRuntimeS3FromDoc,
  testS3Connectivity,
} from '@/lib/s3Presign'
import { decryptSecret, encryptSecret, maskSecret } from '@/lib/secretVault'
import {
  escapeHtml,
  forbiddenOriginResponse,
  isBlockedPrivateHostAsync,
  isSameOriginRequest,
} from '@/lib/security'

export const dynamic = 'force-dynamic'

const SECRET_KEYS = [
  'resendApiKey',
  'smtpPass',
  'stripeSecretKey',
  'stripeWebhookSecret',
  'epayKey',
  'turnstileSecretKey',
  's3SecretAccessKey',
] as const

type SecretKey = (typeof SECRET_KEYS)[number]

function isValidHttpUrl(val: string): boolean {
  if (!val) return true
  try {
    const parsed = new URL(val)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

async function buildAdminIntegrationsPayload() {
  const [doc, emailCfg, payCfg, turnstileCfg] = await Promise.all([
    getSystemIntegrationsDoc(true),
    getEffectiveEmailConfig(),
    getEffectivePaymentConfig(),
    getEffectiveTurnstileConfig(),
  ])
  const s3Cfg = getRuntimeS3Config()
  const serverUrl = getServerUrl()

  const secrets: Record<SecretKey, { configured: boolean; masked: string }> = {
    resendApiKey: {
      configured: Boolean(decryptSecret(doc?.resendApiKey)),
      masked: maskSecret(decryptSecret(doc?.resendApiKey)),
    },
    smtpPass: {
      configured: Boolean(decryptSecret(doc?.smtpPass)),
      masked: maskSecret(decryptSecret(doc?.smtpPass)),
    },
    stripeSecretKey: {
      configured: Boolean(decryptSecret(doc?.stripeSecretKey)),
      masked: maskSecret(decryptSecret(doc?.stripeSecretKey)),
    },
    stripeWebhookSecret: {
      configured: Boolean(decryptSecret(doc?.stripeWebhookSecret)),
      masked: maskSecret(decryptSecret(doc?.stripeWebhookSecret)),
    },
    epayKey: {
      configured: Boolean(decryptSecret(doc?.epayKey)),
      masked: maskSecret(decryptSecret(doc?.epayKey)),
    },
    turnstileSecretKey: {
      configured: Boolean(decryptSecret(doc?.turnstileSecretKey)),
      masked: maskSecret(decryptSecret(doc?.turnstileSecretKey)),
    },
    s3SecretAccessKey: {
      configured: Boolean(decryptSecret(doc?.s3SecretAccessKey)),
      masked: maskSecret(decryptSecret(doc?.s3SecretAccessKey)),
    },
  }

  const envHasResend = Boolean((process.env.RESEND_API_KEY || '').trim() && (process.env.SMTP_FROM || '').trim())
  const envHasSmtp = Boolean(
    (process.env.SMTP_HOST || '').trim() &&
      (process.env.SMTP_USER || '').trim() &&
      (process.env.SMTP_PASS || '').trim(),
  )
  const adminHasResend = Boolean(secrets.resendApiKey.configured && (doc?.smtpFrom || process.env.SMTP_FROM || '').trim())
  const adminHasSmtp = Boolean((doc?.smtpHost || '').trim() && (doc?.smtpUser || '').trim() && secrets.smtpPass.configured)
  const emailHasCredentials = adminHasResend || adminHasSmtp || envHasResend || envHasSmtp

  const envHasStripe = Boolean(
    (process.env.STRIPE_SECRET_KEY || '').trim() && (process.env.STRIPE_WEBHOOK_SECRET || '').trim(),
  )
  const adminHasStripe = Boolean(secrets.stripeSecretKey.configured && secrets.stripeWebhookSecret.configured)
  const stripeHasCredentials = adminHasStripe || envHasStripe

  const envHasEpay = Boolean(
    (process.env.EPAY_API_URL || '').trim() &&
      (process.env.EPAY_PID || '').trim() &&
      (process.env.EPAY_KEY || '').trim(),
  )
  const adminHasEpay = Boolean(
    (doc?.epayApiUrl || '').trim() && (doc?.epayPid || '').trim() && secrets.epayKey.configured,
  )
  const epayHasCredentials = adminHasEpay || envHasEpay

  const envHasTurnstile = Boolean(
    (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim() &&
      (process.env.TURNSTILE_SECRET_KEY || '').trim(),
  )
  const adminHasTurnstile = Boolean((doc?.turnstileSiteKey || '').trim() && secrets.turnstileSecretKey.configured)
  const turnstileHasCredentials = adminHasTurnstile || envHasTurnstile

  const envHasS3 = Boolean(
    (process.env.S3_BUCKET || '').trim() &&
      (process.env.S3_ACCESS_KEY_ID || '').trim() &&
      (process.env.S3_SECRET_ACCESS_KEY || '').trim(),
  )
  const adminHasS3 = Boolean(
    (doc?.s3Bucket || '').trim() && (doc?.s3AccessKeyId || '').trim() && secrets.s3SecretAccessKey.configured,
  )
  const s3HasCredentials = adminHasS3 || envHasS3

  const resolveState = (hasCreds: boolean, isEnabled: boolean): 'enabled' | 'configured_disabled' | 'unconfigured' => {
    if (!hasCreds) return 'unconfigured'
    return isEnabled ? 'enabled' : 'configured_disabled'
  }

  return {
    ok: true,
    serverUrl,
    callbacks: {
      stripeWebhookUrl: `${serverUrl}/site-api/payment/stripe/webhook`,
      epayNotifyUrl: `${serverUrl}/site-api/payment/epay/notify`,
    },
    status: {
      email: {
        configured: emailCfg.configured,
        hasCredentials: emailHasCredentials,
        state: resolveState(emailHasCredentials, emailCfg.configured),
        provider: emailCfg.provider,
        source: emailCfg.source,
      },
      stripe: {
        configured: payCfg.stripeEnabled,
        hasCredentials: stripeHasCredentials,
        state: resolveState(stripeHasCredentials, payCfg.stripeEnabled),
        source: payCfg.stripeSource,
      },
      epay: {
        configured: payCfg.epayEnabled,
        hasCredentials: epayHasCredentials,
        state: resolveState(epayHasCredentials, payCfg.epayEnabled),
        source: payCfg.epaySource,
      },
      turnstile: {
        configured: turnstileCfg.enabled,
        hasCredentials: turnstileHasCredentials,
        state: resolveState(turnstileHasCredentials, turnstileCfg.enabled),
        source: turnstileCfg.source,
      },
      s3: {
        configured: s3Cfg.enabled,
        hasCredentials: s3HasCredentials,
        state: resolveState(s3HasCredentials, s3Cfg.enabled),
        source: s3Cfg.source,
        restartRequired: isS3RestartRequired(),
      },
    },
    envFallback: {
      email: envHasResend || envHasSmtp,
      stripe: envHasStripe,
      epay: envHasEpay,
      turnstile: envHasTurnstile,
      s3: envHasS3,
    },
    values: {
      // 启用开关一律回传数据库中的真实保存值：旧实现按「凭据是否齐全」折算 false，
      // 一旦凭据短暂不可读（缓存/解密失败），前端拿到的 false 会在下次保存时把已启用的开关写回关闭
      emailEnabled: doc?.emailEnabled !== false,
      smtpFrom: doc?.smtpFrom || '',
      smtpHost: doc?.smtpHost || '',
      smtpPort: typeof doc?.smtpPort === 'number' && Number.isFinite(doc.smtpPort) ? doc.smtpPort : 465,
      smtpSecure: doc?.smtpSecure || 'auto',
      smtpUser: doc?.smtpUser || '',
      stripeEnabled: doc?.stripeEnabled !== false,
      epayEnabled: doc?.epayEnabled !== false,
      epayApiUrl: doc?.epayApiUrl || '',
      epayPid: doc?.epayPid || '',
      turnstileEnabled: doc?.turnstileEnabled !== false,
      turnstileSiteKey: doc?.turnstileSiteKey || '',
      s3Enabled: Boolean(doc?.s3Enabled),
      s3Bucket: doc?.s3Bucket || '',
      s3Region: doc?.s3Region || 'auto',
      s3Endpoint: doc?.s3Endpoint || '',
      s3AccessKeyId: doc?.s3AccessKeyId || '',
      s3PublicUrl: doc?.s3PublicUrl || '',
      s3SignedUrls: Boolean(doc?.s3SignedUrls),
      s3SignedUrlTtl:
        typeof doc?.s3SignedUrlTtl === 'number' && Number.isFinite(doc.s3SignedUrlTtl)
          ? doc.s3SignedUrlTtl
          : 900,
    },
    secrets,
  }
}

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json(
      { error: '仅管理员可查看服务集成配置' },
      { status: 403, headers: PRIVATE_NO_STORE },
    )
  }

  const rate = checkRateLimit(request, 'admin:integrations:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const data = await buildAdminIntegrationsPayload()
    return NextResponse.json(data, { headers: PRIVATE_NO_STORE })
  } catch (err) {
    console.error('[admin/integrations GET] error:', err)
    return NextResponse.json(
      { error: '读取服务集成配置失败' },
      { status: 500, headers: PRIVATE_NO_STORE },
    )
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可修改服务集成配置' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:integrations', {
    limit: 30,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    const body = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {}) as {
      action?: 'save' | 'test_email' | 'verify_email' | 'test_s3'
      testTo?: string
      values?: Record<string, unknown>
      secrets?: Partial<Record<SecretKey, string>>
      clearSecrets?: SecretKey[]
    }

    if (body.action === 'verify_email') {
      const result = await verifyEmailConnection()
      return NextResponse.json(
        {
          ok: result.ok,
          provider: result.provider,
          latencyMs: result.latencyMs,
          message: result.message,
          ...(result.ok ? {} : { error: result.message }),
        },
        { status: result.ok ? 200 : 400, headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'test_email') {
      const to = (body.testTo || user.email || '').trim()
      if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        return NextResponse.json({ error: '请输入有效的测试收件邮箱' }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      const settings = await getSiteSettings()
      const siteName = settings.siteName || 'DCLILI'
      try {
        await sendEmail({
          to,
          subject: `[${siteName}] 后台邮件发信连通性测试`,
          text: `这是一封来自 ${siteName} 后台「服务集成」的测试邮件，收到即说明当前 SMTP / Resend 配置已生效。`,
          html: `<p>这是一封来自 <strong>${escapeHtml(siteName)}</strong> 后台「服务集成」的测试邮件，收到即说明当前 SMTP / Resend 配置已生效。</p>`,
        })
      } catch (mailErr) {
        console.error('[admin/integrations test_email] error:', mailErr)
        const mailMsg =
          mailErr instanceof Error ? mailErr.message.slice(0, 240) : '测试邮件发送失败，请检查发信配置'
        return NextResponse.json({ error: mailMsg }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      return NextResponse.json({ ok: true, message: `测试邮件已发送至 ${to}` }, { headers: PRIVATE_NO_STORE })
    }

    if (body.action === 'test_s3') {
      const result = await testS3Connectivity()
      return NextResponse.json(
        { ok: result.ok, message: result.message, status: result.status },
        { status: result.ok ? 200 : 400, headers: PRIVATE_NO_STORE },
      )
    }

    const v = (
      body.values && typeof body.values === 'object' && !Array.isArray(body.values) ? body.values : {}
    ) as Record<string, unknown>
    const s = body.secrets || {}
    const clearSet = new Set<string>(Array.isArray(body.clearSecrets) ? body.clearSecrets : [])

    // 先读取现有文档：客户端未携带（或携带了非法类型）的字段一律沿用数据库原值。
    // 旧实现对缺失键默认写 ''/false，部分或陈旧的 values 对象会整文档覆盖，
    // 导致其他 Tab 的明文字段被清空、启用开关被重置（审计日志可见 smtpHost/smtpUser/turnstileSiteKey 被写空）。
    const existing = await getSystemIntegrationsDoc(true)
    const prev = (existing || {}) as Record<string, unknown>

    const prevText = (key: string): string => (typeof prev[key] === 'string' ? (prev[key] as string) : '')
    const pickText = (key: string, transform?: (raw: string) => string): string => {
      const raw = v[key]
      if (typeof raw === 'string') {
        const trimmed = raw.trim()
        return transform ? transform(trimmed) : trimmed
      }
      return prevText(key)
    }
    const pickBool = (key: string): boolean | undefined => {
      const raw = v[key]
      if (typeof raw === 'boolean') return raw
      if (typeof prev[key] === 'boolean') return prev[key] as boolean
      return undefined
    }
    const pickNumber = (key: string, min: number, max: number, defaultValue: number): number => {
      const clamp = (n: number) => Math.min(Math.max(Math.floor(n), min), max)
      const raw = v[key]
      if (typeof raw === 'number' && Number.isFinite(raw)) return clamp(raw)
      const prevVal = prev[key]
      if (typeof prevVal === 'number' && Number.isFinite(prevVal)) return clamp(prevVal)
      return defaultValue
    }
    const trimTrailingSlash = (raw: string) => raw.replace(/\/+$/, '')

    const epayApiUrl = pickText('epayApiUrl', trimTrailingSlash)
    const s3Endpoint = pickText('s3Endpoint', trimTrailingSlash)
    const s3PublicUrl = pickText('s3PublicUrl', trimTrailingSlash)

    if (!isValidHttpUrl(epayApiUrl)) {
      return NextResponse.json({ error: '易支付网关地址格式无效，需以 http:// 或 https:// 开头' }, { status: 400 })
    }
    if (!isValidHttpUrl(s3Endpoint)) {
      return NextResponse.json({ error: 'S3 Endpoint 格式无效，需以 http:// 或 https:// 开头' }, { status: 400 })
    }
    if (
      s3Endpoint &&
      process.env.ALLOW_PRIVATE_S3_ENDPOINT !== 'true' &&
      (await isBlockedPrivateHostAsync(s3Endpoint))
    ) {
      return NextResponse.json(
        {
          error:
            'S3 Endpoint 不能指向本机、内网或保留地址（如使用自建内网 MinIO，请在 .env 设置 ALLOW_PRIVATE_S3_ENDPOINT=true）',
        },
        { status: 400 },
      )
    }
    if (!isValidHttpUrl(s3PublicUrl)) {
      return NextResponse.json({ error: '公开 CDN 域名格式无效，需以 http:// 或 https:// 开头' }, { status: 400 })
    }

    const smtpSecureRaw = v.smtpSecure
    const smtpSecure =
      smtpSecureRaw === 'true' || smtpSecureRaw === 'false' || smtpSecureRaw === 'auto'
        ? smtpSecureRaw
        : prev.smtpSecure === 'true' || prev.smtpSecure === 'false' || prev.smtpSecure === 'auto'
          ? prev.smtpSecure
          : 'auto'

    // 合并语义：显式提供的值优先，其次沿用数据库原值；开关类字段双方都缺失时不写入（保持列默认值）
    const nextData: Record<string, unknown> = {
      smtpFrom: pickText('smtpFrom'),
      smtpHost: pickText('smtpHost'),
      smtpPort: pickNumber('smtpPort', 1, 65535, 465),
      smtpSecure,
      smtpUser: pickText('smtpUser'),
      epayApiUrl,
      epayPid: pickText('epayPid'),
      turnstileSiteKey: pickText('turnstileSiteKey'),
      s3Bucket: pickText('s3Bucket'),
      s3Region: pickText('s3Region') || 'auto',
      s3Endpoint,
      s3AccessKeyId: pickText('s3AccessKeyId'),
      s3PublicUrl,
      s3SignedUrlTtl: pickNumber('s3SignedUrlTtl', 60, 86400, 900),
    }
    for (const [key, value] of [
      ['emailEnabled', pickBool('emailEnabled')],
      ['stripeEnabled', pickBool('stripeEnabled')],
      ['epayEnabled', pickBool('epayEnabled')],
      ['turnstileEnabled', pickBool('turnstileEnabled')],
      ['s3Enabled', pickBool('s3Enabled')],
      ['s3SignedUrls', pickBool('s3SignedUrls')],
    ] as Array<[string, boolean | undefined]>) {
      if (value !== undefined) {
        nextData[key] = value
      }
    }

    for (const key of SECRET_KEYS) {
      if (clearSet.has(key)) {
        nextData[key] = ''
      } else if (typeof s[key] === 'string' && s[key]!.trim().length > 0) {
        nextData[key] = encryptSecret(s[key]!.trim())
      } else {
        const prevSecretValue = prev[key]
        nextData[key] = typeof prevSecretValue === 'string' ? prevSecretValue : ''
      }
    }

    // 防呆校验：启用支付 / 人机验证 / 对象存储时禁止密钥为空。
    // 仅拦截「新启用或缺钥恶化」的保存；若数据库本就处于「已启用但缺钥」的历史状态，
    // 放行原样回存（运行时有效配置会自动禁用该服务），避免管理员被旧状态锁死无法保存其他字段。
    const envStripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim()
    const envStripeWebhook = (process.env.STRIPE_WEBHOOK_SECRET || '').trim()
    const finalStripeSecret = decryptSecret(String(nextData.stripeSecretKey || '')) || envStripeSecret
    const finalStripeWebhook = decryptSecret(String(nextData.stripeWebhookSecret || '')) || envStripeWebhook
    const prevStripeKeysOk = Boolean(
      (decryptSecret(String(prev.stripeSecretKey || '')) || envStripeSecret) &&
        (decryptSecret(String(prev.stripeWebhookSecret || '')) || envStripeWebhook),
    )
    if (
      nextData.stripeEnabled === true &&
      (!finalStripeSecret || !finalStripeWebhook) &&
      !(prev.stripeEnabled === true && !prevStripeKeysOk)
    ) {
      return NextResponse.json(
        { error: '启用 Stripe 在线支付前，请先填写 Stripe Secret Key 与 Webhook Secret' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }

    const envEpayUrl = (process.env.EPAY_API_URL || '').trim()
    const envEpayPid = (process.env.EPAY_PID || '').trim()
    const envEpayKey = (process.env.EPAY_KEY || '').trim()
    const finalEpayUrl = String(nextData.epayApiUrl || '') || envEpayUrl
    const finalEpayPid = String(nextData.epayPid || '') || envEpayPid
    const finalEpayKey = decryptSecret(String(nextData.epayKey || '')) || envEpayKey
    const prevEpayKeysOk = Boolean(
      (String(prev.epayApiUrl || '') || envEpayUrl) &&
        (String(prev.epayPid || '') || envEpayPid) &&
        (decryptSecret(String(prev.epayKey || '')) || envEpayKey),
    )
    if (
      nextData.epayEnabled === true &&
      (!finalEpayUrl || !finalEpayPid || !finalEpayKey) &&
      !(prev.epayEnabled === true && !prevEpayKeysOk)
    ) {
      return NextResponse.json(
        { error: '启用易支付前，请先填写网关地址、商户 ID (PID) 与商户密钥 (KEY)' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }

    const envTurnstileSite = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim()
    const envTurnstileSecret = (process.env.TURNSTILE_SECRET_KEY || '').trim()
    const finalTurnstileSite = String(nextData.turnstileSiteKey || '') || envTurnstileSite
    const finalTurnstileSecret = decryptSecret(String(nextData.turnstileSecretKey || '')) || envTurnstileSecret
    const prevTurnstileKeysOk = Boolean(
      (String(prev.turnstileSiteKey || '') || envTurnstileSite) &&
        (decryptSecret(String(prev.turnstileSecretKey || '')) || envTurnstileSecret),
    )
    if (
      nextData.turnstileEnabled === true &&
      (!finalTurnstileSite || !finalTurnstileSecret) &&
      !(prev.turnstileEnabled === true && !prevTurnstileKeysOk)
    ) {
      return NextResponse.json(
        { error: '启用 Turnstile 人机验证前，请先填写站点公钥（Site Key）与服务端私钥（Secret Key）' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }

    const envS3Bucket = (process.env.S3_BUCKET || '').trim()
    const envS3Access = (process.env.S3_ACCESS_KEY_ID || '').trim()
    const envS3Secret = (process.env.S3_SECRET_ACCESS_KEY || '').trim()
    const finalS3Bucket = String(nextData.s3Bucket || '') || envS3Bucket
    const finalS3Access = String(nextData.s3AccessKeyId || '') || envS3Access
    const finalS3Secret = decryptSecret(String(nextData.s3SecretAccessKey || '')) || envS3Secret
    const prevS3KeysOk = Boolean(
      (String(prev.s3Bucket || '') || envS3Bucket) &&
        (String(prev.s3AccessKeyId || '') || envS3Access) &&
        (decryptSecret(String(prev.s3SecretAccessKey || '')) || envS3Secret),
    )
    if (
      nextData.s3Enabled === true &&
      (!finalS3Bucket || !finalS3Access || !finalS3Secret) &&
      !(prev.s3Enabled === true && !prevS3KeysOk)
    ) {
      return NextResponse.json(
        { error: '启用 S3 / R2 对象存储前，请先填写存储桶名称、Access Key 与 Secret Key' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }

    // 计算配置变更 Diff（密钥字段脱敏，仅记录是否变更/清除）
    const changedFields: Record<string, { before: unknown; after: unknown }> = {}
    const trackKeys = [
      'emailEnabled',
      'smtpFrom',
      'smtpHost',
      'smtpPort',
      'smtpSecure',
      'smtpUser',
      'stripeEnabled',
      'epayEnabled',
      'epayApiUrl',
      'epayPid',
      'turnstileEnabled',
      'turnstileSiteKey',
      's3Enabled',
      's3Bucket',
      's3Region',
      's3Endpoint',
      's3AccessKeyId',
      's3PublicUrl',
      's3SignedUrls',
      's3SignedUrlTtl',
    ] as const
    for (const k of trackKeys) {
      const beforeVal = existing ? (existing as Record<string, unknown>)[k] ?? '' : ''
      const afterVal = nextData[k] ?? ''
      if (String(beforeVal) !== String(afterVal)) {
        changedFields[k] = { before: beforeVal, after: afterVal }
      }
    }
    for (const key of SECRET_KEYS) {
      if (clearSet.has(key)) {
        changedFields[key] = { before: '已配置', after: '已清除' }
      } else if (typeof s[key] === 'string' && s[key]!.trim().length > 0) {
        changedFields[key] = { before: existing?.[key] ? '已配置' : '未配置', after: '已更新（脱敏）' }
      }
    }

    const payload = await getPayloadClient()
    const saved = (await payload.updateGlobal({
      slug: 'system-integrations' as never,
      data: nextData as never,
      overrideAccess: true,
    })) as unknown as SystemIntegrationsDoc

    invalidateIntegrationsCache()
    resetEmailTransporter()
    syncRuntimeS3FromDoc(saved as unknown as Record<string, unknown>)

    const changedKeys = Object.keys(changedFields)
    await recordAdminAudit({
      payload,
      operator: user,
      action: 'update_system_integrations',
      targetType: 'system-integrations',
      targetCount: Math.max(1, changedKeys.length),
      summary:
        changedKeys.length > 0
          ? `更新服务集成配置（${changedKeys.length} 项变更）`
          : '保存服务集成配置（无字段变更）',
      details: changedKeys.length > 0 ? { changes: changedFields } : undefined,
    })

    const refreshed = await buildAdminIntegrationsPayload()
    return NextResponse.json(
      {
        ...refreshed,
        message: refreshed.status.s3.restartRequired
          ? '配置已加密保存（邮件/支付/人机验证已即时生效；对象存储参数已写入加密运行快照，重启服务后上传适配器将生效）'
          : '配置已加密保存并即时生效',
      },
      { headers: PRIVATE_NO_STORE },
    )
  } catch (err) {
    console.error('[admin/integrations POST] error:', err)
    return NextResponse.json({ error: '保存或测试失败，请稍后重试' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}
