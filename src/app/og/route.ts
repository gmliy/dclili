import fs from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import sharp from 'sharp'

import {
  getMediaUrl,
  getPayloadClient,
  getSiteSettings,
  isDocScheduledForFuture,
  resolveAccessLevel,
} from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { isBlockedPrivateHostAsync } from '@/lib/security'
import { isProtectedMediaDoc, isProtectedMediaUrl } from '@/lib/seo'
import type { Article, Gallery, Media, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

// 限制 libvips 原生缓存，避免冷启动或高频爬虫占用过多内存
sharp.cache({ memory: 24, files: 12, items: 48 })
sharp.concurrency(Math.min(2, sharp.concurrency() || 2))

const MAX_CACHE_ENTRIES = 64
const CACHE_TTL_MS = 30 * 60 * 1000
const MEDIA_DIR = path.resolve(process.cwd(), 'media')

type CachedOg = {
  buffer: Buffer
  contentType: 'image/png' | 'image/jpeg'
  expiresAt: number
}

const cachedOgMap = new Map<string, CachedOg>()
const inFlightOgMap = new Map<string, Promise<CachedOg>>()

const SECTION_PRESETS: Record<string, { badge: string; subtitle: string }> = {
  videos: {
    badge: 'VIDEOS',
    subtitle: 'CURATED HD STREAMING & FILM COLLECTION',
  },
  photosets: {
    badge: 'PHOTOSET',
    subtitle: 'HIGH-RESOLUTION PORTRAIT & EDITORIAL PHOTOGRAPHY',
  },
  galleries: {
    badge: 'GALLERIES',
    subtitle: 'VISUAL ARCHIVES & LOSSLESS LIGHTBOX GALLERIES',
  },
  articles: {
    badge: 'ARTICLES',
    subtitle: 'IN-DEPTH FEATURES, INTERVIEWS & VISUAL CULTURE',
  },
  series: {
    badge: 'SERIES',
    subtitle: 'CURATED COLLECTIONS & MULTI-PART EDITIONS',
  },
  creators: {
    badge: 'CREATORS',
    subtitle: 'FEATURED PHOTOGRAPHERS, FILMMAKERS & WRITERS',
  },
  explore: {
    badge: 'EXPLORE',
    subtitle: 'DISCOVER TRENDING VIDEOS, PHOTOGRAPHY & STORIES',
  },
  vip: {
    badge: 'VIP ACCESS',
    subtitle: 'EXCLUSIVE FULL-ACCESS MEMBERSHIP & ARCHIVES',
  },
  categories: {
    badge: 'CATEGORIES',
    subtitle: 'BROWSE CURATED CHANNELS & EDITORIAL TOPICS',
  },
  tags: {
    badge: 'TAGS',
    subtitle: 'EXPLORE POPULAR TAGS & THEMATIC COLLECTIONS',
  },
}

function escapeSvg(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function toSafeAscii(raw: string, fallback: string, maxLen: number): string {
  const cleaned = raw.replace(/[^\x20-\x7E]/g, '').trim()
  if (!cleaned) return fallback
  return cleaned.slice(0, maxLen)
}

function makeImageResponse(entry: CachedOg, headOnly = false) {
  return new NextResponse(headOnly ? null : new Uint8Array(entry.buffer), {
    status: 200,
    headers: {
      'Content-Type': entry.contentType,
      'Content-Length': String(entry.buffer.byteLength),
      'Cache-Control': 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800',
    },
  })
}

async function readLocalMediaBuffer(media: Media): Promise<Buffer | null> {
  const candidates = [
    media.sizes?.large?.filename,
    media.sizes?.card?.filename,
    media.filename,
    media.sizes?.thumbnail?.filename,
  ].filter((name): name is string => typeof name === 'string' && name.trim().length > 0)

  for (const rawName of candidates) {
    const safeBase = path.basename(rawName)
    if (!safeBase || safeBase !== rawName) continue
    const absPath = path.join(MEDIA_DIR, safeBase)
    try {
      const buf = await fs.readFile(absPath)
      if (buf.byteLength > 0) return buf
    } catch {
      // 尝试下一个可用尺寸或远程 URL
    }
  }

  // 若配置了外链或 S3 公有地址，尝试短超时拉取（含异步 DNS SSRF 校验 + 禁重定向 + 15MB 流式上限）
  const remoteUrl =
    getMediaUrl(media, 'large') || getMediaUrl(media, 'card') || getMediaUrl(media, 'original')
  if (remoteUrl && /^https?:\/\//i.test(remoteUrl) && !isProtectedMediaUrl(remoteUrl)) {
    try {
      if (await isBlockedPrivateHostAsync(remoteUrl)) {
        return null
      }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 4500)
      const res = await fetch(remoteUrl, {
        signal: controller.signal,
        redirect: 'error',
      })
      clearTimeout(timer)
      if (res.ok && res.body) {
        const MAX_REMOTE_BYTES = 15 * 1024 * 1024
        const contentLength = Number(res.headers.get('content-length') || 0)
        if (Number.isFinite(contentLength) && contentLength > MAX_REMOTE_BYTES) {
          await res.body.cancel().catch(() => {})
          return null
        }
        const reader = res.body.getReader()
        const chunks: Uint8Array[] = []
        let total = 0
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (!value) continue
          total += value.byteLength
          if (total > MAX_REMOTE_BYTES) {
            await reader.cancel().catch(() => {})
            return null
          }
          chunks.push(value)
        }
        if (total > 0) {
          return Buffer.concat(chunks, total)
        }
      }
    } catch {
      // 拉取失败则回退默认品牌卡片
    }
  }

  return null
}

async function composeCoverOgCard(
  srcBuffer: Buffer,
  siteName: string,
  badgeLabel: string,
): Promise<Buffer> {
  const W = 1200
  const H = 630

  const normalized = sharp(srcBuffer).rotate()
  const meta = await normalized.metadata()
  const srcW = meta.width || 0
  const srcH = meta.height || 0
  const isPortrait = srcW > 0 && srcH > 0 && srcH > srcW * 1.05

  const brandText = toSafeAscii(siteName, 'DCLILI', 18).toUpperCase()
  const pillText = toSafeAscii(`${brandText}  ·  ${badgeLabel}`, brandText, 36)
  const pillW = Math.min(420, Math.max(170, pillText.length * 11 + 40))
  const pillX = W - 28 - pillW
  const pillY = H - 28 - 40

  const badgeSvg = Buffer.from(`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="og-scrim" x1="0" y1="0.65" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.38"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#og-scrim)"/>
  <rect x="${pillX}" y="${pillY}" width="${pillW}" height="40" rx="20" fill="rgba(17,17,17,0.72)" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
  <text x="${pillX + pillW / 2}" y="${pillY + 25}" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="15" font-weight="700" letter-spacing="1.8" fill="#ffffff">${escapeSvg(pillText)}</text>
</svg>`)

  if (isPortrait) {
    // 竖版写真：柔焦暗调同图氛围背景 + 居中完整高清圆角主图（彻底避免 X/微信/Telegram 裁头裁脚）
    const backdropBuf = await sharp(srcBuffer)
      .rotate()
      .resize(W, H, { fit: 'cover', position: 'centre' })
      .blur(26)
      .modulate({ brightness: 0.44, saturation: 1.12 })
      .toBuffer()

    const fgRaw = await sharp(srcBuffer)
      .rotate()
      .resize({ width: 1080, height: 590, fit: 'inside' })
      .toBuffer({ resolveWithObject: true })

    const fgW = fgRaw.info.width
    const fgH = fgRaw.info.height
    const radius = 14
    const maskSvg = Buffer.from(
      `<svg width="${fgW}" height="${fgH}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${fgW}" height="${fgH}" rx="${radius}" ry="${radius}" fill="#ffffff"/></svg>`,
    )

    const roundedFg = await sharp(fgRaw.data)
      .ensureAlpha()
      .composite([{ input: maskSvg, blend: 'dest-in' }])
      .png()
      .toBuffer()

    const fgLeft = Math.round((W - fgW) / 2)
    const fgTop = Math.round((H - fgH) / 2)

    return sharp(backdropBuf)
      .composite([
        { input: roundedFg, left: fgLeft, top: fgTop },
        { input: badgeSvg, left: 0, top: 0 },
      ])
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer()
  }

  // 横版/方图（视频、文章封面）：智能焦点满幅裁剪 + 右下角克制品牌角标
  return sharp(srcBuffer)
    .rotate()
    .resize(W, H, { fit: 'cover', position: 'attention' })
    .composite([{ input: badgeSvg, left: 0, top: 0 }])
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer()
}

async function resolveContentCoverMedia(
  contentType: 'galleries' | 'videos' | 'articles',
  docId: number,
): Promise<{ media: Media; badgeLabel: string } | null> {
  const payload = await getPayloadClient()
  try {
    const doc = await payload.findByID({
      collection: contentType,
      id: docId,
      depth: 1,
      overrideAccess: true,
    })
    if (!doc) return null

    if (contentType === 'galleries') {
      const gallery = doc as Gallery
      if (gallery.status !== 'published' || isDocScheduledForFuture(gallery)) return null
      const accessLevel = resolveAccessLevel(gallery)
      const allowFallbackFirst = accessLevel === 'public' || Number(gallery.freePreviewCount ?? 2) > 0
      const candidate =
        (typeof gallery.coverImage === 'object' && gallery.coverImage ? (gallery.coverImage as Media) : null) ||
        (allowFallbackFirst && typeof gallery.images?.[0]?.image === 'object' && gallery.images?.[0]?.image
          ? (gallery.images[0].image as Media)
          : null)
      if (!candidate || isProtectedMediaDoc(candidate)) return null
      const total = gallery.images?.length ?? gallery.imageCount ?? 0
      const label = total > 0 ? `${total}P PHOTOSET` : gallery.galleryType === 'portrait' ? 'PHOTOSET' : 'GALLERY'
      return { media: candidate, badgeLabel: label }
    }

    if (contentType === 'videos') {
      const video = doc as Video
      if (video.status !== 'published' || isDocScheduledForFuture(video)) return null
      const candidate =
        typeof video.coverImage === 'object' && video.coverImage ? (video.coverImage as Media) : null
      if (!candidate || isProtectedMediaDoc(candidate)) return null
      const label = video.duration ? `VIDEO ${video.duration}` : 'HD VIDEO'
      return { media: candidate, badgeLabel: label }
    }

    const article = doc as Article
    if (article.status !== 'published' || isDocScheduledForFuture(article)) return null
    const candidate =
      typeof article.coverImage === 'object' && article.coverImage ? (article.coverImage as Media) : null
    if (!candidate || isProtectedMediaDoc(candidate)) return null
    return { media: candidate, badgeLabel: 'ARTICLE' }
  } catch {
    return null
  }
}

async function renderBrandFallbackPng(logoText: string, siteName: string, sectionKey: string): Promise<CachedOg> {
  const preset = SECTION_PRESETS[sectionKey] ?? null
  const badgeText = preset ? preset.badge : 'EDITORIAL'
  const footerLine = preset ? preset.subtitle : 'CURATED DIGITAL MEDIA & EDITORIAL PLATFORM'
  const badgeWidth = Math.max(144, badgeText.length * 16 + 44)
  const badgeX = 1104 - badgeWidth
  const badgeCenterX = badgeX + badgeWidth / 2

  const svg = `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="og-card-clip">
      <rect x="48" y="48" width="1104" height="534" rx="16"/>
    </clipPath>
  </defs>
  <rect width="1200" height="630" fill="#ffffff"/>
  <rect x="48" y="48" width="1104" height="534" rx="16" fill="#ffffff" stroke="#e8e8e8" stroke-width="2"/>
  <rect x="48" y="48" width="1104" height="6" fill="#111111" clip-path="url(#og-card-clip)"/>
  <rect x="96" y="196" width="124" height="124" rx="12" fill="#111111"/>
  <text x="158" y="278" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="52" font-weight="800" fill="#ffffff">${escapeSvg(logoText)}</text>
  <text x="256" y="256" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="74" font-weight="800" letter-spacing="2" fill="#111111">${escapeSvg(siteName)}</text>
  <text x="258" y="310" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="24" font-weight="600" letter-spacing="5" fill="#767676">VIDEO  ·  PHOTOSET  ·  GALLERY  ·  ARTICLE</text>
  <line x1="96" y1="452" x2="1104" y2="452" stroke="#e8e8e8" stroke-width="1.5"/>
  <text x="96" y="506" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="20" font-weight="500" letter-spacing="2" fill="#888888">${escapeSvg(footerLine)}</text>
  <rect x="${badgeX}" y="482" width="${badgeWidth}" height="34" rx="4" fill="#f7f7f7" stroke="#e8e8e8" stroke-width="1"/>
  <text x="${badgeCenterX}" y="505" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="14" font-weight="700" letter-spacing="2" fill="#111111">${escapeSvg(badgeText)}</text>
</svg>`

  const buffer = await sharp(Buffer.from(svg)).png({ quality: 90 }).toBuffer()
  return { buffer, contentType: 'image/png', expiresAt: Date.now() + CACHE_TTL_MS }
}

async function handleOgRequest(request: Request, headOnly: boolean) {
  const rate = checkRateLimit(request, 'og:image', {
    limit: 60,
    directLimit: 180,
    windowMs: 60 * 1000,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const { searchParams } = new URL(request.url)
    const rawType = (searchParams.get('type') || '').trim().toLowerCase()
    const rawId = (searchParams.get('id') || '').trim()
    const rawSection = (searchParams.get('section') || '').trim().toLowerCase()
    const sectionKey = SECTION_PRESETS[rawSection] ? rawSection : 'default'

    const contentType =
      rawType === 'galleries' || rawType === 'videos' || rawType === 'articles' ? rawType : null
    const docId = contentType ? Number.parseInt(rawId, 10) : NaN
    const isContentCard = Boolean(contentType && Number.isInteger(docId) && docId > 0)

    const settings = await getSiteSettings()
    const logoText = toSafeAscii(settings.logoText || 'DC', 'DC', 4).toUpperCase()
    const siteName = toSafeAscii(settings.siteName || 'DCLILI', 'DCLILI', 24)

    const cacheKey = isContentCard
      ? `content-v1:${contentType}:${docId}:${siteName}`
      : `brand-v2:${logoText}:${siteName}:${sectionKey}`
    const now = Date.now()

    const cached = cachedOgMap.get(cacheKey)
    if (cached && cached.expiresAt > now) {
      return makeImageResponse(cached, headOnly)
    }

    const existingInFlight = inFlightOgMap.get(cacheKey)
    if (existingInFlight) {
      const entry = await existingInFlight
      return makeImageResponse(entry, headOnly)
    }

    const promise = (async (): Promise<CachedOg> => {
      if (isContentCard && contentType) {
        const resolved = await resolveContentCoverMedia(contentType, docId)
        if (resolved) {
          const srcBuf = await readLocalMediaBuffer(resolved.media)
          if (srcBuf) {
            const jpegBuf = await composeCoverOgCard(srcBuf, siteName, resolved.badgeLabel)
            return {
              buffer: jpegBuf,
              contentType: 'image/jpeg',
              expiresAt: Date.now() + CACHE_TTL_MS,
            }
          }
        }
      }
      const fallbackSection =
        contentType === 'galleries'
          ? 'photosets'
          : contentType === 'videos'
            ? 'videos'
            : contentType === 'articles'
              ? 'articles'
              : sectionKey
      return renderBrandFallbackPng(logoText, siteName, fallbackSection)
    })()
      .then((entry) => {
        if (cachedOgMap.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = cachedOgMap.keys().next().value
          if (oldestKey) cachedOgMap.delete(oldestKey)
        }
        cachedOgMap.set(cacheKey, entry)
        return entry
      })
      .finally(() => {
        if (inFlightOgMap.get(cacheKey) === promise) {
          inFlightOgMap.delete(cacheKey)
        }
      })

    inFlightOgMap.set(cacheKey, promise)
    const entry = await promise
    return makeImageResponse(entry, headOnly)
  } catch (error) {
    console.error('[og] 动态分享封面生成失败:', error)
    return NextResponse.json(
      { error: 'OG image generation failed' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

export async function GET(request: Request) {
  return handleOgRequest(request, false)
}

export async function HEAD(request: Request) {
  return handleOgRequest(request, true)
}
