import crypto from 'node:crypto'
import type { Payload } from 'payload'

import { sendEmailVerificationMail } from '@/lib/email'
import { getServerUrl } from '@/lib/payload'

export const EMAIL_VERIFY_TTL_HOURS = 24

export function hashVerificationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex')
}

export function createEmailVerificationToken(): {
  rawToken: string
  tokenHash: string
  expiresAt: string
} {
  const rawToken = crypto.randomBytes(32).toString('hex')
  const tokenHash = hashVerificationToken(rawToken)
  const expiresAt = new Date(Date.now() + EMAIL_VERIFY_TTL_HOURS * 60 * 60 * 1000).toISOString()
  return { rawToken, tokenHash, expiresAt }
}

export function buildEmailVerificationUrl(rawToken: string): string {
  return `${getServerUrl()}/verify-email?token=${encodeURIComponent(rawToken)}`
}

export async function prepareVerificationEmail({
  payload,
  userId,
}: {
  payload: Payload
  userId: number | string
}): Promise<{ verifyUrl: string; expiresAt: string }> {
  const { rawToken, tokenHash, expiresAt } = createEmailVerificationToken()
  await payload.update({
    collection: 'users',
    id: userId,
    data: {
      emailVerified: false,
      emailVerifyTokenHash: tokenHash,
      emailVerifyExpiresAt: expiresAt,
    } as Record<string, unknown>,
    overrideAccess: true,
  })
  return { verifyUrl: buildEmailVerificationUrl(rawToken), expiresAt }
}

export async function issueAndSendVerificationEmail({
  payload,
  userId,
  email,
  siteName,
}: {
  payload: Payload
  userId: number | string
  email: string
  siteName: string
}): Promise<void> {
  const { verifyUrl } = await prepareVerificationEmail({ payload, userId })
  await sendEmailVerificationMail({
    to: email,
    siteName,
    verifyUrl,
    ttlHours: EMAIL_VERIFY_TTL_HOURS,
  })
}
