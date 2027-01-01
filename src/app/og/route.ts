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

async function readLocalMediaBuffer(media: Media, preferCard = false): Promise<Buffer | null> {
  const candidates = (
    preferCard
      ? [
          media.sizes?.card?.filename,
          media.sizes?.large?.filename,
          media.filename,
          media.sizes?.thumbnail?.filename,
        ]
      : [
          media.sizes?.large?.filename,
          media.sizes?.card?.filename,
          media.filename,
          media.sizes?.thumbnail?.filename,
        ]
  ).filter((name): name is string => typeof name === 'string' && name.trim().length > 0)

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
  const remoteUrl = preferCard
    ? getMediaUrl(media, 'card') || getMediaUrl(media, 'large') || getMediaUrl(media, 'original')
    : getMediaUrl(media, 'large') || getMediaUrl(media, 'card') || getMediaUrl(media, 'original')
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

function buildTopRightBadgeSvg(W: number, H: number, siteName: string, badgeLabel: string): Buffer {
  const brandText = toSafeAscii(siteName, 'DCLILI', 18).toUpperCase()
  const cleanBadge = toSafeAscii(badgeLabel, '', 18).toUpperCase()
  const pillText = cleanBadge ? `${brandText} · ${cleanBadge}` : brandText
  const pillH = 36
  const pillW = Math.min(360, Math.max(120, Math.round(pillText.length * 10.5 + 34)))
  const pillX = W - 24 - pillW
  const pillY = 24

  // 角标固定在右上角，底部 20% 区域完全留空，避免与 X/Twitter 底部标题条重叠
  return Buffer.from(`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <rect x="${pillX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="18" fill="rgba(17,17,17,0.68)" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
  <text x="${pillX + pillW / 2}" y="${pillY + 23}" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="14" font-weight="700" letter-spacing="1.4" fill="#ffffff">${escapeSvg(pillText)}</text>
</svg>`)
}

async function cropFullBleed(
  srcBuffer: Buffer,
  targetW: number,
  targetH: number,
  verticalAnchor = 0.18,
): Promise<Buffer> {
  const normalized = sharp(srcBuffer).rotate()
  const meta = await normalized.metadata()
  const srcW = meta.width || 0
  const srcH = meta.height || 0

  if (srcW > 0 && srcH > 0) {
    const scale = Math.max(targetW / srcW, targetH / srcH)
    const scaledW = Math.max(targetW, Math.round(srcW * scale))
    const scaledH = Math.max(targetH, Math.round(srcH * scale))

    if (scaledH > targetH) {
      // 竖图或偏高构图：按顶部偏上（默认 18%）锁定人脸与上半身，绝不切头
      const top = Math.min(
        scaledH - targetH,
        Math.max(0, Math.round((scaledH - targetH) * verticalAnchor)),
      )
      const left = Math.max(0, Math.round((scaledW - targetW) / 2))
      return sharp(srcBuffer)
        .rotate()
        .resize(scaledW, scaledH, { fit: 'fill' })
        .extract({ left, top, width: targetW, height: targetH })
        .toBuffer()
    }
  }

  // 横图：居中满幅铺满
  return sharp(srcBuffer)
    .rotate()
    .resize(targetW, targetH, { fit: 'cover', position: 'centre' })
    .toBuffer()
}

async function composeCoverOgCard(
  srcBuffer: Buffer,
  siteName: string,
  badgeLabel: string,
): Promise<Buffer> {
  const W = 1200
  const H = 630

  const fullBleed = await cropFullBleed(srcBuffer, W, H, 0.18)
  const badgeSvg = buildTopRightBadgeSvg(W, H, siteName, badgeLabel)

  return sharp(fullBleed)
    .composite([{ input: badgeSvg, left: 0, top: 0 }])
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer()
}

async function composeCollageOgCard(
  srcBuffers: Buffer[],
  siteName: string,
  badgeLabel: string,
): Promise<Buffer> {
  const W = 1200
  const H = 630
  const gap = 2
  const panels = [
    { width: 398, left: 0 },
    { width: 400, left: 398 + gap },
    { width: 398, left: 398 + gap + 400 + gap },
  ]

  const croppedPanels = await Promise.all(
    panels.map((panel, idx) => cropFullBleed(srcBuffers[idx], panel.width, H, 0.18)),
  )

  const badgeSvg = buildTopRightBadgeSvg(W, H, siteName, badgeLabel)

  return sharp({
    create: {
      width: W,
      height: H,
      channels: 3,
      background: { r: 17, g: 17, b: 17 },
    },
  })
    .composite([
      { input: croppedPanels[0], left: panels[0].left, top: 0 },
      { input: croppedPanels[1], left: panels[1].left, top: 0 },
      { input: croppedPanels[2], left: panels[2].left, top: 0 },
      { input: badgeSvg, left: 0, top: 0 },
    ])
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer()
}

type ResolvedOgContent =
  | { mode: 'collage'; mediaList: Media[]; fallbackCover: Media | null; badgeLabel: string }
  | { mode: 'single'; media: Media; badgeLabel: string }

async function resolveContentCoverMedia(
  contentType: 'galleries' | 'videos' | 'articles',
  docId: number,
): Promise<ResolvedOgContent | null> {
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
      const total = gallery.images?.length ?? gallery.imageCount ?? 0
      const label = total > 0 ? `${total}P` : ''

      const publicCover =
        typeof gallery.coverImage === 'object' &&
        gallery.coverImage &&
        !isProtectedMediaDoc(gallery.coverImage as Media)
          ? (gallery.coverImage as Media)
          : null

      // 仅公开写真允许取前 3 张非受保护正片拼贴；VIP/登录限制内容严禁读取内部正片，仅使用公开封面图
      if (accessLevel === 'public') {
        const publicImages: Media[] = []
        const seenIds = new Set<number>()
        for (const item of gallery.images || []) {
          if (typeof item?.image === 'object' && item.image) {
            const media = item.image as Media
            if (!isProtectedMediaDoc(media) && !seenIds.has(media.id)) {
              seenIds.add(media.id)
              publicImages.push(media)
              if (publicImages.length >= 3) break
            }
          }
        }
        if (publicImages.length >= 3) {
          return {
            mode: 'collage',
            mediaList: publicImages.slice(0, 3),
            fallbackCover: publicCover || publicImages[0],
            badgeLabel: label,
          }
        }
        const singleFallback = publicCover || publicImages[0] || null
        if (!singleFallback) return null
        return { mode: 'single', media: singleFallback, badgeLabel: label }
      }

      if (!publicCover) return null
      return { mode: 'single', media: publicCover, badgeLabel: label }
    }

    if (contentType === 'videos') {
      const video = doc as Video
      if (video.status !== 'published' || isDocScheduledForFuture(video)) return null
      const candidate =
        typeof video.coverImage === 'object' && video.coverImage ? (video.coverImage as Media) : null
      if (!candidate || isProtectedMediaDoc(candidate)) return null
      const label = video.duration ? video.duration : 'VIDEO'
      return { mode: 'single', media: candidate, badgeLabel: label }
    }

    const article = doc as Article
    if (article.status !== 'published' || isDocScheduledForFuture(article)) return null
    const candidate =
      typeof article.coverImage === 'object' && article.coverImage ? (article.coverImage as Media) : null
    if (!candidate || isProtectedMediaDoc(candidate)) return null
    return { mode: 'single', media: candidate, badgeLabel: 'ARTICLE' }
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
      ? `content-v2:${contentType}:${docId}:${siteName}`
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
          if (resolved.mode === 'collage') {
            const buffers = await Promise.all(
              resolved.mediaList.map((m) => readLocalMediaBuffer(m, true)),
            )
            const validBuffers = buffers.filter((b): b is Buffer => b !== null)
            if (validBuffers.length === 3) {
              const jpegBuf = await composeCollageOgCard(validBuffers, siteName, resolved.badgeLabel)
              return {
                buffer: jpegBuf,
                contentType: 'image/jpeg',
                expiresAt: Date.now() + CACHE_TTL_MS,
              }
            }
            // 若部分缩略图读取失败，回退为单张公开封面满幅策略
            const fallbackBuf =
              validBuffers[0] ||
              (resolved.fallbackCover ? await readLocalMediaBuffer(resolved.fallbackCover, false) : null)
            if (fallbackBuf) {
              const jpegBuf = await composeCoverOgCard(fallbackBuf, siteName, resolved.badgeLabel)
              return {
                buffer: jpegBuf,
                contentType: 'image/jpeg',
                expiresAt: Date.now() + CACHE_TTL_MS,
              }
            }
          } else {
            const srcBuf = await readLocalMediaBuffer(resolved.media, false)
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
