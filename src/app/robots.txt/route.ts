import { getServerUrl, getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

function buildDefaultRobotsTxt(baseUrl: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /api/media/file/',
    'Disallow: /admin',
    'Disallow: /admin-tools',
    'Disallow: /api',
    'Disallow: /site-api',
    'Disallow: /account',
    'Disallow: /login',
    'Disallow: /register',
    'Disallow: /forgot-password',
    'Disallow: /reset-password',
    'Disallow: /submit',
    'Disallow: /notifications',
    'Disallow: /search',
    'Disallow: /following',
    '',
    `Sitemap: ${baseUrl}/sitemap.xml`,
    '',
  ].join('\n')
}

export async function GET() {
  const [baseUrl, settings] = [getServerUrl(), await getSiteSettings()]

  let body: string
  if (settings.seoNoindex === true) {
    body = 'User-agent: *\nDisallow: /\n'
  } else if (typeof settings.customRobotsTxt === 'string' && settings.customRobotsTxt.trim()) {
    const normalized = settings.customRobotsTxt.replace(/\r\n/g, '\n').trim()
    body = `${normalized}\n`
  } else {
    body = buildDefaultRobotsTxt(baseUrl)
  }

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  })
}
