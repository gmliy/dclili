import fs from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'

import {
  getCurrentUser,
  getPayloadClient,
  getSiteSettings,
  hasVipAccess,
  isDocScheduledForFuture,
} from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { createPresignedS3GetUrl, isS3Configured } from '@/lib/s3Presign'
import { createZipReadableStream, type ZipStreamEntry } from '@/lib/zipStream'
import type { Gallery, Media } from '@/payload-types'

export const dynamic = 'force-dynamic'

const LOCAL_MEDIA_DIR = path.resolve(process.cwd(), 'media')
const MAX_DOWNLOAD_IMAGES = 300
const REMOTE_FETCH_TIMEOUT_MS = 20_000
const CN_OFFSET_MS = 8 * 3600_000

type DailyZipCounterStore = Map<string, number>
const globalForZipCounter = globalThis as typeof globalThis & {
  __dcVipDailyZipCounter?: DailyZipCounterStore
}
const dailyZipCounter: DailyZipCounterStore =
  globalForZipCounter.__dcVipDailyZipCounter ?? new Map<string, number>()
globalForZipCounter.__dcVipDailyZipCounter = dailyZipCounter

function getCnDateKey(nowMs: number = Date.now()): string {
  return new Date(nowMs + CN_OFFSET_MS).toISOString().slice(0, 10)
}

function getSecondsUntilNextCnMidnight(nowMs: number = Date.now()): number {
  const todayKey = getCnDateKey(nowMs)
  const nextMidnightMs = Date.parse(`${todayKey}T00:00:00+08:00`) + 24 * 3600_000
  return Math.max(60, Math.ceil((nextMidnightMs - nowMs) / 1000))
}

function cleanupStaleDailyCounters(todayKey: string) {
  if (dailyZipCounter.size < 200) return
  for (const key of dailyZipCounter.keys()) {
    if (!key.endsWith(`:${todayKey}`)) {
      dailyZipCounter.delete(key)
    }
  }
}

function getDailyZipDownloadCount(userId: number | string, todayKey: string): number {
  return dailyZipCounter.get(`${userId}:${todayKey}`) ?? 0
}

function incrementDailyZipDownloadCount(userId: number | string, todayKey: string): number {
  cleanupStaleDailyCounters(todayKey)
  const key = `${userId}:${todayKey}`
  const next = (dailyZipCounter.get(key) ?? 0) + 1
  dailyZipCounter.set(key, next)
  return next
}

function sanitizeDownloadBasename(rawTitle: string, fallbackId: number): string {
  const cleaned = rawTitle
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return cleaned || `gallery-${fallbackId}`
}

function resolveMediaExt(media: Media): string {
  const fromName = media.filename ? path.extname(media.filename).replace(/^\./, '').toLowerCase() : ''
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName
  const mime = (media.mimeType || '').toLowerCase()
  if (mime.includes('webp')) return 'webp'
  if (mime.includes('png')) return 'png'
  if (mime.includes('avif')) return 'avif'
  if (mime.includes('gif')) return 'gif'
  return 'jpg'
}

function buildCombinedSignal(parentSignal: AbortSignal, timeoutMs: number): AbortSignal {
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([parentSignal, AbortSignal.timeout(timeoutMs)])
  }
  return AbortSignal.timeout(timeoutMs)
}

async function readMediaOriginalBytes(
  media: Media & { prefix?: string | null },
  signal: AbortSignal,
): Promise<Uint8Array | null> {
  if (signal.aborted) return null
  const filename = media.filename ? path.basename(media.filename) : ''
  if (!filename || filename === '.' || filename === '..') return null

  // 1. 若配置了 S3 / R2，优先通过预签名 URL 拉取原图（同时兼容私有桶与公开桶）
  if (isS3Configured()) {
    const prefix =
      typeof media.prefix === 'string' && media.prefix.trim()
        ? `${media.prefix.replace(/^\/+|\/+$/g, '')}/`
        : ''
    const signedUrl = createPresignedS3GetUrl(`${prefix}${filename}`, 600)
    if (signedUrl) {
      try {
        const res = await fetch(signedUrl, {
          signal: buildCombinedSignal(signal, REMOTE_FETCH_TIMEOUT_MS),
        })
        if (res.ok) {
          return new Uint8Array(await res.arrayBuffer())
        }
        await res.body?.cancel().catch(() => {})
      } catch {
        if (signal.aborted) return null
        // S3 读取异常时继续尝试本地兜底
      }
    }
  }

  if (signal.aborted) return null

  // 2. 本地磁盘 ./media 目录读取（严格校验路径防穿越）
  const localPath = path.resolve(LOCAL_MEDIA_DIR, filename)
  if (localPath.startsWith(`${LOCAL_MEDIA_DIR}${path.sep}`)) {
    try {
      const buf = await fs.readFile(localPath)
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    } catch {
      return null
    }
  }

  return null
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const url = new URL(request.url)
  const isPreflight = url.searchParams.get('preflight') === '1'
  const privateHeaders = { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Cookie' }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json(
      { error: '请先登录后再打包下载图集' },
      { status: 401, headers: privateHeaders },
    )
  }

  if (!hasVipAccess(user)) {
    return NextResponse.json(
      { error: '图集一键打包下载为 VIP 专属特权，请先开通 VIP' },
      { status: 403, headers: privateHeaders },
    )
  }

  const rate = checkRateLimit(request, isPreflight ? 'gallery:download:preflight' : 'gallery:download', {
    limit: isPreflight ? 20 : 10,
    directLimit: isPreflight ? 60 : 30,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  const { id: rawId } = await context.params
  const galleryId = Number(rawId)
  if (!Number.isInteger(galleryId) || galleryId <= 0) {
    return NextResponse.json({ error: '无效的图集 ID' }, { status: 400, headers: privateHeaders })
  }

  try {
    const payload = await getPayloadClient()
    const gallery = (await payload
      .findByID({
        collection: 'galleries',
        id: galleryId,
        depth: 1,
        overrideAccess: true,
      })
      .catch(() => null)) as Gallery | null

    if (!gallery) {
      return NextResponse.json({ error: '图集不存在' }, { status: 404, headers: privateHeaders })
    }

    if (
      user.role !== 'admin' &&
      (gallery.status !== 'published' || isDocScheduledForFuture(gallery))
    ) {
      return NextResponse.json({ error: '图集暂未发布' }, { status: 404, headers: privateHeaders })
    }

    if (gallery.allowDownload === false && user.role !== 'admin') {
      return NextResponse.json(
        { error: '该图集未开启打包下载' },
        { status: 403, headers: privateHeaders },
      )
    }

    const rawImages = Array.isArray(gallery.images) ? gallery.images : []
    const mediaList: Array<Media & { prefix?: string | null }> = []
    for (const entry of rawImages) {
      if (entry?.image && typeof entry.image === 'object' && 'filename' in entry.image) {
        const mediaDoc = entry.image as Media & { prefix?: string | null }
        if (mediaDoc.accessLevel === 'private' && user.role !== 'admin') continue
        mediaList.push(mediaDoc)
      }
      if (mediaList.length >= MAX_DOWNLOAD_IMAGES) break
    }

    if (mediaList.length === 0) {
      return NextResponse.json(
        { error: '该图集暂无可下载的图片' },
        { status: 404, headers: privateHeaders },
      )
    }

    // 每日 VIP 打包下载上限校验（管理员不受限；0 表示不限制；preflight 仅检查不扣减）
    const isAdminUser = user.role === 'admin'
    const siteSettings = await getSiteSettings()
    const dailyLimit =
      typeof siteSettings.vipDailyZipDownloadLimit === 'number' &&
      Number.isFinite(siteSettings.vipDailyZipDownloadLimit) &&
      siteSettings.vipDailyZipDownloadLimit >= 0
        ? Math.floor(siteSettings.vipDailyZipDownloadLimit)
        : 20
    const todayKey = getCnDateKey()

    if (!isAdminUser && dailyLimit > 0) {
      const dailyUsed = getDailyZipDownloadCount(user.id, todayKey)
      if (dailyUsed >= dailyLimit) {
        return NextResponse.json(
          {
            error: `今日图集打包下载次数已达上限（${dailyLimit} 次/日），将于明日 00:00 重置`,
            dailyLimit,
            dailyUsed,
          },
          {
            status: 429,
            headers: {
              ...privateHeaders,
              'Retry-After': String(getSecondsUntilNextCnMidnight()),
            },
          },
        )
      }
    }

    if (isPreflight) {
      return NextResponse.json(
        { ok: true, count: mediaList.length },
        {
          headers: {
            'Cache-Control': 'private, no-store, max-age=0',
          },
        },
      )
    }

    const padLen = Math.max(3, String(mediaList.length).length)
    const entries: ZipStreamEntry[] = mediaList.map((media, idx) => {
      const ext = resolveMediaExt(media)
      const seq = String(idx + 1).padStart(padLen, '0')
      return {
        name: `${seq}.${ext}`,
        readData: (signal) => readMediaOriginalBytes(media, signal),
      }
    })

    const zipStream = createZipReadableStream(entries)
    if (!isAdminUser && dailyLimit > 0) {
      incrementDailyZipDownloadCount(user.id, todayKey)
    }
    const baseName = sanitizeDownloadBasename(gallery.title, gallery.id)
    const asciiFallback = `gallery-${gallery.id}.zip`
    const encodedUtf8 = encodeURIComponent(`${baseName}.zip`)

    return new Response(zipStream, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('[galleries/download] 打包下载失败:', error)
    return NextResponse.json(
      { error: '图集打包下载失败，请稍后重试' },
      { status: 500, headers: privateHeaders },
    )
  }
}
