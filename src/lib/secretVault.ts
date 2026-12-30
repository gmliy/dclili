import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const PREFIX = 'enc:v1:'
const S3_SNAPSHOT_PATH = path.resolve(process.cwd(), 'data', 's3-runtime.json')
const WEBHOOK_SNAPSHOT_PATH = path.resolve(process.cwd(), 'data', 'webhook-runtime.json')

let cachedKey: Buffer | null = null

function getVaultKey(): Buffer {
  if (cachedKey) return cachedKey
  const rawSecret = process.env.PAYLOAD_SECRET?.trim() || 'dclili-dev-secret-only-for-local-dev'
  cachedKey = crypto.scryptSync(rawSecret, 'dclili-integrations-vault-v1', 32)
  return cachedKey
}

export function encryptSecret(plaintext: string | null | undefined): string {
  const trimmed = (plaintext || '').trim()
  if (!trimmed) return ''
  if (trimmed.startsWith(PREFIX)) return trimmed

  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv)
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`
}

export function decryptSecret(stored: string | null | undefined): string {
  const raw = (stored || '').trim()
  if (!raw) return ''
  if (!raw.startsWith(PREFIX)) return raw

  try {
    const parts = raw.slice(PREFIX.length).split(':')
    if (parts.length !== 3) return ''
    const iv = Buffer.from(parts[0], 'base64')
    const tag = Buffer.from(parts[1], 'base64')
    const data = Buffer.from(parts[2], 'base64')
    const decipher = crypto.createDecipheriv('aes-256-gcm', getVaultKey(), iv)
    decipher.setAuthTag(tag)
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()])
    return decrypted.toString('utf8')
  } catch {
    return ''
  }
}

export function maskSecret(plaintext: string | null | undefined): string {
  const raw = (plaintext || '').trim()
  if (!raw) return ''
  if (raw.length <= 4) return '••••'
  return `••••${raw.slice(-4)}`
}

export type BootS3Snapshot = {
  enabled: boolean
  bucket: string
  region: string
  endpoint: string
  accessKeyId: string
  secretAccessKey: string
  publicUrl: string
  signedUrls: boolean
  signedUrlTtl: number
}

export function writeBootS3Snapshot(cfg: BootS3Snapshot | null): void {
  try {
    if (!cfg) {
      if (fs.existsSync(S3_SNAPSHOT_PATH)) {
        fs.unlinkSync(S3_SNAPSHOT_PATH)
      }
      return
    }
    const dir = path.dirname(S3_SNAPSHOT_PATH)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const payload = JSON.stringify({
      ...cfg,
      secretAccessKey: encryptSecret(cfg.secretAccessKey),
      updatedAt: new Date().toISOString(),
    })
    const tmpPath = `${S3_SNAPSHOT_PATH}.tmp.${process.pid}`
    fs.writeFileSync(tmpPath, payload, { mode: 0o600, encoding: 'utf8' })
    fs.renameSync(tmpPath, S3_SNAPSHOT_PATH)
  } catch (err) {
    console.error('[secretVault] failed to write S3 runtime snapshot:', err)
  }
}

export function readBootS3Snapshot(): BootS3Snapshot | null {
  try {
    if (!fs.existsSync(S3_SNAPSHOT_PATH)) return null
    const raw = fs.readFileSync(S3_SNAPSHOT_PATH, 'utf8')
    const parsed = JSON.parse(raw) as Partial<BootS3Snapshot>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      enabled: Boolean(parsed.enabled),
      bucket: typeof parsed.bucket === 'string' ? parsed.bucket.trim() : '',
      region: typeof parsed.region === 'string' && parsed.region.trim() ? parsed.region.trim() : 'auto',
      endpoint: typeof parsed.endpoint === 'string' ? parsed.endpoint.trim().replace(/\/+$/, '') : '',
      accessKeyId: typeof parsed.accessKeyId === 'string' ? parsed.accessKeyId.trim() : '',
      secretAccessKey: decryptSecret(typeof parsed.secretAccessKey === 'string' ? parsed.secretAccessKey : ''),
      publicUrl: typeof parsed.publicUrl === 'string' ? parsed.publicUrl.trim().replace(/\/+$/, '') : '',
      signedUrls: Boolean(parsed.signedUrls),
      signedUrlTtl:
        typeof parsed.signedUrlTtl === 'number' && Number.isFinite(parsed.signedUrlTtl)
          ? Math.min(Math.max(Math.floor(parsed.signedUrlTtl), 60), 86400)
          : 900,
    }
  } catch {
    return null
  }
}

export type RuntimeWebhookSnapshot = {
  enabled: boolean
  telegramBotToken: string
  telegramChatId: string
  webhookUrl: string
}

export function writeRuntimeWebhookSnapshot(cfg: RuntimeWebhookSnapshot | null): void {
  try {
    if (!cfg) {
      if (fs.existsSync(WEBHOOK_SNAPSHOT_PATH)) {
        fs.unlinkSync(WEBHOOK_SNAPSHOT_PATH)
      }
      return
    }
    const dir = path.dirname(WEBHOOK_SNAPSHOT_PATH)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const payload = JSON.stringify({
      enabled: Boolean(cfg.enabled),
      telegramBotToken: encryptSecret(cfg.telegramBotToken),
      telegramChatId: cfg.telegramChatId.trim(),
      webhookUrl: encryptSecret(cfg.webhookUrl),
      updatedAt: new Date().toISOString(),
    })
    const tmpPath = `${WEBHOOK_SNAPSHOT_PATH}.tmp.${process.pid}`
    fs.writeFileSync(tmpPath, payload, { mode: 0o600, encoding: 'utf8' })
    fs.renameSync(tmpPath, WEBHOOK_SNAPSHOT_PATH)
  } catch (err) {
    console.error('[secretVault] failed to write webhook runtime snapshot:', err)
  }
}

export function readRuntimeWebhookSnapshot(): RuntimeWebhookSnapshot | null {
  try {
    if (!fs.existsSync(WEBHOOK_SNAPSHOT_PATH)) return null
    const raw = fs.readFileSync(WEBHOOK_SNAPSHOT_PATH, 'utf8')
    const parsed = JSON.parse(raw) as Partial<RuntimeWebhookSnapshot>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      enabled: Boolean(parsed.enabled),
      telegramBotToken: decryptSecret(
        typeof parsed.telegramBotToken === 'string' ? parsed.telegramBotToken : '',
      ),
      telegramChatId:
        typeof parsed.telegramChatId === 'string' ? parsed.telegramChatId.trim() : '',
      webhookUrl: decryptSecret(
        typeof parsed.webhookUrl === 'string' ? parsed.webhookUrl : '',
      ),
    }
  } catch {
    return null
  }
}
