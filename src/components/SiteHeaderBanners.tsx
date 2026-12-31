'use client'

import { Crown, Megaphone, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'

import {
  ANN_DISMISS_COOKIE,
  VIP_DISMISS_COOKIE,
  hashAnnouncementToken,
} from '@/lib/bannerDismiss'
import { sanitizeHref } from '@/lib/url'

type SiteHeaderBannersProps = {
  vipDaysLeft?: number | null
  announcement?: string
  announcementLink?: string
  announcementTone?: 'default' | 'vip' | 'warning'
  announcementDismissible?: boolean
}

export function SiteHeaderBanners({
  vipDaysLeft = null,
  announcement = '',
  announcementLink = '',
  announcementTone = 'default',
  announcementDismissible = true,
}: SiteHeaderBannersProps) {
  const [vipBannerDismissed, setVipBannerDismissed] = useState(false)
  const [announcementDismissed, setAnnouncementDismissed] = useState(false)

  useEffect(() => {
    try {
      if (sessionStorage.getItem('dclili-vip-expiry-dismissed') === '1') {
        setVipBannerDismissed(true)
      }
      if (
        announcementDismissible &&
        announcement &&
        localStorage.getItem(`dclili-ann-dismiss:${hashAnnouncementToken(announcement)}`) === '1'
      ) {
        setAnnouncementDismissed(true)
      } else {
        setAnnouncementDismissed(false)
      }
    } catch {
      // ignore
    }
  }, [announcement, announcementDismissible])

  const showVipExpiryBanner =
    !vipBannerDismissed &&
    typeof vipDaysLeft === 'number' &&
    vipDaysLeft > 0 &&
    vipDaysLeft <= 7

  const showAnnouncement = Boolean(announcement) && !announcementDismissed

  if (!showVipExpiryBanner && !showAnnouncement) return null

  return (
    <>
      {showVipExpiryBanner && vipDaysLeft ? (
        <div
          className="border-b px-4 py-1.5 text-xs"
          style={{
            backgroundColor: 'var(--vip-soft)',
            borderColor: 'var(--vip-border)',
            color: 'var(--vip-text)',
          }}
        >
          <div className="mx-auto flex max-w-[1440px] items-center justify-center gap-2 sm:gap-3">
            <Crown className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate font-medium">
              你的 VIP 会员将于 {vipDaysLeft} 天后到期，及时续费可无缝保留高清与打包下载特权
            </span>
            <Link
              prefetch={false}
              href="/vip"
              className="shrink-0 rounded-[4px] px-2.5 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
            >
              立即续费
            </Link>
            <button
              type="button"
              aria-label="本次会话隐藏到期提醒"
              onClick={() => {
                setVipBannerDismissed(true)
                try {
                  sessionStorage.setItem('dclili-vip-expiry-dismissed', '1')
                  document.cookie = `${VIP_DISMISS_COOKIE}=1; path=/; SameSite=Lax`
                } catch {
                  // ignore
                }
              }}
              className="ml-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded opacity-65 hover:opacity-100 sm:h-8 sm:w-8"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {showAnnouncement ? (
        <div
          className="border-b px-4 py-1.5 text-xs"
          style={
            announcementTone === 'vip'
              ? {
                  backgroundColor: 'var(--vip-soft)',
                  borderColor: 'var(--vip-border)',
                  color: 'var(--vip-text)',
                }
              : announcementTone === 'warning'
                ? {
                    backgroundColor: 'var(--warning-soft)',
                    borderColor: 'var(--warning)',
                    color: 'var(--warning)',
                  }
                : {
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-body)',
                  }
          }
        >
          <div className="mx-auto flex max-w-[1440px] items-center justify-center gap-2">
            <div className="min-w-0 flex-1 text-center">
              {(() => {
                const safeHref = announcementLink ? sanitizeHref(announcementLink, '') : ''
                if (!safeHref || safeHref === '#') {
                  return (
                    <span className="inline-flex items-center justify-center gap-1.5 font-medium">
                      <Megaphone className="h-3.5 w-3.5 shrink-0" />
                      <span>{announcement}</span>
                    </span>
                  )
                }
                if (/^https?:\/\//i.test(safeHref)) {
                  return (
                    <a
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 font-medium hover:underline"
                    >
                      <Megaphone className="h-3.5 w-3.5 shrink-0" />
                      <span>{announcement}</span>
                    </a>
                  )
                }
                return (
                  <Link
                    prefetch={false}
                    href={safeHref}
                    className="inline-flex items-center justify-center gap-1.5 font-medium hover:underline"
                  >
                    <Megaphone className="h-3.5 w-3.5 shrink-0" />
                    <span>{announcement}</span>
                  </Link>
                )
              })()}
            </div>
            {announcementDismissible ? (
              <button
                type="button"
                aria-label="关闭公告"
                onClick={() => {
                  setAnnouncementDismissed(true)
                  try {
                    const token = hashAnnouncementToken(announcement)
                    localStorage.setItem(`dclili-ann-dismiss:${token}`, '1')
                    document.cookie = `${ANN_DISMISS_COOKIE}=${encodeURIComponent(token)}; path=/; max-age=2592000; SameSite=Lax`
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded opacity-65 hover:opacity-100 sm:h-9 sm:w-9"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  )
}
