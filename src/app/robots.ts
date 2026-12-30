import type { MetadataRoute } from 'next'

import { getServerUrl, getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export default async function robots(): Promise<MetadataRoute.Robots> {
  const [baseUrl, settings] = [getServerUrl(), await getSiteSettings()]

  if (settings.seoNoindex === true) {
    return {
      rules: [
        {
          userAgent: '*',
          disallow: '/',
        },
      ],
    }
  }

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/api/media/file/'],
        disallow: [
          '/admin',
          '/admin-tools',
          '/api',
          '/site-api',
          '/account',
          '/login',
          '/register',
          '/forgot-password',
          '/reset-password',
          '/submit',
          '/notifications',
          '/search',
          '/following',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
