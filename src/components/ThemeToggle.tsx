'use client'

import { Contrast, Moon, Sun } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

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

const THEME_META: Record<
  ThemePreference,
  { label: string; shortLabel: string; nextLabel: string }
> = {
  light: { label: '浅色模式', shortLabel: '浅色', nextLabel: '深色模式' },
  dark: { label: '深色模式', shortLabel: '深色', nextLabel: '跟随系统' },
  system: { label: '跟随系统', shortLabel: '系统', nextLabel: '浅色模式' },
}

const THEME_OPTIONS: Array<{
  value: ThemePreference
  label: string
  shortLabel: string
  icon: typeof Sun
}> = [
  { value: 'light', label: '浅色模式', shortLabel: '浅色', icon: Sun },
  { value: 'dark', label: '深色模式', shortLabel: '深色', icon: Moon },
  { value: 'system', label: '跟随系统', shortLabel: '系统', icon: Contrast },
]

function useThemeSync() {
  const [preference, setPreference] = useState<ThemePreference>('system')

  useEffect(() => {
    const sync = () => {
      const stored = getStoredThemePreference()
      applyThemeToDom(stored)
      syncPayloadThemeCookie(stored)
      setPreference(stored)
    }

    sync()

    const mediaQuery =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null

    const onSystemChange = () => {
      const current = getStoredThemePreference()
      if (current === 'system') {
        applyThemeToDom('system')
      }
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        sync()
      }
    }

    const onThemeEvent = () => sync()

    mediaQuery?.addEventListener('change', onSystemChange)
    window.addEventListener('storage', onStorage)
    window.addEventListener(THEME_CHANGE_EVENT, onThemeEvent)

    return () => {
      mediaQuery?.removeEventListener('change', onSystemChange)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeEvent)
    }
  }, [])

  const selectTheme = useCallback((next: ThemePreference) => {
    setThemePreference(next)
    setPreference(next)
  }, [])

  const cycleTheme = useCallback(() => {
    const current = getStoredThemePreference()
    const next = cycleThemePreference(current)
    setThemePreference(next)
    setPreference(next)
  }, [])

  return { preference, selectTheme, cycleTheme }
}

type ThemeToggleProps = {
  className?: string
  iconClassName?: string
  strokeWidth?: number
}

/**
 * 顶部单图标一键三态循环切换按钮：浅色 → 深色 → 跟随系统
 * 无下拉菜单，点击即切，图标与 localStorage / payload-theme Cookie 同步持久化。
 */
export function ThemeToggle({
  className = '',
  iconClassName = 'h-[18px] w-[18px]',
  strokeWidth = 1.75,
}: ThemeToggleProps = {}) {
  const { preference, cycleTheme } = useThemeSync()
  const meta = THEME_META[preference]

  return (
    <button
      type="button"
      onClick={cycleTheme}
      data-theme-toggle="cycle"
      data-theme-current={preference}
      aria-label={`当前外观：${meta.label}，点击切换至${meta.nextLabel}`}
      title={`${meta.label}（点击切换至${meta.nextLabel}）`}
      className={`theme-cycle-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] transition-[background-color,transform] duration-200 ease-out hover:bg-[var(--surface-subtle)] active:scale-95 ${className}`.trim()}
      style={{ color: 'var(--text)' }}
    >
      <Sun className={`theme-pref-icon-light ${iconClassName}`} strokeWidth={strokeWidth} aria-hidden="true" />
      <Moon className={`theme-pref-icon-dark ${iconClassName}`} strokeWidth={strokeWidth} aria-hidden="true" />
      <Contrast className={`theme-pref-icon-system ${iconClassName}`} strokeWidth={strokeWidth} aria-hidden="true" />
    </button>
  )
}

export function ThemeSegmentedControl({ compact = false }: { compact?: boolean }) {
  const { preference, selectTheme } = useThemeSync()

  return (
    <div
      role="radiogroup"
      aria-label="外观主题"
      className="inline-flex items-center rounded-[8px] border p-0.5"
      style={{
        backgroundColor: 'var(--surface-subtle)',
        borderColor: 'var(--border)',
      }}
    >
      {THEME_OPTIONS.map((opt) => {
        const Icon = opt.icon
        const active = preference === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => selectTheme(opt.value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[6px] transition-colors ${
              compact ? 'h-7 px-2.5 text-[12px]' : 'h-8 flex-1 px-3 text-[13px]'
            }`}
            style={
              active
                ? {
                    backgroundColor: 'var(--surface)',
                    color: 'var(--text)',
                    fontWeight: 600,
                    boxShadow: 'var(--shadow-xs)',
                  }
                : {
                    color: 'var(--text-secondary)',
                  }
            }
          >
            <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
            <span>{opt.shortLabel}</span>
          </button>
        )
      })}
    </div>
  )
}
