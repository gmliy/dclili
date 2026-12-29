import type { MetadataRoute } from 'next'

import { getServerUrl } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getServerUrl()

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
