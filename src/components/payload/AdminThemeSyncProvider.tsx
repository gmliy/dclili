'use client'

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
  dark: { label: '深色模式', next: '跟随系统' },
  system: { label: '跟随系统', next: '浅色模式' },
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
                <rect width="20" height="14" x="2" y="3" rx="2" />
                <line x1="8" x2="16" y1="21" y2="21" />
                <line x1="12" x2="12" y1="17" y2="21" />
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
