import { NextResponse } from 'next/server'
import sharp from 'sharp'

import { getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

// 兜底限制 libvips 原生缓存，防止冷启动首个请求命中 /og 时放开默认内存上限
sharp.cache({ memory: 20, files: 10, items: 40 })
sharp.concurrency(Math.min(2, sharp.concurrency() || 2))

const MAX_CACHE_ENTRIES = 16
const CACHE_TTL_MS = 60 * 60 * 1000

const cachedPngMap = new Map<string, { buffer: Buffer; expiresAt: number }>()
const inFlightPngMap = new Map<string, Promise<Buffer>>()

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

function makePngResponse(buffer: Buffer) {
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400',
    },
  })
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const rawSection = (searchParams.get('section') || '').trim().toLowerCase()
    const preset = SECTION_PRESETS[rawSection] ?? null
    const sectionKey = preset ? rawSection : 'default'

    const settings = await getSiteSettings()
    const logoText = toSafeAscii(settings.logoText || 'DC', 'DC', 4).toUpperCase()
    const siteName = toSafeAscii(settings.siteName || 'DCLILI', 'DCLILI', 24)
    const cacheKey = `light-v109:${logoText}:${siteName}:${sectionKey}`
    const now = Date.now()

    const cached = cachedPngMap.get(cacheKey)
    if (cached && cached.expiresAt > now) {
      return makePngResponse(cached.buffer)
    }

    const existingInFlight = inFlightPngMap.get(cacheKey)
    if (existingInFlight) {
      const buffer = await existingInFlight
      return makePngResponse(buffer)
    }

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

    const promise = sharp(Buffer.from(svg))
      .png({ quality: 90 })
      .toBuffer()
      .then((buffer) => {
        if (cachedPngMap.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = cachedPngMap.keys().next().value
          if (oldestKey) cachedPngMap.delete(oldestKey)
        }
        cachedPngMap.set(cacheKey, { buffer, expiresAt: Date.now() + CACHE_TTL_MS })
        return buffer
      })
      .finally(() => {
        if (inFlightPngMap.get(cacheKey) === promise) {
          inFlightPngMap.delete(cacheKey)
        }
      })

    inFlightPngMap.set(cacheKey, promise)
    const buffer = await promise

    return makePngResponse(buffer)
  } catch (error) {
    console.error('[og] 动态默认封面生成失败:', error)
    return NextResponse.json(
      { error: 'OG image generation failed' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
