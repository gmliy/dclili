'use client'

import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import {
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  type ThemePreference,
  applyThemeToDom,
  getStoredThemePreference,
  setThemePreference,
} from '@/lib/theme'

const THEME_OPTIONS: Array<{
  value: ThemePreference
  label: string
  shortLabel: string
  icon: typeof Sun
}> = [
  { value: 'light', label: '浅色模式', shortLabel: '浅色', icon: Sun },
  { value: 'dark', label: '深色模式', shortLabel: '深色', icon: Moon },
  { value: 'system', label: '跟随系统', shortLabel: '系统', icon: Monitor },
]

function useThemeSync() {
  const [preference, setPreference] = useState<ThemePreference>('system')

  useEffect(() => {
    const sync = () => {
      const stored = getStoredThemePreference()
      applyThemeToDom(stored)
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

  return { preference, selectTheme }
}

export function ThemeToggle() {
  const { preference, selectTheme } = useThemeSync()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="切换外观主题"
        aria-expanded={open}
        aria-haspopup="menu"
        title="外观主题（浅色 / 深色 / 跟随系统）"
        className="flex h-9 w-9 items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--surface-subtle)]"
        style={{ color: 'var(--text)' }}
      >
        <Sun className="theme-pref-icon-light h-[18px] w-[18px]" strokeWidth={1.75} />
        <Moon className="theme-pref-icon-dark h-[18px] w-[18px]" strokeWidth={1.75} />
        <Monitor className="theme-pref-icon-system h-[18px] w-[18px]" strokeWidth={1.75} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="外观主题选择"
          className="glass-panel animate-dropdown-in absolute right-0 top-full z-50 mt-2 w-40 rounded-[10px] p-1"
        >
          {THEME_OPTIONS.map((opt) => {
            const Icon = opt.icon
            const active = preference === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  selectTheme(opt.value)
                  setOpen(false)
                }}
                className={`flex h-9 w-full items-center justify-between gap-2 rounded-[6px] px-2.5 text-[13px] transition-colors ${
                  active
                    ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon className="h-4 w-4 opacity-80" strokeWidth={1.75} />
                  <span>{opt.label}</span>
                </span>
                {active && <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />}
              </button>
            )
          })}
        </div>
      )}
    </div>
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
