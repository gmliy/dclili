'use client'

import { useTheme } from '@payloadcms/ui'
import Link from 'next/link'
import React, { useCallback, useEffect, useState } from 'react'

import {
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  type ThemePreference,
  applyThemeToDom,
  cycleThemePreference,
  getStoredThemePreference,
  setThemePreference,
} from '@/lib/theme'

const THEME_LABELS: Record<ThemePreference, { label: string; next: string }> = {
  light: { label: '浅色模式', next: '深色模式' },
  dark: { label: '深色模式', next: '跟随系统' },
  system: { label: '跟随系统', next: '浅色模式' },
}

function SunIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="dc-admin-theme-icon"
    >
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
  )
}

function MoonIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="dc-admin-theme-icon"
    >
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  )
}

function SystemIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="dc-admin-theme-icon"
    >
      <rect width="20" height="14" x="2" y="3" rx="2" />
      <line x1="8" x2="16" y1="21" y2="21" />
      <line x1="12" x2="12" y1="17" y2="21" />
    </svg>
  )
}

function SettingsIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

function ToolboxIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  )
}

export function AdminHeaderActions() {
  const { setTheme } = useTheme()
  const [preference, setPreference] = useState<ThemePreference>('system')
  const [mounted, setMounted] = useState(false)

  const syncAll = useCallback(
    (pref: ThemePreference, persist: boolean) => {
      if (persist) {
        setThemePreference(pref)
      } else {
        applyThemeToDom(pref)
      }
      setTheme((pref === 'system' ? 'auto' : pref) as Parameters<typeof setTheme>[0])
      setPreference(pref)
    },
    [setTheme],
  )

  useEffect(() => {
    const initial = getStoredThemePreference()
    syncAll(initial, false)
    setMounted(true)

    const mediaQuery =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null

    const onSystemChange = () => {
      const current = getStoredThemePreference()
      if (current === 'system') {
        syncAll('system', false)
      }
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        syncAll(getStoredThemePreference(), false)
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
  }, [setTheme, syncAll])

  const handleCycleTheme = () => {
    const current = getStoredThemePreference()
    const next = cycleThemePreference(current)
    syncAll(next, true)
  }

  const meta = THEME_LABELS[preference]

  return (
    <div className="dc-admin-header-actions">
      <Link
        href="/admin/globals/site-settings"
        prefetch={false}
        className="dc-admin-action-link dc-admin-action-link--desktop"
        title="前往站点设置"
      >
        <SettingsIcon />
        <span className="dc-admin-action-link__text">站点设置</span>
      </Link>

      <Link
        href="/admin-tools"
        prefetch={false}
        className="dc-admin-action-link"
        title="前往站长运营工具箱"
      >
        <ToolboxIcon />
        <span className="dc-admin-action-link__text">运营工具箱</span>
      </Link>

      <button
        type="button"
        onClick={handleCycleTheme}
        data-theme-toggle="cycle"
        data-theme-current={preference}
        aria-label={`当前外观：${meta.label}，点击切换至${meta.next}`}
        title={`${meta.label}（点击切换至${meta.next}）`}
        className="dc-admin-theme-btn"
      >
        {!mounted || preference === 'system' ? (
          <SystemIcon />
        ) : preference === 'dark' ? (
          <MoonIcon />
        ) : (
          <SunIcon />
        )}
      </button>
    </div>
  )
}
