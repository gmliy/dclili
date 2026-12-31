'use client'

import './AdminTailwindStyles.css'

import { useTheme } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'
import React, { useCallback, useEffect, useState } from 'react'

import {
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  type ThemePreference,
  applyThemeToDom,
  cycleThemePreference,
  getStoredThemePreference,
  setThemePreference,
  syncPayloadThemeCookie,
} from '@/lib/theme'

const AUTH_ROUTE_PATTERNS = [
  '/admin/login',
  '/admin/forgot',
  '/admin/reset',
  '/admin/create-first-user',
  '/admin/logout',
]

const THEME_LABELS: Record<ThemePreference, { label: string; next: string }> = {
  light: { label: '浅色模式', next: '深色模式' },
  dark: { label: '深色模式', next: '自动跟随系统' },
  system: { label: '自动跟随系统', next: '浅色模式' },
}

const COLLECTION_CREATE_LABELS: Record<string, string> = {
  videos: '新建视频',
  galleries: '新建图集',
  articles: '新建文章',
  series: '新建专题',
  media: '上传媒体',
  categories: '新建分类',
  tags: '新建标签',
  users: '新建用户',
  plans: '新建套餐',
  orders: '新建订单',
  'redeem-codes': '新建兑换码',
  comments: '新建评论',
  reports: '新建举报',
  notifications: '新建通知',
}

export function AdminThemeSyncProvider({ children }: { children: React.ReactNode }) {
  const { setTheme } = useTheme()
  const pathname = usePathname() || ''
  const [preference, setPreference] = useState<ThemePreference>('system')
  const [mounted, setMounted] = useState(false)

  const syncFromStorage = useCallback(() => {
    const stored = getStoredThemePreference()
    applyThemeToDom(stored)
    syncPayloadThemeCookie(stored)
    setTheme((stored === 'system' ? 'auto' : stored) as Parameters<typeof setTheme>[0])
    setPreference(stored)
  }, [setTheme])

  useEffect(() => {
    syncFromStorage()
    setMounted(true)

    const mediaQuery =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null

    const onSystemChange = () => {
      if (getStoredThemePreference() === 'system') {
        applyThemeToDom('system')
        setTheme('auto' as Parameters<typeof setTheme>[0])
      }
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        syncFromStorage()
      }
    }

    const onThemeEvent = () => {
      const next = getStoredThemePreference()
      applyThemeToDom(next)
      setTheme((next === 'system' ? 'auto' : next) as Parameters<typeof setTheme>[0])
      setPreference(next)
    }

    mediaQuery?.addEventListener('change', onSystemChange)
    window.addEventListener('storage', onStorage)
    window.addEventListener(THEME_CHANGE_EVENT, onThemeEvent)
    return () => {
      mediaQuery?.removeEventListener('change', onSystemChange)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeEvent)
    }
  }, [setTheme, syncFromStorage])

  // 精细化集合列表页的新建动词与分页计数文案（如「上传媒体」「新建视频」「共 3 条」）
  useEffect(() => {
    if (typeof document === 'undefined') return
    const match = pathname.match(/^\/admin\/collections\/([^/]+)\/?$/)
    const slug = match?.[1] || ''
    const createVerb = slug ? COLLECTION_CREATE_LABELS[slug] : ''

    const applyEnhancements = () => {
      if (createVerb) {
        const headerBtns = document.querySelectorAll<HTMLElement>(
          '.list-header__create-new-button, .collection-list__no-results .btn, .collection-list__no-results a.btn',
        )
        headerBtns.forEach((btn) => {
          const labelEl = btn.querySelector<HTMLElement>('.btn__label') || btn
          const current = (labelEl.textContent || '').trim()
          if (
            current &&
            current !== createVerb &&
            (current === '新建' || current === '创建新条目' || current.startsWith('新建') || current.startsWith('创建新'))
          ) {
            labelEl.textContent = createVerb
          }
        })
      }

      document.querySelectorAll<HTMLElement>('.page-controls__page-info').forEach((el) => {
        const raw = (el.textContent || '').trim()
        const m = raw.match(/^(\d+)\s*-\s*(\d+)\s*共\s*(\d+)$/)
        if (!m) return
        const start = Number(m[1])
        const end = Number(m[2])
        const total = Number(m[3])
        if (start === 1 && end === total) {
          el.textContent = `共 ${total} 条`
        } else {
          el.textContent = `第 ${start}-${end} 条 · 共 ${total} 条`
        }
      })
    }

    applyEnhancements()
    const observer = new MutationObserver(applyEnhancements)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [pathname])

  const isAuthPage = AUTH_ROUTE_PATTERNS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  const handleCycle = () => {
    const current = getStoredThemePreference()
    const next = cycleThemePreference(current)
    setThemePreference(next)
    setTheme((next === 'system' ? 'auto' : next) as Parameters<typeof setTheme>[0])
    setPreference(next)
  }

  const meta = THEME_LABELS[preference]

  return (
    <>
      {children}
      {isAuthPage && (
        <div className="dc-admin-auth-theme-float">
          <button
            type="button"
            onClick={handleCycle}
            data-theme-toggle="cycle"
            data-theme-current={preference}
            aria-label={`当前外观：${meta.label}，点击切换至${meta.next}`}
            title={`${meta.label}（点击切换至${meta.next}）`}
            className="dc-admin-theme-btn dc-admin-theme-btn--floating"
          >
            {!mounted || preference === 'system' ? (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="dc-admin-theme-icon">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" stroke="none" />
              </svg>
            ) : preference === 'dark' ? (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="dc-admin-theme-icon">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            ) : (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="dc-admin-theme-icon">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2" />
                <path d="M12 20v2" />
                <path d="m4.93 4.93 1.41 1.41" />
                <path d="m17.66 17.66 1.41 1.41" />
                <path d="M2 12h2" />
                <path d="M20 12h2" />
                <path d="m6.34 17.66-1.41 1.41" />
                <path d="m19.07 4.93-1.41 1.41" />
              </svg>
            )}
          </button>
        </div>
      )}
    </>
  )
}
