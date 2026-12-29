import type { Metadata, Viewport } from 'next'
import { cookies } from 'next/headers'
import Script from 'next/script'
import React from 'react'

import { BackToTopButton } from '@/components/BackToTopButton'
import { MobileBottomNav } from '@/components/MobileBottomNav'
import { NavigationProgress } from '@/components/NavigationProgress'
import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { ANN_DISMISS_COOKIE, VIP_DISMISS_COOKIE, hashAnnouncementToken } from '@/lib/bannerDismiss'
import { getEffectiveTurnstileConfig } from '@/lib/integrations'
import { getUnreadNotificationCount } from '@/lib/notifications'
import { getRuntimeS3Config } from '@/lib/s3Presign'
import {
  getCurrentUser,
  getServerUrl,
  getSiteSettings,
  getVipRemainingDays,
  hasVipAccess,
  parseHotSearchKeywords,
  resolveHeaderNavItems,
  resolveMediaUrl,
} from '@/lib/payload'
import { collectFooterSocialLinks, normalizeSocialHandle, parseSeoKeywords, resolveOgImage } from '@/lib/seo'

import { THEME_INIT_SCRIPT } from '@/lib/theme'
import './globals.css'

function isSafeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString()
    }
  } catch {
    return null
  }
  return null
}

function isSafeGaId(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return /^[A-Za-z0-9_-]{4,40}$/.test(trimmed) ? trimmed : null
}

function isSafeClarityId(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return /^[A-Za-z0-9]{6,32}$/.test(trimmed) ? trimmed : null
}

function isSafeBaiduId(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return /^[A-Fa-f0-9]{16,64}$/.test(trimmed) ? trimmed : null
}

function isSafeCfToken(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return /^[A-Fa-f0-9]{16,64}$/.test(trimmed) ? trimmed : null
}

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const baseUrl = getServerUrl()
  const siteName = settings.siteName || 'DCLILI'
  const tagline = settings.siteTagline || '视频、高清写真与深度文章综合数字媒体平台'
  const defaultTitle = `${siteName} · ${tagline}`
  const defaultOgImage = resolveOgImage(settings.seoDefaultImage, defaultTitle, settings, baseUrl)
  const keywords = parseSeoKeywords(settings.seoDefaultKeywords)
  const xHandle = normalizeSocialHandle(settings.twitterHandle)
  const tgChannel = normalizeSocialHandle(settings.telegramChannel)

  const verificationOther: Record<string, string> = {}
  if (settings.bingSiteVerification?.trim()) {
    verificationOther['msvalidate.01'] = settings.bingSiteVerification.trim()
  }
  if (settings.baiduSiteVerification?.trim()) {
    verificationOther['baidu-site-verification'] = settings.baiduSiteVerification.trim()
  }
  const hasVerification =
    Boolean(settings.googleSiteVerification?.trim()) ||
    Boolean(settings.yandexSiteVerification?.trim()) ||
    Object.keys(verificationOther).length > 0

  return {
    metadataBase: new URL(baseUrl),
    title: {
      default: defaultTitle,
      template: `%s · ${siteName}`,
    },
    description: tagline,
    ...(keywords ? { keywords } : {}),
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
    alternates: {
      types: {
        'application/rss+xml': `${baseUrl}/feed.xml`,
      },
    },
    openGraph: {
      type: 'website',
      locale: 'zh_CN',
      siteName,
      title: defaultTitle,
      description: tagline,
      url: `${baseUrl}/`,
      images: [
        {
          url: defaultOgImage.url,
          ...(defaultOgImage.width ? { width: defaultOgImage.width } : {}),
          ...(defaultOgImage.height ? { height: defaultOgImage.height } : {}),
          ...(defaultOgImage.alt ? { alt: defaultOgImage.alt } : {}),
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: defaultTitle,
      description: tagline,
      images: [{ url: defaultOgImage.url, alt: defaultOgImage.alt || defaultTitle }],
      ...(xHandle ? { site: xHandle, creator: xHandle } : {}),
    },
    ...(tgChannel
      ? {
          other: {
            'telegram:channel': tgChannel,
          },
        }
      : {}),
    ...(hasVerification
      ? {
          verification: {
            ...(settings.googleSiteVerification?.trim()
              ? { google: settings.googleSiteVerification.trim() }
              : {}),
            ...(settings.yandexSiteVerification?.trim()
              ? { yandex: settings.yandexSiteVerification.trim() }
              : {}),
            ...(Object.keys(verificationOther).length > 0 ? { other: verificationOther } : {}),
          },
        }
      : {}),
    manifest: '/manifest.webmanifest',
    icons: {
      icon: [
        { url: '/icon.svg', type: 'image/svg+xml' },
        { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      ],
      apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
    },
  }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#111111' },
  ],
}

export default async function FrontendLayout({ children }: { children: React.ReactNode }) {
  const [user, settings, cookieStore, turnstileCfg] = await Promise.all([
    getCurrentUser(),
    getSiteSettings(),
    cookies(),
    getEffectiveTurnstileConfig(),
  ])
  const [unreadCount, avatarUrl] = user
    ? await Promise.all([
        getUnreadNotificationCount(user.id),
        resolveMediaUrl(user.avatar, 'thumbnail'),
      ])
    : [0, null]
  const dismissedAnnToken = cookieStore.get(ANN_DISMISS_COOKIE)?.value || ''
  const hideVipBanner = cookieStore.get(VIP_DISMISS_COOKIE)?.value === '1'

  const umamiScriptUrl = isSafeHttpUrl(settings.umamiScriptUrl)
  const umamiWebsiteId = settings.umamiWebsiteId?.trim() || ''
  const gaId = isSafeGaId(settings.googleAnalyticsId)
  const cfToken = isSafeCfToken(settings.cloudflareBeaconToken)
  const clarityId = isSafeClarityId(settings.clarityProjectId)
  const baiduId = isSafeBaiduId(settings.baiduTongjiId)
  const preconnectOrigins: string[] = []
  const addOrigin = (raw?: string) => {
    const trimmed = raw?.trim()
    if (!trimmed) return
    try {
      const parsed = new URL(trimmed)
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        !preconnectOrigins.includes(parsed.origin)
      ) {
        preconnectOrigins.push(parsed.origin)
      }
    } catch {
      // ignore invalid URL
    }
  }
  const runtimeS3 = getRuntimeS3Config()
  addOrigin(runtimeS3.publicUrl)
  if (runtimeS3.signedUrls) {
    addOrigin(runtimeS3.endpoint)
  }
  return (
    <html lang="zh-CN" data-theme="light" data-theme-pref="system" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {preconnectOrigins.map((origin) => (
          <React.Fragment key={origin}>
            <link rel="preconnect" href={origin} />
            <link rel="dns-prefetch" href={origin} />
          </React.Fragment>
        ))}
      </head>
      <body data-turnstile-site-key={turnstileCfg.enabled ? turnstileCfg.siteKey : ""} className="flex min-h-[100svh] flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] antialiased md:pb-0">
        <NavigationProgress />
        {umamiScriptUrl && umamiWebsiteId ? (
          <Script
            src={umamiScriptUrl}
            data-website-id={umamiWebsiteId}
            strategy="lazyOnload"
          />
        ) : null}
        {gaId ? (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`}
              strategy="lazyOnload"
            />
            <Script id="dclili-ga4" strategy="lazyOnload">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(gaId)});`}
            </Script>
          </>
        ) : null}
        {cfToken ? (
          <Script
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={JSON.stringify({ token: cfToken })}
            strategy="lazyOnload"
          />
        ) : null}
        {clarityId ? (
          <Script id="dclili-clarity" strategy="lazyOnload">
            {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script",${JSON.stringify(clarityId)});`}
          </Script>
        ) : null}
        {baiduId ? (
          <Script
            id="dclili-baidu-hm"
            src={`https://hm.baidu.com/hm.js?${encodeURIComponent(baiduId)}`}
            strategy="lazyOnload"
          />
        ) : null}

        <SiteHeader
          siteName={settings.siteName || 'DCLILI'}
          logoText={settings.logoText || 'DC'}
          announcement={(() => {
            if (settings.announcementEnabled === false) return ''
            const raw = (settings.announcement || '').trim()
            if (!raw) return ''
            if (settings.announcementExpiresAt) {
              const expMs = new Date(settings.announcementExpiresAt).getTime()
              if (Number.isFinite(expMs) && expMs <= Date.now()) return ''
            }
            if (dismissedAnnToken && dismissedAnnToken === hashAnnouncementToken(raw)) return ''
            return raw
          })()}
          hideVipBanner={hideVipBanner}
          announcementLink={settings.announcementLink || ''}
          announcementTone={(settings.announcementTone as 'default' | 'vip' | 'warning') || 'default'}
          unreadCount={unreadCount}
          allowRegistration={settings.allowRegistration !== false}
          hotKeywords={parseHotSearchKeywords(settings.hotSearchKeywords)}
          navItems={resolveHeaderNavItems(settings)}
          user={
            user
              ? {
                  id: user.id,
                  email: user.email,
                  nickname: user.nickname ?? null,
                  avatarUrl,
                  role: user.role,
                  isVipActive: hasVipAccess(user),
                  vipDaysLeft: getVipRemainingDays(user),
                }
              : null
          }
        />
        <main className="animate-fade-in mx-auto w-full max-w-[1600px] flex-1 px-2.5 py-3 sm:px-4 sm:py-5 lg:px-6 lg:py-6">
          {children}
        </main>
        <SiteFooter
          siteName={settings.siteName || 'DCLILI'}
          footerText={settings.footerText || '视频、高清写真与深度文章综合数字媒体平台'}
          isAdmin={user?.role === 'admin'}
          socialLinks={collectFooterSocialLinks(settings)}
        />
        <BackToTopButton />
        <MobileBottomNav isLoggedIn={Boolean(user)} />
      </body>
    </html>
  )
}
