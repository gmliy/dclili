import crypto from 'node:crypto'

import { isBlockedPrivateHostAsync } from '@/lib/security'
import {
  type BootS3Snapshot,
  decryptSecret,
  readBootS3Snapshot,
  writeBootS3Snapshot,
} from '@/lib/secretVault'

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest()
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex')
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )
}

function encodeS3Key(key: string): string {
  return key
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/')
}

type EffectiveS3Config = {
  enabled: boolean
  source: 'admin' | 'env' | 'none'
  bucket: string
  region: string
  endpoint: string
  accessKeyId: string
  secretAccessKey: string
  publicUrl: string
  signedUrls: boolean
  signedUrlTtl: number
}

let runtimeS3Override: BootS3Snapshot | null | undefined = undefined
let bootS3Fingerprint: string | null = null

function computeS3Fingerprint(cfg: EffectiveS3Config): string {
  return JSON.stringify([
    cfg.enabled,
    cfg.bucket,
    cfg.region,
    cfg.endpoint,
    cfg.accessKeyId,
    cfg.secretAccessKey ? sha256Hex(cfg.secretAccessKey).slice(0, 12) : '',
    cfg.publicUrl,
  ])
}

export function getRuntimeS3Config(): EffectiveS3Config {
  if (runtimeS3Override === undefined) {
    runtimeS3Override = readBootS3Snapshot()
  }

  const snap = runtimeS3Override
  const envBucket = (process.env.S3_BUCKET || '').trim()
  const envAccessKey = (process.env.S3_ACCESS_KEY_ID || '').trim()
  const envSecretKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim()
  const envRegion = (process.env.S3_REGION || 'auto').trim() || 'auto'
  const envEndpoint = (process.env.S3_ENDPOINT || '').trim().replace(/\/+$/, '')
  const envPublicUrl = (process.env.S3_PUBLIC_URL || '').trim().replace(/\/+$/, '')
  const envSignedUrls = process.env.S3_SIGNED_URLS === 'true'
  const envTtlRaw = Number(process.env.S3_SIGNED_URL_TTL ?? 900)
  const envTtl = Number.isFinite(envTtlRaw) ? Math.min(Math.max(Math.floor(envTtlRaw), 60), 86400) : 900
  const envEnabled = Boolean(
    process.env.S3_ENABLED !== 'false' && envBucket && envAccessKey && envSecretKey,
  )

  if (snap) {
    const bucket = snap.bucket || envBucket
    const accessKeyId = snap.accessKeyId || envAccessKey
    const secretAccessKey = snap.secretAccessKey || envSecretKey
    const enabled = Boolean(snap.enabled && bucket && accessKeyId && secretAccessKey)
    return {
      enabled,
      source: enabled ? 'admin' : 'none',
      bucket,
      region: snap.region || envRegion,
      endpoint: snap.endpoint || envEndpoint,
      accessKeyId,
      secretAccessKey,
      publicUrl: snap.publicUrl || '',
      signedUrls: snap.signedUrls,
      signedUrlTtl: snap.signedUrlTtl || envTtl,
    }
  }

  return {
    enabled: envEnabled,
    source: envEnabled ? 'env' : 'none',
    bucket: envBucket,
    region: envRegion,
    endpoint: envEndpoint,
    accessKeyId: envAccessKey,
    secretAccessKey: envSecretKey,
    publicUrl: envPublicUrl,
    signedUrls: envSignedUrls,
    signedUrlTtl: envTtl,
  }
}

export function getBootS3Config(): EffectiveS3Config {
  const cfg = getRuntimeS3Config()
  if (bootS3Fingerprint === null) {
    bootS3Fingerprint = computeS3Fingerprint(cfg)
  }
  return cfg
}

export function isS3RestartRequired(): boolean {
  if (bootS3Fingerprint === null) return false
  return computeS3Fingerprint(getRuntimeS3Config()) !== bootS3Fingerprint
}

export function syncRuntimeS3FromDoc(doc: Record<string, unknown> | null): void {
  if (!doc || typeof doc !== 'object') return
  const bucket = typeof doc.s3Bucket === 'string' ? doc.s3Bucket.trim() : ''
  const accessKeyId = typeof doc.s3AccessKeyId === 'string' ? doc.s3AccessKeyId.trim() : ''
  const secretAccessKey = decryptSecret(
    typeof doc.s3SecretAccessKey === 'string' ? doc.s3SecretAccessKey : '',
  )
  const region =
    typeof doc.s3Region === 'string' && doc.s3Region.trim() ? doc.s3Region.trim() : 'auto'
  const endpoint =
    typeof doc.s3Endpoint === 'string' ? doc.s3Endpoint.trim().replace(/\/+$/, '') : ''
  const publicUrl =
    typeof doc.s3PublicUrl === 'string' ? doc.s3PublicUrl.trim().replace(/\/+$/, '') : ''
  const enabled = Boolean(doc.s3Enabled)
  const signedUrls = Boolean(doc.s3SignedUrls)
  const rawTtl = Number(doc.s3SignedUrlTtl ?? 900)
  const signedUrlTtl = Number.isFinite(rawTtl) ? Math.min(Math.max(Math.floor(rawTtl), 60), 86400) : 900

  const hasAnyAdminS3 = Boolean(enabled || bucket || endpoint || accessKeyId || secretAccessKey || publicUrl)
  if (!hasAnyAdminS3) {
    runtimeS3Override = null
    writeBootS3Snapshot(null)
    return
  }

  const next: BootS3Snapshot = {
    enabled,
    bucket,
    region,
    endpoint,
    accessKeyId,
    secretAccessKey,
    publicUrl,
    signedUrls,
    signedUrlTtl,
  }
  runtimeS3Override = next
  writeBootS3Snapshot(next)
}

export function isS3Configured(): boolean {
  return getRuntimeS3Config().enabled
}

export function isS3SignedUrlEnabled(): boolean {
  const cfg = getRuntimeS3Config()
  return cfg.signedUrls && cfg.enabled
}

export function getSignedUrlTtlSeconds(): number {
  return getRuntimeS3Config().signedUrlTtl
}

function buildPresignedUrlForConfig(
  cfg: Pick<EffectiveS3Config, 'bucket' | 'region' | 'endpoint' | 'accessKeyId' | 'secretAccessKey'>,
  canonicalUriPath: string,
  extraQueryParams: Array<[string, string]>,
  ttlSeconds: number,
): string {
  const endpointUrl = cfg.endpoint
    ? new URL(cfg.endpoint.replace(/\/+$/, ''))
    : new URL(`https://s3.${cfg.region}.amazonaws.com`)

  const basePath = endpointUrl.pathname.replace(/\/+$/, '')
  const canonicalUri = `${basePath}${canonicalUriPath}`.replace(/\/{2,}/g, '/')

  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`
  const expires = Math.min(Math.max(Math.floor(ttlSeconds), 60), 604800)

  const queryParams: Array<[string, string]> = [
    ...extraQueryParams,
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${cfg.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expires)],
    ['X-Amz-SignedHeaders', 'host'],
  ]

  const canonicalQueryString = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .sort()
    .join('&')

  const host = endpointUrl.host
  const canonicalHeaders = `host:${host}\n`
  const signedHeaders = 'host'
  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n')

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n')

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp)
  const kRegion = hmacSha256(kDate, cfg.region)
  const kService = hmacSha256(kRegion, 's3')
  const kSigning = hmacSha256(kService, 'aws4_request')
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex')

  return `${endpointUrl.origin}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`
}

/**
 * 零依赖生成兼容 AWS S3 / Cloudflare R2 / MinIO 的 SigV4 临时预签名下载链接
 */
export function createPresignedS3GetUrl(
  objectKey: string,
  ttlSeconds = getSignedUrlTtlSeconds(),
): string | null {
  const cfg = getRuntimeS3Config()
  if (!cfg.enabled) return null

  const cleanKey = encodeS3Key(objectKey)
  return buildPresignedUrlForConfig(
    cfg,
    `/${encodeRfc3986(cfg.bucket)}/${cleanKey}`,
    [],
    ttlSeconds,
  )
}

/**
 * 测试 S3 / R2 存储桶连通性与凭据有效性（ListObjectsV2 max-keys=1）
 */
export async function testS3Connectivity(): Promise<{ ok: boolean; status?: number; message: string }> {
  const cfg = getRuntimeS3Config()
  if (!cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) {
    return { ok: false, message: '请先填写存储桶名称、Access Key ID 与 Secret Access Key 并保存' }
  }
  try {
    const url = buildPresignedUrlForConfig(
      cfg,
      `/${encodeRfc3986(cfg.bucket)}`,
      [
        ['list-type', '2'],
        ['max-keys', '1'],
      ],
      60,
    )
    if (
      process.env.ALLOW_PRIVATE_S3_ENDPOINT !== 'true' &&
      (await isBlockedPrivateHostAsync(url))
    ) {
      return {
        ok: false,
        message:
          'S3 Endpoint 指向本机或内网私网地址已被拦截（若使用自建内网 MinIO，请在 .env 设置 ALLOW_PRIVATE_S3_ENDPOINT=true）',
      }
    }
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (res.ok) {
      return {
        ok: true,
        status: res.status,
        message: `S3 / R2 存储桶「${cfg.bucket}」连接与鉴权成功`,
      }
    }
    const text = await res.text().catch(() => '')
    const codeMatch = text.match(/<Code>([^<]+)<\/Code>/)
    const reason = codeMatch?.[1] || `HTTP ${res.status}`
    return {
      ok: false,
      status: res.status,
      message: `连接失败（${reason}），请检查 Endpoint、Bucket、Region 及密钥权限`,
    }
  } catch (err) {
    return {
      ok: false,
      message: `网络请求失败：${err instanceof Error ? err.message : '未知错误'}`,
    }
  }
}
