import type { MetadataRoute } from 'next'

import { getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const settings = await getSiteSettings().catch(() => null)
  const siteName = settings?.siteName?.trim() || 'DCLILI'
  const tagline = settings?.siteTagline?.trim() || '视频、高清写真与深度文章综合数字媒体平台'

  return {
    name: `${siteName} · ${tagline}`,
    short_name: siteName.slice(0, 16),
    description: tagline,
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    lang: 'zh-CN',
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
  }
}
