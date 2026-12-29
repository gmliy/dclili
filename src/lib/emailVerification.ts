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

  const verifyUrl = `${getServerUrl()}/verify-email?token=${encodeURIComponent(rawToken)}`
  await sendEmailVerificationMail({
    to: email,
    siteName,
    verifyUrl,
    ttlHours: EMAIL_VERIFY_TTL_HOURS,
  })
}
