import type { Metadata } from 'next'

import type { Media, SiteSetting } from '@/payload-types'

import { getMediaUrl, getServerUrl, getSiteSettings } from './payload'

export function isProtectedMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false
  return url.includes('/site-api/media/signed/')
}

export function toAbsoluteUrl(url: string | null | undefined, baseUrl = getServerUrl()): string | null {
  if (!url) return null
  const trimmed = url.trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  return `${baseUrl}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`
}

export function parseSeoKeywords(raw: string | null | undefined): string[] | undefined {
  if (!raw || typeof raw !== 'string') return undefined
  const list = raw
    .split(/[,，、\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  return list.length > 0 ? Array.from(new Set(list)).slice(0, 20) : undefined
}

export function resolveSeoDefaultDescription(settings?: SiteSetting | null): string {
  const custom = settings?.seoDefaultDescription?.trim()
  if (custom) return custom
  const tagline = settings?.siteTagline?.trim()
  if (tagline) return tagline
  return '视频、高清写真与深度文章综合数字媒体平台'
}

export function resolveSeoTitleTemplate(settings?: SiteSetting | null): string {
  const siteName = settings?.siteName?.trim() || 'DCLILI'
  const rawSuffix = typeof settings?.seoTitleSuffix === 'string' ? settings.seoTitleSuffix : ''
  if (rawSuffix.trim().length > 0) {
    const normalized = /^\s/.test(rawSuffix)
      ? rawSuffix.replace(/\s+$/, '')
      : /^[-–—|·/\\]/.test(rawSuffix.trim())
        ? ` ${rawSuffix.trim()}`
        : rawSuffix.trim()
    return `%s${normalized}`
  }
  return `%s · ${siteName}`
}

export function normalizeSocialHandle(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/(www\.)?(x\.com|twitter\.com|t\.me|telegram\.me)\//i, '')
    .replace(/^@+/, '')
    .replace(/\/.*$/, '')
  if (!trimmed || !/^[A-Za-z0-9_]{2,64}$/.test(trimmed)) return null
  return `@${trimmed}`
}

export function collectSocialSameAs(settings: SiteSetting): string[] {
  const urls: string[] = []
  const xHandle = normalizeSocialHandle(settings.twitterHandle)
  if (xHandle) {
    urls.push(`https://x.com/${xHandle.slice(1)}`)
  }
  const tgChannel = normalizeSocialHandle(settings.telegramChannel)
  if (tgChannel) {
    urls.push(`https://t.me/${tgChannel.slice(1)}`)
  }
  const igRaw = settings.instagramUrl?.trim()
  if (igRaw) {
    if (/^https?:\/\//i.test(igRaw)) {
      urls.push(igRaw)
    } else {
      const igHandle = igRaw.replace(/^@+/, '').replace(/\/.*$/, '')
      if (/^[A-Za-z0-9._]{2,64}$/.test(igHandle)) {
        urls.push(`https://www.instagram.com/${igHandle}/`)
      }
    }
  }
  if (settings.socialOtherUrls) {
    for (const line of settings.socialOtherUrls.split(/[\n,，]+/)) {
      const u = line.trim()
      if (/^https?:\/\//i.test(u)) {
        urls.push(u)
      }
    }
  }
  return Array.from(new Set(urls))
}

function inferSocialLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase()
    if (host === 'x.com' || host === 'twitter.com') return 'X'
    if (host === 't.me' || host === 'telegram.me') return 'Telegram'
    if (host === 'instagram.com') return 'Instagram'
    if (host === 'youtube.com' || host === 'youtu.be') return 'YouTube'
    if (host === 'bilibili.com' || host === 'space.bilibili.com') return 'Bilibili'
    if (host === 'weibo.com' || host === 'weibo.cn') return '微博'
    if (host === 'xiaohongshu.com') return '小红书'
    if (host === 'douyin.com') return '抖音'
    if (host === 'tiktok.com') return 'TikTok'
    if (host === 'github.com') return 'GitHub'
    if (host === 'facebook.com' || host === 'fb.com') return 'Facebook'
    if (host === 'discord.gg' || host === 'discord.com') return 'Discord'
    if (host === 'pixiv.net') return 'Pixiv'
    return host.split('.')[0].toUpperCase()
  } catch {
    return '社交主页'
  }
}

export function collectFooterSocialLinks(settings: SiteSetting): Array<{ label: string; href: string }> {
  const seen = new Set<string>()
  const items: Array<{ label: string; href: string }> = []
  const pushItem = (label: string, href: string) => {
    if (!href || seen.has(href)) return
    seen.add(href)
    items.push({ label, href })
  }

  const xHandle = normalizeSocialHandle(settings.twitterHandle)
  if (xHandle) pushItem('X', `https://x.com/${xHandle.slice(1)}`)

  const tgChannel = normalizeSocialHandle(settings.telegramChannel)
  if (tgChannel) pushItem('Telegram', `https://t.me/${tgChannel.slice(1)}`)

  const igRaw = settings.instagramUrl?.trim()
  if (igRaw) {
    if (/^https?:\/\//i.test(igRaw)) {
      pushItem('Instagram', igRaw)
    } else {
      const igHandle = igRaw.replace(/^@+/, '').replace(/\/.*$/, '')
      if (/^[A-Za-z0-9._]{2,64}$/.test(igHandle)) {
        pushItem('Instagram', `https://www.instagram.com/${igHandle}/`)
      }
    }
  }

  if (settings.socialOtherUrls) {
    for (const line of settings.socialOtherUrls.split(/[\n,，]+/)) {
      const u = line.trim()
      if (/^https?:\/\//i.test(u)) {
        pushItem(inferSocialLabel(u), u)
      }
    }
  }

  return items.slice(0, 8)
}

type OgImageDescriptor = {
  url: string
  width?: number
  height?: number
  alt?: string
}

function resolveOgSectionFromPath(path: string | null | undefined): string | null {
  if (!path) return null
  const clean = path.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/'
  if (clean === '/videos' || clean.startsWith('/videos/')) return 'videos'
  if (clean === '/photos' || clean.startsWith('/photos/')) return 'photosets'
  if (clean === '/photosets' || clean.startsWith('/photosets/')) return 'photosets'
  if (clean === '/galleries' || clean.startsWith('/galleries/')) return 'galleries'
  if (clean === '/articles' || clean.startsWith('/articles/')) return 'articles'
  if (clean === '/series' || clean.startsWith('/series/')) return 'series'
  if (clean === '/creators' || clean.startsWith('/r/')) return 'creators'
  if (clean === '/explore') return 'explore'
  if (clean === '/vip') return 'vip'
  if (clean === '/categories' || clean.startsWith('/categories/')) return 'categories'
  if (clean === '/tags' || clean.startsWith('/tags/')) return 'tags'
  return null
}

export function isProtectedMediaDoc(media: Media | null | undefined): boolean {
  if (!media || typeof media !== 'object') return false
  const level = media.accessLevel
  return level === 'vip' || level === 'login' || level === 'private'
}

export function resolveOgImage(
  mediaOrUrl: number | Media | string | null | undefined,
  alt: string,
  settings?: SiteSetting | null,
  baseUrl = getServerUrl(),
  section?: string | null,
): OgImageDescriptor {
  if (mediaOrUrl && typeof mediaOrUrl === 'object' && !isProtectedMediaDoc(mediaOrUrl)) {
    const sized = mediaOrUrl.sizes?.large
    const rawUrl =
      getMediaUrl(mediaOrUrl, 'large') ||
      getMediaUrl(mediaOrUrl, 'original') ||
      getMediaUrl(mediaOrUrl, 'card') ||
      null
    const absUrl = !isProtectedMediaUrl(rawUrl) ? toAbsoluteUrl(rawUrl, baseUrl) : null
    if (absUrl) {
      return {
        url: absUrl,
        width: sized?.width || mediaOrUrl.width || 1200,
        height: sized?.height || mediaOrUrl.height || 630,
        alt: mediaOrUrl.alt || alt,
      }
    }
  } else if (typeof mediaOrUrl === 'string' && mediaOrUrl.trim()) {
    const absUrl = !isProtectedMediaUrl(mediaOrUrl) ? toAbsoluteUrl(mediaOrUrl, baseUrl) : null
    if (absUrl) {
      return {
        url: absUrl,
        width: 1200,
        height: 630,
        alt,
      }
    }
  }

  // 自动回退到站点设置中的默认分享图
  const defaultMedia = settings?.seoDefaultImage
  if (defaultMedia && typeof defaultMedia === 'object' && !isProtectedMediaDoc(defaultMedia)) {
    const rawDefault = getMediaUrl(defaultMedia, 'large')
    const fallbackUrl = !isProtectedMediaUrl(rawDefault) ? toAbsoluteUrl(rawDefault, baseUrl) : null
    if (fallbackUrl) {
      return {
        url: fallbackUrl,
        width: defaultMedia.sizes?.large?.width || defaultMedia.width || 1200,
        height: defaultMedia.sizes?.large?.height || defaultMedia.height || 630,
        alt: defaultMedia.alt || alt,
      }
    }
  }

  // 最终兜底：自动生成的 1200x630 PNG 品牌预览图（按频道细分，兼容 X / Telegram / Instagram / WhatsApp）
  const ogUrl = section ? `${baseUrl}/og?section=${encodeURIComponent(section)}` : `${baseUrl}/og`
  return {
    url: ogUrl,
    width: 1200,
    height: 630,
    alt,
  }
}

/**
 * 将 "12:34" 或 "01:02:34" 格式的视频时长转换为 ISO 8601 格式（如 "PT12M34S"）
 */
export function formatIsoDuration(raw: string | null | undefined): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined
  const parts = raw
    .trim()
    .split(':')
    .map((p) => Number(p))
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined
  if (parts.length === 2) {
    const [m, s] = parts
    if (m === 0 && s === 0) return undefined
    return `PT${m > 0 ? `${m}M` : ''}${s > 0 ? `${s}S` : ''}`
  }
  if (parts.length === 3) {
    const [h, m, s] = parts
    if (h === 0 && m === 0 && s === 0) return undefined
    return `PT${h > 0 ? `${h}H` : ''}${m > 0 ? `${m}M` : ''}${s > 0 ? `${s}S` : ''}`
  }
  return undefined
}

export async function buildPageMetadata(options: {
  title: string
  absoluteTitle?: boolean
  description?: string | null
  path: string
  keywords?: string | string[] | null
  image?: number | Media | string | null
  noindex?: boolean
  follow?: boolean
  type?: 'website' | 'article' | 'profile' | 'video.other'
  publishedTime?: string | null
  modifiedTime?: string | null
  authors?: string[]
  section?: string | null
  tags?: string[]
  ogSection?: string | null
  settings?: SiteSetting | null
}): Promise<Metadata> {
  const settings = options.settings ?? (await getSiteSettings())
  const baseUrl = getServerUrl()
  const siteName = settings.siteName || 'DCLILI'
  const description = options.description?.trim() || resolveSeoDefaultDescription(settings)
  const siteNoindex = settings.seoNoindex === true
  const normalizedPath = options.path.startsWith('/') ? options.path : `/${options.path}`
  const canonicalUrl = `${baseUrl}${normalizedPath === '/' ? '/' : normalizedPath}`
  const ogSection = options.ogSection ?? resolveOgSectionFromPath(normalizedPath)
  const ogImage = resolveOgImage(options.image, options.title, settings, baseUrl, ogSection)
  const keywords = Array.isArray(options.keywords)
    ? options.keywords.filter(Boolean)
    : parseSeoKeywords(options.keywords || settings.seoDefaultKeywords)
  const xHandle = normalizeSocialHandle(settings.twitterHandle)
  const tgChannel = normalizeSocialHandle(settings.telegramChannel)

  const openGraphBase = {
    siteName,
    title: options.title,
    description,
    url: canonicalUrl,
    locale: 'zh_CN',
    images: [
      {
        url: ogImage.url,
        ...(ogImage.url.includes('/og?type=') ? { type: 'image/jpeg' } : {}),
        ...(ogImage.width ? { width: ogImage.width } : {}),
        ...(ogImage.height ? { height: ogImage.height } : {}),
        ...(ogImage.alt ? { alt: ogImage.alt } : {}),
      },
    ],
  }

  const openGraph: Metadata['openGraph'] =
    options.type === 'article'
      ? {
          ...openGraphBase,
          type: 'article',
          ...(options.publishedTime ? { publishedTime: options.publishedTime } : {}),
          ...(options.modifiedTime ? { modifiedTime: options.modifiedTime } : {}),
          ...(options.authors && options.authors.length > 0 ? { authors: options.authors } : {}),
          ...(options.section ? { section: options.section } : {}),
          ...(options.tags && options.tags.length > 0 ? { tags: options.tags } : {}),
        }
      : {
          ...openGraphBase,
          type: options.type || 'website',
        }

  return {
    title: options.absoluteTitle ? { absolute: options.title } : options.title,
    description,
    ...(keywords && keywords.length > 0 ? { keywords } : {}),
    alternates: {
      canonical: canonicalUrl,
      types: {
        'application/rss+xml': `${baseUrl}/feed.xml`,
      },
    },
    ...(siteNoindex
      ? {
          robots: {
            index: false,
            follow: false,
            googleBot: {
              index: false,
              follow: false,
            },
          },
        }
      : options.noindex
        ? {
            robots: {
              index: false,
              follow: options.follow ?? false,
            },
          }
        : {}),
    openGraph,
    twitter: {
      card: 'summary_large_image',
      title: options.title,
      description,
      images: [{ url: ogImage.url, alt: ogImage.alt || options.title }],
      ...(xHandle ? { site: xHandle, creator: xHandle } : {}),
    },
    ...(tgChannel
      ? {
          other: {
            'telegram:channel': tgChannel,
          },
        }
      : {}),
  }
}

export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
  baseUrl = getServerUrl(),
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${baseUrl}${item.path.startsWith('/') ? item.path : `/${item.path}`}`,
    })),
  }
}

export function buildPublisherJsonLd(
  siteName: string,
  baseUrl = getServerUrl(),
  logoUrl?: string | null,
  sameAs: string[] = [],
) {
  return {
    '@type': 'Organization',
    name: siteName,
    url: `${baseUrl}/`,
    logo: {
      '@type': 'ImageObject',
      url: toAbsoluteUrl(logoUrl, baseUrl) || `${baseUrl}/icon-192.png`,
    },
    ...(sameAs.length > 0 ? { sameAs } : {}),
  }
}

export function buildOrganizationJsonLd(
  siteName: string,
  baseUrl = getServerUrl(),
  logoUrl?: string | null,
  sameAs: string[] = [],
) {
  return {
    '@context': 'https://schema.org',
    ...buildPublisherJsonLd(siteName, baseUrl, logoUrl, sameAs),
  }
}

export function buildWebsiteJsonLd(
  siteName: string,
  description: string,
  baseUrl = getServerUrl(),
  sameAs: string[] = [],
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: siteName,
    description,
    url: `${baseUrl}/`,
    inLanguage: 'zh-CN',
    ...(sameAs.length > 0 ? { sameAs } : {}),
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${baseUrl}/search?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  }
}

export function buildCollectionPageJsonLd(opts: {
  name: string
  description: string
  path: string
  items: Array<{ name: string; path: string }>
  image?: string | null
  baseUrl?: string
}) {
  const baseUrl = opts.baseUrl ?? getServerUrl()
  const pageUrl = `${baseUrl}${opts.path.startsWith('/') ? opts.path : `/${opts.path}`}`
  const absImage = opts.image && !isProtectedMediaUrl(opts.image) ? toAbsoluteUrl(opts.image, baseUrl) : null
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: opts.name,
    description: opts.description,
    url: pageUrl,
    inLanguage: 'zh-CN',
    ...(absImage ? { image: absImage } : {}),
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: opts.items.length,
      itemListElement: opts.items.slice(0, 24).map((item, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: item.name,
        url: `${baseUrl}${item.path.startsWith('/') ? item.path : `/${item.path}`}`,
      })),
    },
  }
}
