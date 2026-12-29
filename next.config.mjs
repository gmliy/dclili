import { withPayload } from '@payloadcms/next/withPayload'

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // 确保 X/Twitter、微信、QQ、微博、Telegram、Discord 等所有社交爬虫都在 <head> 直接拿到完整 OG 卡片标签
  htmlLimitedBots:
    /Twitterbot|TelegramBot|WhatsApp|MicroMessenger|WeChat|Weibo|QQ\/|Discordbot|Slackbot|facebookexternalhit|Facebot|LinkedInBot|Applebot|Line|Kakao|Baiduspider|Googlebot|Bingbot|YandexBot|Sogou|360Spider|bot|crawler|spider/i,
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(icon\\.svg|icon-192\\.png|icon-512\\.png|apple-touch-icon\\.png)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=86400' },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=86400' },
        ],
      },
      {
        source: '/sitemap.xml',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=300, stale-while-revalidate=900' },
        ],
      },
      {
        source: '/(robots\\.txt|indexnow-key\\.txt)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=86400' },
        ],
      },
      {
        source: '/admin/:path*',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/(admin-tools|account|notifications|following|submit|vip|login|register|forgot-password|reset-password|verify-email)',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/api/(graphql|graphql-playground)',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/api/(access|users|orders|redeem-codes|reports|notifications|admin-audit-logs|search-logs|bookmarks|follows|likes|view-history|payload-preferences|payload-locked-documents|globals|videos|galleries|articles|comments|series)/:path*',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/api/media',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/api/media/:id(\\d+)',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/api/media/count',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/site-api/(auth|admin|account|payment|vip|notifications)/:path*',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/site-api/submit',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/site-api/engage/(bookmark|follow|like|report|view)',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ]
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
