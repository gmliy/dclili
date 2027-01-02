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
  galleries: '新建写真',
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

  // 精细化集合列表页的新建动词与分页计数文案（如「上传媒体」「新建视频」「共 3 条」）、订单空状态引导
  useEffect(() => {
    if (typeof document === 'undefined') return
    const match = pathname.match(/^\/admin\/collections\/([^/]+)\/?$/)
    const slug = match?.[1] || ''
    if (slug) {
      document.body.setAttribute('data-admin-collection', slug)
    } else {
      document.body.removeAttribute('data-admin-collection')
    }
    const createVerb = slug ? COLLECTION_CREATE_LABELS[slug] : ''

    const applyEnhancements = () => {
      if (slug === 'orders') {
        const noResults = document.querySelector<HTMLElement>('.collection-list__no-results')
        if (noResults && noResults.getAttribute('data-dc-orders-empty') !== '1') {
          noResults.setAttribute('data-dc-orders-empty', '1')
          const p = noResults.querySelector('p')
          if (p) {
            p.textContent =
              '暂无支付订单。真实订单由用户在前台购买会员时自动产生；可先配置会员套餐，或使用上方「订单对账与补单」处理异常订单。'
          }
          const btn = noResults.querySelector<HTMLAnchorElement | HTMLButtonElement>('.btn, a.btn')
          if (btn) {
            if (btn.tagName === 'A') {
              btn.setAttribute('href', '/admin/collections/plans')
            } else {
              btn.onclick = () => {
                window.location.href = '/admin/collections/plans'
              }
            }
            const labelEl = btn.querySelector<HTMLElement>('.btn__label') || btn
            labelEl.textContent = '前往配置会员套餐'
          }
        }
      } else if (createVerb) {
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
    return () => {
      observer.disconnect()
      document.body.removeAttribute('data-admin-collection')
    }
  }, [pathname])

  // /admin/globals/site-settings 默认落回第 1 个 Tab「基础信息」，支持 ?tab=images 等显式直达
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return
    if (pathname !== '/admin/globals/site-settings') return

    const params = new URLSearchParams(window.location.search)
    const tabParam = (params.get('tab') || '').trim().toLowerCase()
    if (tabParam === 'seo') {
      window.location.replace('/admin/seo')
      return
    }
    const TAB_LABEL_MAP: Record<string, string> = {
      basic: '基础信息',
      security: '注册与风控',
      announcement: '公告与导航',
      home: '首页推荐',
      images: '图片与导入',
      notify: '站内通知与发信',
    }
    const targetLabel = TAB_LABEL_MAP[tabParam] || '基础信息'
    let settled = false

    const trySelectTargetTab = () => {
      if (settled) return true
      const buttons = Array.from(
        document.querySelectorAll<HTMLButtonElement>('.tabs-field__tabs .tabs-field__tab-button'),
      )
      if (buttons.length === 0) return false
      const targetBtn =
        buttons.find((btn) => (btn.textContent || '').trim().includes(targetLabel)) || buttons[0]
      if (!targetBtn) return false
      settled = true
      if (!targetBtn.classList.contains('tabs-field__tab-button--active')) {
        window.requestAnimationFrame(() => {
          if (!targetBtn.classList.contains('tabs-field__tab-button--active')) {
            targetBtn.click()
          }
        })
      }
      return true
    }

    if (trySelectTargetTab()) return

    const observer = new MutationObserver(() => {
      if (trySelectTargetTab()) {
        observer.disconnect()
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    const timer = window.setTimeout(() => observer.disconnect(), 4000)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
    }
  }, [pathname])

  // 全局配置页（无元数据空 .doc-controls__meta）在 >= 768px 下将保存栏精准整合至页面头部右侧，并跟踪吸顶态
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return

    let resizeObserver: ResizeObserver | null = null
    let mutationObserver: MutationObserver | null = null
    let rafId = 0
    let observedHeader: HTMLElement | null = null
    let observedControlsWrap: HTMLElement | null = null

    const clearIntegration = (wrap: HTMLElement | null, controls: HTMLElement | null) => {
      if (wrap) {
        if (wrap.hasAttribute('data-dc-header-controls')) {
          wrap.removeAttribute('data-dc-header-controls')
        }
        wrap.style.removeProperty('--dc-header-controls-w')
        wrap.style.removeProperty('--dc-header-pull-up')
        wrap.style.removeProperty('--dc-header-main-gap')
      }
      if (controls) {
        controls.classList.remove('dc-controls--stuck')
      }
    }

    const syncLayout = () => {
      const wrap = document.querySelector<HTMLElement>('.template-default__wrap')
      const docHeader = wrap?.querySelector<HTMLElement>('.doc-header') || null
      const docControls =
        wrap?.querySelector<HTMLElement>('.collection-edit > .collection-edit__form > .doc-controls') ||
        null

      if (!wrap || !docHeader || !docControls) {
        clearIntegration(wrap, docControls)
        return
      }

      const metaList = docControls.querySelector<HTMLElement>('.doc-controls__meta')
      const metaIcons = docControls.querySelector<HTMLElement>('.doc-controls__meta-icons')
      const isEmptyMeta = (!metaList || metaList.children.length === 0) && !metaIcons

      if (!isEmptyMeta || window.innerWidth < 768) {
        clearIntegration(wrap, docControls)
        return
      }

      const headerRow = docHeader.querySelector<HTMLElement>('.doc-header__header')
      const controlsWrap = docControls.querySelector<HTMLElement>('.doc-controls__controls-wrapper')
      if (!headerRow || !controlsWrap) {
        clearIntegration(wrap, docControls)
        return
      }

      if (wrap.getAttribute('data-dc-header-controls') !== 'integrated') {
        wrap.setAttribute('data-dc-header-controls', 'integrated')
      }

      const controlsW = Math.max(64, Math.ceil(controlsWrap.getBoundingClientRect().width))
      const controlsH = Math.max(34, Math.ceil(docControls.getBoundingClientRect().height))
      const prevW = wrap.style.getPropertyValue('--dc-header-controls-w')
      if (prevW !== `${controlsW}px`) {
        wrap.style.setProperty('--dc-header-controls-w', `${controlsW}px`)
      }

      const headerRect = docHeader.getBoundingClientRect()
      const headerRowRect = headerRow.getBoundingClientRect()
      const headerRowCenterInHeader =
        headerRowRect.top - headerRect.top + headerRowRect.height / 2
      const controlsTopInHeader = Math.max(0, Math.round(headerRowCenterInHeader - controlsH / 2))
      const pullUp = Math.max(0, Math.round(headerRect.height - controlsTopInHeader))
      const mainGap = Math.max(0, pullUp - controlsH)

      if (wrap.style.getPropertyValue('--dc-header-pull-up') !== `${pullUp}px`) {
        wrap.style.setProperty('--dc-header-pull-up', `${pullUp}px`)
      }
      if (wrap.style.getPropertyValue('--dc-header-main-gap') !== `${mainGap}px`) {
        wrap.style.setProperty('--dc-header-main-gap', `${mainGap}px`)
      }

      docControls.classList.toggle('dc-controls--stuck', window.scrollY > 12)

      if (typeof ResizeObserver !== 'undefined') {
        if (observedHeader !== docHeader || observedControlsWrap !== controlsWrap) {
          resizeObserver?.disconnect()
          resizeObserver = new ResizeObserver(() => {
            if (rafId) window.cancelAnimationFrame(rafId)
            rafId = window.requestAnimationFrame(syncLayout)
          })
          resizeObserver.observe(docHeader)
          resizeObserver.observe(controlsWrap)
          observedHeader = docHeader
          observedControlsWrap = controlsWrap
        }
      }
    }

    const scheduleSync = () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(syncLayout)
    }

    const onScroll = () => {
      const wrap = document.querySelector<HTMLElement>('.template-default__wrap')
      if (wrap?.getAttribute('data-dc-header-controls') !== 'integrated') return
      const docControls = wrap.querySelector<HTMLElement>(
        '.collection-edit > .collection-edit__form > .doc-controls',
      )
      docControls?.classList.toggle('dc-controls--stuck', window.scrollY > 12)
    }

    syncLayout()
    window.addEventListener('resize', scheduleSync)
    window.addEventListener('scroll', onScroll, { passive: true })

    mutationObserver = new MutationObserver(scheduleSync)
    const rootWrap = document.querySelector('.template-default__wrap') || document.body
    mutationObserver.observe(rootWrap, { childList: true, subtree: true })

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', scheduleSync)
      window.removeEventListener('scroll', onScroll)
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
      const wrap = document.querySelector<HTMLElement>('.template-default__wrap')
      const docControls =
        wrap?.querySelector<HTMLElement>('.collection-edit > .collection-edit__form > .doc-controls') ||
        null
      clearIntegration(wrap, docControls)
    }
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
