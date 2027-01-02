import type { Metadata, Viewport } from 'next'
import { cookies } from 'next/headers'
import Script from 'next/script'
import React from 'react'

import { BackToTopButton } from '@/components/BackToTopButton'
import { MobileBottomNav } from '@/components/MobileBottomNav'
import { RouteScrollReset } from '@/components/RouteScrollReset'
import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { ANN_DISMISS_COOKIE, VIP_DISMISS_COOKIE, hashAnnouncementToken } from '@/lib/bannerDismiss'
import { isSafeGaId, resolveUmamiConfig } from '@/lib/analyticsConfig'
import { parseCustomHtmlTags, toReactProps } from '@/lib/customCode'
import { getEffectiveTurnstileConfig } from '@/lib/integrations'
import { getResolvedHotKeywords } from '@/lib/hotKeywords'
import { getUnreadNotificationCount } from '@/lib/notifications'
import { getRuntimeS3Config } from '@/lib/s3Presign'
import {
  getCachedCategories,
  getCurrentUser,
  getServerUrl,
  getSiteSettings,
  getVipRemainingDays,
  hasVipAccess,
  resolveHeaderNavItems,
  resolveMediaUrl,
  resolveMobileBottomNavItems,
} from '@/lib/payload'
import {
  collectFooterSocialLinks,
  normalizeSocialHandle,
  parseSeoKeywords,
  resolveOgImage,
  resolveSeoDefaultDescription,
  resolveSeoTitleTemplate,
} from '@/lib/seo'

import { THEME_INIT_SCRIPT } from '@/lib/theme'
import './globals.css'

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
  const defaultTitle = settings.seoHomeTitle?.trim() || `${siteName} · ${tagline}`
  const defaultDescription = resolveSeoDefaultDescription(settings)
  const titleTemplate = resolveSeoTitleTemplate(settings)
  const siteNoindex = settings.seoNoindex === true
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
      template: titleTemplate,
    },
    description: defaultDescription,
    ...(keywords ? { keywords } : {}),
    robots: siteNoindex
      ? {
          index: false,
          follow: false,
          googleBot: {
            index: false,
            follow: false,
          },
        }
      : {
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
      description: defaultDescription,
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
      description: defaultDescription,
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
  const [unreadCount, avatarUrl, hotKeywords, allCategories] = await Promise.all([
    user ? getUnreadNotificationCount(user.id) : Promise.resolve(0),
    user ? resolveMediaUrl(user.avatar, 'thumbnail') : Promise.resolve(null),
    getResolvedHotKeywords(settings),
    getCachedCategories(),
  ])
  const drawerCategories = allCategories
    .filter(
      (c) =>
        typeof c.slug === 'string' &&
        c.slug.trim().length > 0 &&
        typeof c.name === 'string' &&
        c.name.trim().length > 0,
    )
    .map((c) => {
      const rawParent = (c as { parent?: number | string | { id?: number | string } | null }).parent
      const parentId =
        typeof rawParent === 'number' || typeof rawParent === 'string'
          ? rawParent
          : rawParent && typeof rawParent === 'object' && rawParent.id != null
            ? rawParent.id
            : null
      return {
        id: c.id,
        name: c.name.trim(),
        slug: c.slug.trim(),
        ...(parentId != null ? { parentId } : {}),
      }
    })
  const dismissedAnnToken = cookieStore.get(ANN_DISMISS_COOKIE)?.value || ''
  const hideVipBanner = cookieStore.get(VIP_DISMISS_COOKIE)?.value === '1'

  const { scriptUrl: umamiScriptUrl, websiteId: umamiWebsiteId } = resolveUmamiConfig(
    settings.umamiScriptUrl,
    settings.umamiWebsiteId,
  )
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
  const announcementDismissible = settings.announcementDismissible !== false
  const activeAnnouncement = (() => {
    if (settings.announcementEnabled === false) return ''
    const raw = (settings.announcement || '').trim()
    if (!raw) return ''
    if (settings.announcementStartAt) {
      const startMs = new Date(settings.announcementStartAt).getTime()
      if (Number.isFinite(startMs) && startMs > Date.now()) return ''
    }
    if (settings.announcementExpiresAt) {
      const expMs = new Date(settings.announcementExpiresAt).getTime()
      if (Number.isFinite(expMs) && expMs <= Date.now()) return ''
    }
    if (announcementDismissible && dismissedAnnToken && dismissedAnnToken === hashAnnouncementToken(raw)) return ''
    return raw
  })()
  const customHeadTags = parseCustomHtmlTags(settings.customHeadCode, ['meta', 'link', 'style', 'script'])
  const customBodyEndTags = parseCustomHtmlTags(settings.customBodyEndCode, ['script', 'style', 'noscript'])
  const userVipDaysLeft = user ? getVipRemainingDays(user) : null
  const hasVipExpiryBanner =
    !hideVipBanner &&
    typeof userVipDaysLeft === 'number' &&
    userVipDaysLeft > 0 &&
    userVipDaysLeft <= 7
  const initialHeaderHeightPx =
    (activeAnnouncement ? 48 : 0) + (hasVipExpiryBanner ? 44 : 0) + 56
  // 维护模式总开关开启时，仅对已登录管理员显示低干扰提示条（普通访客已被 proxy 返回 503 维护页）
  const maintenanceAdminBanner = settings.maintenanceMode === true && user?.role === 'admin'

  return (
    <html
      lang="zh-CN"
      data-theme="light"
      data-theme-pref="system"
      style={{ '--site-header-height': `${initialHeaderHeightPx}px` } as React.CSSProperties}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {preconnectOrigins.map((origin) => (
          <React.Fragment key={origin}>
            <link rel="preconnect" href={origin} />
            <link rel="dns-prefetch" href={origin} />
          </React.Fragment>
        ))}
        {gaId ? (
          <>
            <script
              async
              src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`}
            />
            <script
              id="dclili-ga4"
              dangerouslySetInnerHTML={{
                __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config',${JSON.stringify(gaId)});`,
              }}
            />
          </>
        ) : null}
        {umamiScriptUrl && umamiWebsiteId ? (
          <script
            defer
            src={umamiScriptUrl}
            data-website-id={umamiWebsiteId}
          />
        ) : null}
        {customHeadTags.map((tag, idx) => {
          if (tag.kind === 'meta') {
            return <meta key={`ch-m-${idx}`} {...(toReactProps(tag.attrs) as React.MetaHTMLAttributes<HTMLMetaElement>)} />
          }
          if (tag.kind === 'link') {
            return <link key={`ch-l-${idx}`} {...(toReactProps(tag.attrs) as React.LinkHTMLAttributes<HTMLLinkElement>)} />
          }
          if (tag.kind === 'style') {
            return (
              <style
                key={`ch-st-${idx}`}
                {...(toReactProps(tag.attrs) as React.StyleHTMLAttributes<HTMLStyleElement>)}
                dangerouslySetInnerHTML={{ __html: tag.content }}
              />
            )
          }
          if (tag.kind === 'script') {
            const props = toReactProps(tag.attrs) as React.ScriptHTMLAttributes<HTMLScriptElement>
            return tag.content.trim() ? (
              <script key={`ch-sc-${idx}`} {...props} dangerouslySetInnerHTML={{ __html: tag.content }} />
            ) : (
              <script key={`ch-sc-${idx}`} {...props} />
            )
          }
          return null
        })}
      </head>
      <body data-turnstile-site-key={turnstileCfg.enabled ? turnstileCfg.siteKey : ""} className="flex min-h-[100svh] flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] antialiased md:pb-0">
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

        {maintenanceAdminBanner ? (
          <div
            role="status"
            className="border-b border-neutral-200 bg-neutral-100 px-4 py-1.5 text-center text-xs tracking-wider text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400"
          >
            当前处于维护模式，仅管理员可见
          </div>
        ) : null}
        <RouteScrollReset />
        <SiteHeader
          siteName={settings.siteName || 'DCLILI'}
          logoText={settings.logoText || 'DC'}
          announcement={activeAnnouncement}
          announcementDismissible={announcementDismissible}
          hideVipBanner={hideVipBanner}
          announcementLink={settings.announcementLink || ''}
          announcementTone={(settings.announcementTone as 'default' | 'vip' | 'warning') || 'default'}
          unreadCount={unreadCount}
          allowRegistration={settings.allowRegistration !== false}
          hotKeywords={hotKeywords}
          navItems={resolveHeaderNavItems(settings)}
          categories={drawerCategories}
          user={
            user
              ? {
                  id: user.id,
                  email: user.email,
                  nickname: user.nickname ?? null,
                  avatarUrl,
                  role: user.role,
                  isVipActive: hasVipAccess(user),
                  vipDaysLeft: userVipDaysLeft,
                }
              : null
          }
        />
        <main className="animate-fade-in mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 sm:px-6 sm:py-6 xl:px-8">
          {children}
        </main>
        <SiteFooter
          siteName={settings.siteName || 'DCLILI'}
          footerText={settings.footerText || '视频、高清写真与深度文章综合数字媒体平台'}
          isAdmin={user?.role === 'admin'}
          socialLinks={collectFooterSocialLinks(settings)}
        />
        <BackToTopButton />
        <MobileBottomNav isLoggedIn={Boolean(user)} items={resolveMobileBottomNavItems(settings)} />
        {customBodyEndTags.map((tag, idx) => {
          if (tag.kind === 'script') {
            const props = toReactProps(tag.attrs) as React.ScriptHTMLAttributes<HTMLScriptElement>
            return tag.content.trim() ? (
              <script key={`cb-sc-${idx}`} {...props} dangerouslySetInnerHTML={{ __html: tag.content }} />
            ) : (
              <script key={`cb-sc-${idx}`} {...props} />
            )
          }
          if (tag.kind === 'style') {
            return (
              <style
                key={`cb-st-${idx}`}
                {...(toReactProps(tag.attrs) as React.StyleHTMLAttributes<HTMLStyleElement>)}
                dangerouslySetInnerHTML={{ __html: tag.content }}
              />
            )
          }
          if (tag.kind === 'noscript') {
            return <noscript key={`cb-ns-${idx}`} dangerouslySetInnerHTML={{ __html: tag.content }} />
          }
          return null
        })}
      </body>
    </html>
  )
}
