'use client'

import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Expand, Loader2, Moon, RotateCcw, Sun, X, ZoomIn, ZoomOut } from 'lucide-react'
import Link from 'next/link'
import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'

import { lockBodyScroll } from '@/lib/scrollLock'

export type LightboxImageItem = {
  id: string
  stripThumbUrl?: string
  thumbUrl: string
  largeUrl: string
  originalUrl?: string
  alt: string
  caption: string | null
  width?: number | null
  height?: number | null
}

const BATCH_INITIAL_COUNT = 15
const BATCH_STEP_COUNT = 15

export type GalleryViewMode = 'stage' | 'stream' | 'grid'

export function GalleryLightbox({
  items,
  galleryId,
  breadcrumbSlot,
  backHref,
  backLabel,
}: {
  items: LightboxImageItem[]
  galleryId?: number | string
  breadcrumbSlot?: React.ReactNode
  backHref?: string
  backLabel?: string
}) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [restoredFromIndex, setRestoredFromIndex] = useState<number | null>(null)
  const [darkCanvas, setDarkCanvas] = useState(false)

  useEffect(() => {
    try {
      if (localStorage.getItem('dclili:gallery:dark') === '1') setDarkCanvas(true)
    } catch {
      // 忽略存储限制
    }
  }, [])

  const toggleDarkCanvas = () => {
    setDarkCanvas((prev) => {
      const next = !prev
      try {
        localStorage.setItem('dclili:gallery:dark', next ? '1' : '0')
      } catch {
        // 忽略存储限制
      }
      return next
    })
  }

  const [viewMode, setViewMode] = useState<GalleryViewMode>('stage')
  const [streamVisibleCount, setStreamVisibleCount] = useState(BATCH_INITIAL_COUNT)
  const [gridVisibleCount, setGridVisibleCount] = useState(BATCH_INITIAL_COUNT)
  const [fullscreenOpen, setFullscreenOpen] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const [stageLoading, setStageLoading] = useState(false)
  const [fsLoading, setFsLoading] = useState(false)
  const viewerTopRef = useRef<HTMLDivElement | null>(null)
  const streamTopRef = useRef<HTMLDivElement | null>(null)
  const touchStartX = useRef<number | null>(null)
  const touchStartY = useRef<number | null>(null)
  const filmstripRef = useRef<HTMLDivElement | null>(null)
  const hasMountedFilmstripRef = useRef(false)
  const hasInitialPreloadRef = useRef(false)
  const activeThumbRef = useRef<HTMLButtonElement | null>(null)
  const stageImgRef = useRef<HTMLImageElement | null>(null)
  const fsImgRef = useRef<HTMLImageElement | null>(null)
  const hydratedKeyRef = useRef<string | null>(null)
  const skipNextPersistRef = useRef(false)

  const storageKey =
    galleryId !== undefined && galleryId !== null ? `dclili:gallery:idx:${galleryId}` : null

  const safeIndex = items.length > 0 ? Math.min(currentIndex, items.length - 1) : 0
  const activeItem = items[safeIndex] ?? null

  // 切换图集时先按新图集重置或恢复页码与灯箱状态，避免旧图集状态残留
  useEffect(() => {
    hydratedKeyRef.current = storageKey
    skipNextPersistRef.current = true
    setFullscreenOpen(false)
    setZoomed(false)
    setStageLoading(false)
    setFsLoading(false)
    setStreamVisibleCount(BATCH_INITIAL_COUNT)
    setGridVisibleCount(BATCH_INITIAL_COUNT)
    if (!storageKey || items.length < 6) {
      setCurrentIndex(0)
      setRestoredFromIndex(null)
      return
    }
    try {
      const saved = Number(localStorage.getItem(storageKey) || '0')
      if (Number.isInteger(saved) && saved > 0 && saved < items.length) {
        setCurrentIndex(saved)
        setRestoredFromIndex(saved)
      } else {
        setCurrentIndex(0)
        setRestoredFromIndex(null)
      }
    } catch {
      setCurrentIndex(0)
      setRestoredFromIndex(null)
    }
  }, [storageKey, items.length])

  // 记录当前图集浏览页码
  useEffect(() => {
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false
      return
    }
    if (!storageKey || items.length < 6) return
    if (hydratedKeyRef.current !== storageKey) return
    try {
      if (safeIndex > 0) {
        localStorage.setItem(storageKey, String(safeIndex))
      } else {
        localStorage.removeItem(storageKey)
      }
    } catch {
      // 忽略存储限制
    }
  }, [storageKey, safeIndex, items.length])

  // 缓存秒开时立即关闭 loading
  useEffect(() => {
    if (stageImgRef.current?.complete && stageImgRef.current.naturalWidth > 0) {
      setStageLoading(false)
    }
  }, [safeIndex, viewMode, activeItem?.id])

  useEffect(() => {
    if (fullscreenOpen && fsImgRef.current?.complete && fsImgRef.current.naturalWidth > 0) {
      setFsLoading(false)
    }
  }, [safeIndex, fullscreenOpen, activeItem?.id, zoomed])

  const closeFullscreen = useCallback(() => {
    setFullscreenOpen(false)
    setZoomed(false)
    setFsLoading(false)
  }, [])

  const toggleFullscreenZoom = useCallback(() => {
    setZoomed((prev) => {
      const next = !prev
      if (
        next &&
        activeItem?.originalUrl &&
        activeItem.originalUrl !== activeItem.largeUrl
      ) {
        setFsLoading(true)
      }
      return next
    })
  }, [activeItem?.originalUrl, activeItem?.largeUrl])

  const selectIndex = useCallback(
    (nextIdx: number, inFullscreen = false) => {
      if (items.length === 0) return
      const normalized = ((nextIdx % items.length) + items.length) % items.length
      if (normalized !== safeIndex) {
        if (inFullscreen || fullscreenOpen) {
          setFsLoading(true)
        } else {
          setStageLoading(true)
        }
      }
      setRestoredFromIndex(null)
      setCurrentIndex(normalized)
      setZoomed(false)
    },
    [items.length, safeIndex, fullscreenOpen],
  )

  const showPrev = useCallback(() => {
    if (items.length <= 1) return
    selectIndex(safeIndex - 1)
  }, [items.length, safeIndex, selectIndex])

  const showNext = useCallback(() => {
    if (items.length <= 1) return
    selectIndex(safeIndex + 1)
  }, [items.length, safeIndex, selectIndex])

  const scrollToGalleryTop = useCallback(() => {
    const headerHeight =
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-height')) || 56
    const offset = Math.max(64, headerHeight + 8)
    const topEl = viewerTopRef.current ?? streamTopRef.current
    const targetTop = topEl
      ? Math.max(0, topEl.getBoundingClientRect().top + window.scrollY - offset)
      : 0
    window.scrollTo({ top: targetTop, behavior: 'instant' as ScrollBehavior })
  }, [])

  const collapseVisibleItems = useCallback(
    (mode: 'stream' | 'grid') => {
      flushSync(() => {
        if (mode === 'stream') {
          setStreamVisibleCount(BATCH_INITIAL_COUNT)
        } else {
          setGridVisibleCount(BATCH_INITIAL_COUNT)
        }
      })
      scrollToGalleryTop()
      window.requestAnimationFrame(() => {
        scrollToGalleryTop()
      })
    },
    [scrollToGalleryTop],
  )

  const switchBackToStage = useCallback(
    (visibleCount: number) => {
      if (items.length === 0) return
      const targetIdx = Math.max(0, Math.min(visibleCount - 1, items.length - 1))
      setRestoredFromIndex(null)
      setZoomed(false)
      setStageLoading(false)
      setCurrentIndex(targetIdx)
      setViewMode('stage')
      window.requestAnimationFrame(() => {
        const headerHeight =
          parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-height')) || 56
        const topEl = viewerTopRef.current
        const targetTop = topEl
          ? Math.max(0, topEl.getBoundingClientRect().top + window.scrollY - headerHeight - 12)
          : 0
        window.scrollTo({ top: targetTop, behavior: 'instant' as ScrollBehavior })
      })
    },
    [items.length],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return
      }
      if (e.key === 'Escape' && fullscreenOpen) {
        closeFullscreen()
        return
      }
      if (!fullscreenOpen && document.querySelector('[role="dialog"]')) {
        return
      }
      if (viewMode === 'stage' || fullscreenOpen) {
        if (e.key === 'ArrowLeft') {
          if (fullscreenOpen) e.preventDefault()
          showPrev()
        }
        if (e.key === 'ArrowRight') {
          if (fullscreenOpen) e.preventDefault()
          showNext()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeFullscreen, fullscreenOpen, showNext, showPrev, viewMode])

  useEffect(() => {
    if (!fullscreenOpen) return
    return lockBodyScroll()
  }, [fullscreenOpen])

  // 胶片条自动居中当前缩略图（仅计算并设置容器自身 scrollLeft，严禁调用 scrollIntoView 带动整页滚动）
  useEffect(() => {
    if (viewMode !== 'stage') {
      hasMountedFilmstripRef.current = false
      return
    }
    if (!hasMountedFilmstripRef.current) {
      hasMountedFilmstripRef.current = true
      if (safeIndex === 0) return
    }
    const container = filmstripRef.current
    const thumb = activeThumbRef.current
    if (!container || !thumb) return
    const containerRect = container.getBoundingClientRect()
    const thumbRect = thumb.getBoundingClientRect()
    const targetLeft =
      container.scrollLeft +
      (thumbRect.left - containerRect.left) -
      (container.clientWidth - thumbRect.width) / 2
    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth)
    container.scrollLeft = Math.min(maxScrollLeft, Math.max(0, targetLeft))
  }, [safeIndex, viewMode])

  // 静默预加载相邻大图
  useEffect(() => {
    if (items.length <= 1 || (viewMode !== 'stage' && !fullscreenOpen)) return
    const navConn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (navConn?.saveData || navConn?.effectiveType === '2g' || navConn?.effectiveType === 'slow-2g') return
    const nextItem = items[(safeIndex + 1) % items.length]
    const shouldPreloadPrev = safeIndex > 0 || fullscreenOpen
    const prevItem = shouldPreloadPrev ? items[(safeIndex - 1 + items.length) % items.length] : null
    const preferThumb =
      typeof window !== 'undefined' &&
      window.innerWidth * (window.devicePixelRatio || 1) <= 720
    const pickPreloadUrl = (item: LightboxImageItem | null | undefined) =>
      item ? (preferThumb ? item.thumbUrl || item.largeUrl : item.largeUrl || item.thumbUrl) : ''
    const urls = new Set<string>()
    const nextUrl = pickPreloadUrl(nextItem)
    const prevUrl = pickPreloadUrl(prevItem)
    if (nextUrl) urls.add(nextUrl)
    if (prevUrl) urls.add(prevUrl)
    if (urls.size === 0) return

    const delayMs = hasInitialPreloadRef.current ? 120 : 600
    const timer = window.setTimeout(() => {
      hasInitialPreloadRef.current = true
      urls.forEach((url) => {
        const img = new window.Image()
        img.decoding = 'async'
        img.src = url
      })
    }, delayMs)
    return () => window.clearTimeout(timer)
  }, [items, safeIndex, viewMode, fullscreenOpen])

  if (items.length === 0) return null

  const counterText = `${String(safeIndex + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`
  const progressPercent = items.length > 0 ? ((safeIndex + 1) / items.length) * 100 : 100

  return (
    <div ref={viewerTopRef} className="space-y-3">
      {/* 极简一体化顶栏：PC 端左侧面包屑与右侧「单张 | 连看 | 缩略图」同一行左右对齐，省出垂直高度 */}
      <div
        data-testid="gallery-top-bar"
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {breadcrumbSlot ? (
            breadcrumbSlot
          ) : backHref && backLabel ? (
            <Link
              prefetch={false}
              href={backHref}
              className="inline-flex h-8 items-center gap-1.5 rounded-full pr-2 text-[13px] font-medium transition-colors hover:text-[var(--text)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{backLabel}</span>
            </Link>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {/* 柔和浮起三模式分段切换器：单张 | 连看 | 缩略图（PC 与手机统一展示全部 3 个模式） */}
          <div
            data-testid="gallery-mode-switcher"
            className="inline-flex items-center rounded-full border p-[2px]"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
            }}
            role="group"
            aria-label="看图模式切换"
          >
            <button
              type="button"
              data-gallery-mode="stage"
              aria-pressed={viewMode === 'stage'}
              onClick={() => setViewMode('stage')}
              className={`h-7 rounded-full px-2.5 text-[12px] font-medium transition-all ${
                viewMode === 'stage' ? 'shadow-xs' : 'hover:text-[var(--text)]'
              }`}
              style={
                viewMode === 'stage'
                  ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                  : { color: 'var(--text-muted)' }
              }
            >
              单张
            </button>
            <button
              type="button"
              data-gallery-mode="stream"
              aria-pressed={viewMode === 'stream'}
              onClick={() => {
                setStreamVisibleCount(BATCH_INITIAL_COUNT)
                setViewMode('stream')
              }}
              className={`h-7 rounded-full px-2.5 text-[12px] font-medium transition-all ${
                viewMode === 'stream' ? 'shadow-xs' : 'hover:text-[var(--text)]'
              }`}
              style={
                viewMode === 'stream'
                  ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                  : { color: 'var(--text-muted)' }
              }
            >
              连看
            </button>
            <button
              type="button"
              data-gallery-mode="grid"
              aria-pressed={viewMode === 'grid'}
              onClick={() => {
                setGridVisibleCount(BATCH_INITIAL_COUNT)
                setViewMode('grid')
              }}
              className={`h-7 rounded-full px-2.5 text-[12px] font-medium transition-all ${
                viewMode === 'grid' ? 'shadow-xs' : 'hover:text-[var(--text)]'
              }`}
              style={
                viewMode === 'grid'
                  ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                  : { color: 'var(--text-muted)' }
              }
            >
              缩略图
            </button>
          </div>

          {/* 暗室画布开关 */}
          <button
            type="button"
            aria-pressed={darkCanvas}
            onClick={toggleDarkCanvas}
            aria-label={darkCanvas ? '切换浅色画布' : '开启暗室画布'}
            title={darkCanvas ? '浅色画布' : '暗室画布'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors"
            style={
              darkCanvas
                ? {
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--text)',
                    color: 'var(--text)',
                  }
                : {
                    backgroundColor: 'transparent',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }
            }
          >
            {darkCanvas ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          {/* 全屏灯箱入口（桌面端显示，移动端展台右下角也有一键放大） */}
          <button
            type="button"
            onClick={() => {
              setFsLoading(false)
              setFullscreenOpen(true)
            }}
            aria-label="进入全屏灯箱"
            title="全屏浏览"
            className="hidden h-8 w-8 items-center justify-center rounded-full border transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] sm:inline-flex"
            style={{
              backgroundColor: 'transparent',
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
            }}
          >
            <Expand className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 模式一：沉浸式画廊展台（移动端全宽出血，桌面端优雅圆角框 + 悬停显现控制） */}
      {viewMode === 'stage' && activeItem ? (
        <div className="space-y-2.5">
          <div className="-mx-2.5 sm:mx-0">
            <div
              className="group/stage relative flex min-h-[320px] items-center justify-center overflow-hidden touch-pan-y transition-colors sm:min-h-[560px] sm:rounded-[14px] sm:px-12 sm:py-5"
              style={
                darkCanvas
                  ? { backgroundColor: '#0e0e0e' }
                  : { backgroundColor: 'var(--surface-subtle)' }
              }
              onTouchStart={(e) => {
                touchStartX.current = e.touches[0]?.clientX ?? null
                touchStartY.current = e.touches[0]?.clientY ?? null
              }}
              onTouchEnd={(e) => {
                if (touchStartX.current === null || touchStartY.current === null) return
                const deltaX = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current
                const deltaY = (e.changedTouches[0]?.clientY ?? 0) - touchStartY.current
                touchStartX.current = null
                touchStartY.current = null
                if (Math.abs(deltaX) > 48 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
                  if (deltaX > 0) showPrev()
                  else showNext()
                }
              }}
            >
              {/* 左上角克制毛玻璃页码胶囊 */}
              <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-1.5">
                <span
                  data-testid="gallery-stage-counter"
                  className="glass-floating-dark tabular-nums inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-medium tracking-[0.08em]"
                >
                  {counterText}
                </span>
                {restoredFromIndex !== null && restoredFromIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => selectIndex(0)}
                    className="glass-floating-dark pointer-events-auto inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>回首张</span>
                  </button>
                )}
              </div>

              {/* 右下角轻盈全屏放大按钮 */}
              <button
                type="button"
                onClick={() => {
                  setFsLoading(false)
                  setFullscreenOpen(true)
                }}
                aria-label="全屏查看大图"
                title="全屏浏览"
                className="glass-floating-dark absolute bottom-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full transition-all hover:bg-black/80 sm:opacity-0 sm:group-hover/stage:opacity-100 focus-visible:opacity-100"
              >
                <Expand className="h-3.5 w-3.5" />
              </button>

              {/* 轻透毛玻璃左右翻页按钮（桌面悬停显现，移动端半透不遮挡主体） */}
              {items.length > 1 && (
                <button
                  type="button"
                  onClick={showPrev}
                  aria-label="上一张"
                  className="absolute left-2.5 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/28 text-white/95 backdrop-blur-md transition-all hover:bg-black/55 focus-visible:opacity-100 sm:left-4 sm:h-10 sm:w-10 sm:opacity-0 sm:group-hover/stage:opacity-100"
                >
                  <ChevronLeft className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.8} />
                </button>
              )}

              {stageLoading && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center"
                >
                  <Loader2
                    className="h-6 w-6 animate-spin"
                    style={{ color: darkCanvas ? '#a3a3a3' : 'var(--text-muted)' }}
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setFsLoading(false)
                  setFullscreenOpen(true)
                }}
                className="group relative block max-w-full cursor-zoom-in"
                aria-label={`全屏查看大图 ${safeIndex + 1} / ${items.length}`}
              >
                <img
                  ref={stageImgRef}
                  key={activeItem.id}
                  src={activeItem.largeUrl}
                  srcSet={
                    activeItem.thumbUrl && activeItem.thumbUrl !== activeItem.largeUrl
                      ? `${activeItem.thumbUrl} 720w, ${activeItem.largeUrl} 1440w`
                      : undefined
                  }
                  sizes="(max-width: 1024px) 100vw, 900px"
                  width={activeItem.width ?? undefined}
                  height={activeItem.height ?? undefined}
                  alt={activeItem.alt}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  onLoad={() => setStageLoading(false)}
                  onError={() => setStageLoading(false)}
                  className={`mx-auto block h-auto max-h-[560px] w-auto max-w-full object-contain select-none transition-opacity duration-200 sm:max-h-[74svh] sm:rounded-[8px] ${
                    stageLoading ? 'opacity-65' : 'opacity-100'
                  }`}
                />
              </button>

              {items.length > 1 && (
                <button
                  type="button"
                  onClick={showNext}
                  aria-label="下一张"
                  className="absolute right-2.5 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/28 text-white/95 backdrop-blur-md transition-all hover:bg-black/55 focus-visible:opacity-100 sm:right-4 sm:h-10 sm:w-10 sm:opacity-0 sm:group-hover/stage:opacity-100"
                >
                  <ChevronRight className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.8} />
                </button>
              )}
            </div>

            {/* 极细浏览进度发丝线 */}
            {items.length > 1 && (
              <div
                className="h-[2px] w-full overflow-hidden sm:mt-2 sm:rounded-full"
                style={{ backgroundColor: 'var(--border)' }}
                aria-hidden="true"
              >
                <div
                  className="h-full transition-[width] duration-300 ease-out"
                  style={{
                    width: `${progressPercent}%`,
                    backgroundColor: 'var(--text)',
                  }}
                />
              </div>
            )}
          </div>

          {activeItem.caption && (
            <p className="text-center text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {activeItem.caption}
            </p>
          )}

          {/* 精修底部缩略图胶片条（充足上下留白，选中态高对比框绝不裁切） */}
          {items.length > 1 && (
            <div
              ref={filmstripRef}
              data-testid="gallery-filmstrip"
              className="flex items-center gap-2 overflow-x-auto overscroll-x-contain px-1 py-2 scroll-hint-x"
              aria-label="图集缩略图切换"
            >
              {items.map((item, idx) => {
                const isSelected = idx === safeIndex
                return (
                  <button
                    key={item.id}
                    ref={isSelected ? activeThumbRef : null}
                    type="button"
                    onClick={() => selectIndex(idx, false)}
                    aria-label={`切换到第 ${idx + 1} 张`}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`relative shrink-0 overflow-hidden rounded-[7px] transition-all duration-150 ${
                      isSelected
                        ? 'opacity-100 ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--bg)]'
                        : 'opacity-45 hover:opacity-80'
                    }`}
                  >
                    <img
                      src={item.stripThumbUrl || item.thumbUrl}
                      alt={item.alt}
                      width={48}
                      height={64}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                      className="block h-[60px] w-[45px] object-cover object-top sm:h-[66px] sm:w-[49px]"
                    />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      ) : viewMode === 'stream' ? (
        /* 模式二：连看（竖向单列连续滚动浏览：PC 限宽居中、手机满宽，每次默认 15 张） */
        <div ref={streamTopRef} className="space-y-4">
          {(() => {
            const shownCount = Math.min(streamVisibleCount, items.length)
            const visibleStreamItems = items.slice(0, shownCount)
            const remaining = Math.max(0, items.length - shownCount)
            const streamProgress = items.length > 0 ? (shownCount / items.length) * 100 : 100

            return (
              <>
                <div
                  data-testid="gallery-stream-list"
                  className={`-mx-2.5 flex flex-col gap-2 transition-colors sm:mx-auto sm:max-w-[780px] sm:gap-3.5 ${
                    darkCanvas ? 'p-1.5 sm:rounded-[14px] sm:p-4' : ''
                  }`}
                  style={darkCanvas ? { backgroundColor: '#0e0e0e' } : undefined}
                >
                  {visibleStreamItems.map((item, idx) => (
                    <figure key={item.id} data-testid="gallery-stream-item" className="group">
                      <button
                        type="button"
                        onClick={() => {
                          setRestoredFromIndex(null)
                          setCurrentIndex(idx)
                          setFsLoading(false)
                          setFullscreenOpen(true)
                        }}
                        className="relative block w-full cursor-zoom-in overflow-hidden text-left sm:rounded-[10px]"
                        style={{ backgroundColor: darkCanvas ? '#1a1a1a' : 'var(--surface-muted)' }}
                        aria-label={`查看大图 ${idx + 1} / ${items.length}`}
                      >
                        <img
                          src={item.largeUrl || item.thumbUrl}
                          srcSet={
                            item.thumbUrl && item.largeUrl && item.thumbUrl !== item.largeUrl
                              ? `${item.thumbUrl} 720w, ${item.largeUrl} 1440w`
                              : undefined
                          }
                          sizes="(max-width: 780px) 100vw, 780px"
                          alt={item.alt}
                          width={item.width ?? undefined}
                          height={item.height ?? undefined}
                          loading={idx < 4 ? 'eager' : 'lazy'}
                          decoding="async"
                          className="block h-auto w-full object-contain"
                          style={
                            item.width && item.height
                              ? { aspectRatio: `${item.width} / ${item.height}` }
                              : undefined
                          }
                        />
                        <span className="glass-floating-dark tabular-nums pointer-events-none absolute left-2.5 top-2.5 rounded-full px-2 py-0.5 text-[10px] font-medium opacity-85 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                          {String(idx + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
                        </span>
                        <span className="glass-floating-dark pointer-events-none absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100">
                          <Expand className="h-3.5 w-3.5" />
                        </span>
                      </button>
                      {item.caption && (
                        <figcaption
                          className="mt-1.5 px-2.5 text-xs leading-relaxed sm:px-0"
                          style={{ color: darkCanvas ? '#b3b3b3' : 'var(--text-secondary)' }}
                        >
                          {item.caption}
                        </figcaption>
                      )}
                    </figure>
                  ))}
                </div>

                {items.length > BATCH_INITIAL_COUNT && (
                  <div
                    data-testid="gallery-footer-controls"
                    className="space-y-3 rounded-[14px] border px-3.5 py-4 text-center sm:px-4"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="mx-auto max-w-xs space-y-1.5">
                      <p className="tabular-nums text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        已加载 {shownCount} / {items.length} 张
                      </p>
                      <div
                        className="h-[3px] w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--border-strong)' }}
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full transition-[width] duration-300 ease-out"
                          style={{
                            width: `${streamProgress}%`,
                            backgroundColor: 'var(--text)',
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                      {remaining > 0 ? (
                        <>
                          <button
                            type="button"
                            data-testid="gallery-load-more"
                            onClick={() => setStreamVisibleCount((c) => Math.min(items.length, c + BATCH_STEP_COUNT))}
                            className="btn-primary h-8.5 whitespace-nowrap rounded-full px-3.5 text-[12px] font-medium sm:h-9 sm:px-4 sm:text-[12.5px]"
                          >
                            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                            <span>加载更多</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setStreamVisibleCount(items.length)}
                            className="btn-outline h-8.5 whitespace-nowrap rounded-full px-3 text-[12px] font-medium sm:h-9 sm:px-3.5"
                          >
                            <span className="tabular-nums">加载剩余 {remaining} 张</span>
                          </button>
                        </>
                      ) : null}

                      {shownCount > BATCH_INITIAL_COUNT && (
                        <button
                          type="button"
                          data-testid="gallery-collapse"
                          onClick={() => collapseVisibleItems('stream')}
                          className="btn-outline h-8.5 whitespace-nowrap rounded-full px-3 text-[12px] font-medium sm:h-9 sm:px-3.5"
                        >
                          <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                          <span>收起</span>
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid="gallery-switch-to-stage-bottom"
                        onClick={() => switchBackToStage(shownCount)}
                        className="btn-ghost h-8.5 whitespace-nowrap rounded-full px-3 text-[12px] sm:h-9"
                      >
                        <span>单张浏览</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          })()}
        </div>
      ) : (
        /* 模式三：缩略图网格一览（PC 3 列、手机 3 列，每次默认 15 张满 5 行不缺角） */
        <div ref={streamTopRef} className="space-y-4">
          {(() => {
            const shownCount = Math.min(gridVisibleCount, items.length)
            const visibleGridItems = items.slice(0, shownCount)
            const remaining = Math.max(0, items.length - shownCount)
            const gridProgress = items.length > 0 ? (shownCount / items.length) * 100 : 100

            return (
              <>
                <div
                  data-testid="gallery-grid-list"
                  className={`grid grid-cols-3 gap-1.5 transition-colors sm:gap-2.5 ${
                    darkCanvas ? 'rounded-[12px] p-1.5 sm:rounded-[14px] sm:p-3' : ''
                  }`}
                  style={darkCanvas ? { backgroundColor: '#0e0e0e' } : undefined}
                >
                  {visibleGridItems.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid="gallery-grid-item"
                      onClick={() => {
                        setRestoredFromIndex(null)
                        setCurrentIndex(idx)
                        setFsLoading(false)
                        setFullscreenOpen(true)
                      }}
                      className="group relative aspect-[3/4] w-full cursor-zoom-in overflow-hidden rounded-[8px] text-left sm:rounded-[10px]"
                      style={{ backgroundColor: darkCanvas ? '#1a1a1a' : 'var(--surface-muted)' }}
                      aria-label={`查看大图 ${idx + 1} / ${items.length}`}
                    >
                      <img
                        src={item.thumbUrl || item.largeUrl}
                        srcSet={
                          item.stripThumbUrl && item.thumbUrl && item.stripThumbUrl !== item.thumbUrl
                            ? `${item.stripThumbUrl} 360w, ${item.thumbUrl} 720w`
                            : undefined
                        }
                        sizes="(max-width: 640px) 33vw, 280px"
                        alt={item.alt}
                        loading={idx < 6 ? 'eager' : 'lazy'}
                        decoding="async"
                        className="media-zoom block h-full w-full object-cover object-top"
                      />
                      <span className="glass-floating-dark tabular-nums pointer-events-none absolute left-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium opacity-85 transition-opacity sm:left-2 sm:top-2 sm:px-2 sm:opacity-0 sm:group-hover:opacity-100">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="glass-floating-dark pointer-events-none absolute right-2 top-2 hidden h-7 w-7 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100 sm:flex">
                        <Expand className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  ))}
                </div>

                {items.length > BATCH_INITIAL_COUNT && (
                  <div
                    data-testid="gallery-footer-controls"
                    className="space-y-3 rounded-[14px] border px-3.5 py-4 text-center sm:px-4"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="mx-auto max-w-xs space-y-1.5">
                      <p className="tabular-nums text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        已加载 {shownCount} / {items.length} 张
                      </p>
                      <div
                        className="h-[3px] w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--border-strong)' }}
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full transition-[width] duration-300 ease-out"
                          style={{
                            width: `${gridProgress}%`,
                            backgroundColor: 'var(--text)',
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                      {remaining > 0 ? (
                        <>
                          <button
                            type="button"
                            data-testid="gallery-load-more"
                            onClick={() => setGridVisibleCount((c) => Math.min(items.length, c + BATCH_STEP_COUNT))}
                            className="btn-primary h-8.5 whitespace-nowrap rounded-full px-3.5 text-[12px] font-medium sm:h-9 sm:px-4 sm:text-[12.5px]"
                          >
                            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                            <span>加载更多</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setGridVisibleCount(items.length)}
                            className="btn-outline h-8.5 whitespace-nowrap rounded-full px-3 text-[12px] font-medium sm:h-9 sm:px-3.5"
                          >
                            <span className="tabular-nums">加载剩余 {remaining} 张</span>
                          </button>
                        </>
                      ) : null}

                      {shownCount > BATCH_INITIAL_COUNT && (
                        <button
                          type="button"
                          data-testid="gallery-collapse"
                          onClick={() => collapseVisibleItems('grid')}
                          className="btn-outline h-8.5 whitespace-nowrap rounded-full px-3 text-[12px] font-medium sm:h-9 sm:px-3.5"
                        >
                          <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                          <span>收起</span>
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid="gallery-switch-to-stage-bottom"
                        onClick={() => switchBackToStage(shownCount)}
                        className="btn-ghost h-8.5 whitespace-nowrap rounded-full px-3 text-[12px] sm:h-9"
                      >
                        <span>单张浏览</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          })()}
        </div>
      )}

      {/* 纯净暗室全屏灯箱 */}
      {fullscreenOpen && activeItem && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="图集全屏预览"
          className="animate-fade-in overscroll-contain fixed inset-0 z-50 flex flex-col bg-[#050505]/[0.98] text-white backdrop-blur-md"
          style={{ overscrollBehavior: 'contain' }}
          onTouchStart={(e) => {
            if (zoomed) {
              touchStartX.current = null
              touchStartY.current = null
              return
            }
            touchStartX.current = e.touches[0]?.clientX ?? null
            touchStartY.current = e.touches[0]?.clientY ?? null
          }}
          onTouchEnd={(e) => {
            if (zoomed || touchStartX.current === null || touchStartY.current === null) return
            const deltaX = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current
            const deltaY = (e.changedTouches[0]?.clientY ?? 0) - touchStartY.current
            touchStartX.current = null
            touchStartY.current = null
            if (Math.abs(deltaX) > 48 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
              if (deltaX > 0) showPrev()
              else showNext()
            }
          }}
        >
          <div className="flex items-center justify-between px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6">
            <div className="flex items-center gap-3">
              <span className="tabular-nums rounded-full bg-white/10 px-3 py-1 text-xs font-medium tracking-[0.14em] text-white/90">
                {counterText}
              </span>
              <span className="hidden text-[11px] text-white/45 md:inline">
                ← / → 切换 · 点击图片缩放 · ESC 退出
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={zoomed}
                onClick={toggleFullscreenZoom}
                aria-label={zoomed ? '还原尺寸' : '放大查看细节'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
              >
                {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={closeFullscreen}
                aria-label="关闭灯箱"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div
            className={`relative flex flex-1 overflow-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-16 ${
              zoomed ? 'items-start justify-start' : 'items-center justify-center'
            }`}
            onClick={(e) => {
              if (e.target === e.currentTarget) closeFullscreen()
            }}
          >
            {items.length > 1 && (
              <button
                type="button"
                onClick={showPrev}
                aria-label="上一张"
                className="fixed left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md transition-colors hover:bg-white/20 sm:left-6"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}

            {fsLoading && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <Loader2 className="h-7 w-7 animate-spin text-white/60" />
              </div>
            )}

            <img
              ref={fsImgRef}
              key={`fs-${activeItem.id}`}
              src={zoomed && activeItem.originalUrl ? activeItem.originalUrl : activeItem.largeUrl}
              alt={activeItem.alt}
              width={activeItem.width ?? undefined}
              height={activeItem.height ?? undefined}
              loading="eager"
              decoding="async"
              onLoad={() => setFsLoading(false)}
              onError={() => setFsLoading(false)}
              onClick={toggleFullscreenZoom}
              className={`select-none rounded-[4px] object-contain transition-opacity duration-200 ${
                fsLoading ? 'opacity-60' : 'opacity-100'
              } ${
                zoomed
                  ? 'm-auto h-auto w-auto max-h-none max-w-none cursor-zoom-out'
                  : 'h-auto w-auto max-h-[82svh] max-w-full cursor-zoom-in'
              }`}
            />

            {items.length > 1 && (
              <button
                type="button"
                onClick={showNext}
                aria-label="下一张"
                className="fixed right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md transition-colors hover:bg-white/20 sm:right-6"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>

          {activeItem.caption && (
            <div className="border-t border-white/10 bg-black/60 px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 text-center text-xs text-white/75">
              {activeItem.caption}
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}
