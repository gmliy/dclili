import { getPayloadClient } from '@/lib/payload'
import { getCachedOrCompute, invalidateSystemIntegrationsCache } from '@/lib/runtimeCache'
import { decryptSecret } from '@/lib/secretVault'

export type SystemIntegrationsDoc = {
  emailEnabled?: boolean | null
  smtpFrom?: string | null
  resendApiKey?: string | null
  smtpHost?: string | null
  smtpPort?: number | null
  smtpSecure?: 'auto' | 'true' | 'false' | null
  smtpUser?: string | null
  smtpPass?: string | null
  stripeEnabled?: boolean | null
  stripeSecretKey?: string | null
  stripeWebhookSecret?: string | null
  epayEnabled?: boolean | null
  epayApiUrl?: string | null
  epayPid?: string | null
  epayKey?: string | null
  turnstileEnabled?: boolean | null
  turnstileSiteKey?: string | null
  turnstileSecretKey?: string | null
  s3Enabled?: boolean | null
  s3Bucket?: string | null
  s3Region?: string | null
  s3Endpoint?: string | null
  s3AccessKeyId?: string | null
  s3SecretAccessKey?: string | null
  s3PublicUrl?: string | null
  s3SignedUrls?: boolean | null
  s3SignedUrlTtl?: number | null
}

const CACHE_TTL_MS = 30_000

export function invalidateIntegrationsCache(): void {
  invalidateSystemIntegrationsCache()
}

export async function getSystemIntegrationsDoc(forceRefresh = false): Promise<SystemIntegrationsDoc | null> {
  if (forceRefresh) {
    invalidateSystemIntegrationsCache()
  }
  return getCachedOrCompute<SystemIntegrationsDoc | null>(
    'system:integrations',
    CACHE_TTL_MS,
    async () => {
      try {
        const payload = await getPayloadClient()
        const doc = (await payload.findGlobal({
          slug: 'system-integrations' as never,
          depth: 0,
          overrideAccess: true,
        })) as unknown as SystemIntegrationsDoc | null
        return doc || null
      } catch {
        return null
      }
    },
    { staleWhileRevalidateMs: CACHE_TTL_MS * 4 },
  )
}

export type EffectiveEmailConfig = {
  configured: boolean
  provider: 'resend' | 'smtp' | 'none'
  source: 'admin' | 'env' | 'none'
  fromAddress: string
  resendApiKey: string
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
  smtpUser: string
  smtpPass: string
}

export async function getEffectiveEmailConfig(): Promise<EffectiveEmailConfig> {
  const doc = await getSystemIntegrationsDoc()
  const useAdmin = doc !== null && doc.emailEnabled !== false

  const adminResend = useAdmin ? decryptSecret(doc?.resendApiKey) : ''
  const adminHost = useAdmin ? (doc?.smtpHost || '').trim() : ''
  const adminUser = useAdmin ? (doc?.smtpUser || '').trim() : ''
  const adminPass = useAdmin ? decryptSecret(doc?.smtpPass) : ''
  const adminFrom = useAdmin ? (doc?.smtpFrom || '').trim() : ''

  const envResend = (process.env.RESEND_API_KEY || '').trim()
  const envHost = (process.env.SMTP_HOST || '').trim()
  const envUser = (process.env.SMTP_USER || '').trim()
  const envPass = (process.env.SMTP_PASS || '').trim()
  const envFrom = (process.env.SMTP_FROM || '').trim()

  const resendApiKey = adminResend || envResend
  const smtpHost = adminHost || envHost
  const smtpUser = adminUser || envUser
  const smtpPass = adminPass || envPass
  const fromAddress = adminFrom || envFrom || smtpUser

  const rawPort =
    useAdmin && typeof doc?.smtpPort === 'number' && Number.isFinite(doc.smtpPort) && doc.smtpPort > 0
      ? Math.floor(doc.smtpPort)
      : Number.parseInt(process.env.SMTP_PORT || '465', 10) || 465

  let smtpSecure: boolean
  if (useAdmin && doc?.smtpSecure === 'true') {
    smtpSecure = true
  } else if (useAdmin && doc?.smtpSecure === 'false') {
    smtpSecure = false
  } else if (process.env.SMTP_SECURE) {
    smtpSecure = process.env.SMTP_SECURE === 'true'
  } else {
    smtpSecure = rawPort === 465
  }

  if (resendApiKey && fromAddress) {
    return {
      configured: true,
      provider: 'resend',
      source: adminResend ? 'admin' : 'env',
      fromAddress,
      resendApiKey,
      smtpHost,
      smtpPort: rawPort,
      smtpSecure,
      smtpUser,
      smtpPass,
    }
  }

  if (smtpHost && smtpUser && smtpPass) {
    return {
      configured: true,
      provider: 'smtp',
      source: adminHost || adminUser || adminPass ? 'admin' : 'env',
      fromAddress: fromAddress || smtpUser,
      resendApiKey: '',
      smtpHost,
      smtpPort: rawPort,
      smtpSecure,
      smtpUser,
      smtpPass,
    }
  }

  return {
    configured: false,
    provider: 'none',
    source: 'none',
    fromAddress,
    resendApiKey: '',
    smtpHost,
    smtpPort: rawPort,
    smtpSecure,
    smtpUser,
    smtpPass: '',
  }
}

type EffectivePaymentConfig = {
  stripeEnabled: boolean
  stripeSource: 'admin' | 'env' | 'none'
  stripeSecretKey: string
  stripeWebhookSecret: string
  epayEnabled: boolean
  epaySource: 'admin' | 'env' | 'none'
  epayApiUrl: string
  epayPid: string
  epayKey: string
  hasAnyOnlinePayment: boolean
}

export async function getEffectivePaymentConfig(): Promise<EffectivePaymentConfig> {
  const doc = await getSystemIntegrationsDoc()

  const stripeAllowed = doc?.stripeEnabled !== false
  const adminStripeKey = stripeAllowed ? decryptSecret(doc?.stripeSecretKey) : ''
  const adminStripeWebhook = stripeAllowed ? decryptSecret(doc?.stripeWebhookSecret) : ''
  const envStripeKey = (process.env.STRIPE_SECRET_KEY || '').trim()
  const envStripeWebhook = (process.env.STRIPE_WEBHOOK_SECRET || '').trim()

  const stripeSecretKey = stripeAllowed ? adminStripeKey || envStripeKey : ''
  const stripeWebhookSecret = stripeAllowed ? adminStripeWebhook || envStripeWebhook : ''
  const stripeEnabled = Boolean(stripeAllowed && stripeSecretKey && stripeWebhookSecret)
  const stripeSource: 'admin' | 'env' | 'none' = !stripeEnabled
    ? 'none'
    : adminStripeKey || adminStripeWebhook
      ? 'admin'
      : 'env'

  const epayAllowed = doc?.epayEnabled !== false
  const adminEpayUrl = epayAllowed ? (doc?.epayApiUrl || '').trim().replace(/\/+$/, '') : ''
  const adminEpayPid = epayAllowed ? (doc?.epayPid || '').trim() : ''
  const adminEpayKey = epayAllowed ? decryptSecret(doc?.epayKey) : ''
  const envEpayUrl = (process.env.EPAY_API_URL || '').trim().replace(/\/+$/, '')
  const envEpayPid = (process.env.EPAY_PID || '').trim()
  const envEpayKey = (process.env.EPAY_KEY || '').trim()

  const epayApiUrl = epayAllowed ? adminEpayUrl || envEpayUrl : ''
  const epayPid = epayAllowed ? adminEpayPid || envEpayPid : ''
  const epayKey = epayAllowed ? adminEpayKey || envEpayKey : ''
  const epayEnabled = Boolean(epayAllowed && epayApiUrl && epayPid && epayKey)
  const epaySource: 'admin' | 'env' | 'none' = !epayEnabled
    ? 'none'
    : adminEpayUrl || adminEpayPid || adminEpayKey
      ? 'admin'
      : 'env'

  return {
    stripeEnabled,
    stripeSource,
    stripeSecretKey,
    stripeWebhookSecret,
    epayEnabled,
    epaySource,
    epayApiUrl,
    epayPid,
    epayKey,
    hasAnyOnlinePayment: stripeEnabled || epayEnabled,
  }
}

type EffectiveTurnstileConfig = {
  enabled: boolean
  source: 'admin' | 'env' | 'none'
  siteKey: string
  secretKey: string
}

export async function getEffectiveTurnstileConfig(): Promise<EffectiveTurnstileConfig> {
  const doc = await getSystemIntegrationsDoc()
  const allowed = doc?.turnstileEnabled !== false

  const adminSiteKey = allowed ? (doc?.turnstileSiteKey || '').trim() : ''
  const adminSecretKey = allowed ? decryptSecret(doc?.turnstileSecretKey) : ''
  const envSiteKey = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim()
  const envSecretKey = (process.env.TURNSTILE_SECRET_KEY || '').trim()

  const siteKey = allowed ? adminSiteKey || envSiteKey : ''
  const secretKey = allowed ? adminSecretKey || envSecretKey : ''
  const enabled = Boolean(allowed && siteKey && secretKey)
  const source: 'admin' | 'env' | 'none' = !enabled
    ? 'none'
    : adminSecretKey || adminSiteKey
      ? 'admin'
      : 'env'

  return { enabled, source, siteKey, secretKey }
}
