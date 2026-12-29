'use client'

import { Aperture, ChevronLeft, ChevronRight, Expand, Loader2, Moon, RotateCcw, Sun, ZoomIn, ZoomOut, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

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

export function GalleryLightbox({
  items,
  galleryId,
}: {
  items: LightboxImageItem[]
  galleryId?: number | string
}) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [restoredFromIndex, setRestoredFromIndex] = useState<number | null>(null)
  const [darkCanvas, setDarkCanvas] = useState(false)
  const [hdStream, setHdStream] = useState(false)

  useEffect(() => {
    try {
      if (localStorage.getItem('dclili:gallery:dark') === '1') setDarkCanvas(true)
      if (localStorage.getItem('dclili:gallery:hd') === '1') setHdStream(true)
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

  const toggleHdStream = () => {
    setHdStream((prev) => {
      const next = !prev
      try {
        localStorage.setItem('dclili:gallery:hd', next ? '1' : '0')
      } catch {
        // 忽略存储限制
      }
      return next
    })
  }
  const [viewMode, setViewMode] = useState<'stage' | 'stream'>('stage')
  const [fullscreenOpen, setFullscreenOpen] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const [stageLoading, setStageLoading] = useState(false)
  const [fsLoading, setFsLoading] = useState(false)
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

  // 记录当前图集浏览页码（跳过刚恢复/切换时的当次提交，防止旧索引覆盖已保存进度）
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

  // 若图片已在浏览器缓存中秒开（complete），立刻结束 loading，避免转圈卡死
  useEffect(() => {
    if (stageImgRef.current?.complete && stageImgRef.current.naturalWidth > 0) {
      setStageLoading(false)
    }
  }, [safeIndex, viewMode, activeItem?.id])

  useEffect(() => {
    if (fullscreenOpen && fsImgRef.current?.complete && fsImgRef.current.naturalWidth > 0) {
      setFsLoading(false)
    }
  }, [safeIndex, fullscreenOpen, activeItem?.id, hdStream, zoomed])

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
        !hdStream &&
        activeItem?.originalUrl &&
        activeItem.originalUrl !== activeItem.largeUrl
      ) {
        setFsLoading(true)
      }
      return next
    })
  }, [hdStream, activeItem?.originalUrl, activeItem?.largeUrl])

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

  // 胶片条自动平滑滚动到当前选中缩略图（仅横向滚动容器，避免首屏挂载或切换时触发页面纵向跳动）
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
    const targetLeft = thumb.offsetLeft - (container.clientWidth - thumb.clientWidth) / 2
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    })
  }, [safeIndex, viewMode])

  // 横滑展台与全屏灯箱模式下静默预加载相邻高清大图；首屏首次挂载延后 600ms 且不预载回绕尾图，避免与首图 LCP 抢带宽（省流量/极慢网络自动跳过）
  useEffect(() => {
    if (items.length <= 1 || (viewMode !== 'stage' && !fullscreenOpen)) return
    const navConn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (navConn?.saveData || navConn?.effectiveType === '2g' || navConn?.effectiveType === 'slow-2g') return
    const nextItem = items[(safeIndex + 1) % items.length]
    const shouldPreloadPrev = safeIndex > 0 || fullscreenOpen
    const prevItem = shouldPreloadPrev ? items[(safeIndex - 1 + items.length) % items.length] : null
    const preferThumb =
      !hdStream &&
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
  }, [items, safeIndex, viewMode, fullscreenOpen, hdStream])

  if (items.length === 0) return null

  const counterText = `${String(safeIndex + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`

  return (
    <div className="space-y-3">
      {/* 极简单行画廊工具栏（页码 + 模式 + 图标工具全部浓缩在一行） */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="tabular-nums text-[12px] font-medium tracking-[0.1em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {counterText}
          </span>

          {restoredFromIndex !== null && restoredFromIndex > 0 && (
            <button
              type="button"
              onClick={() => selectIndex(0)}
              className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>回第1张</span>
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div
            className="inline-flex rounded-full p-0.5"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
            role="group"
            aria-label="看图模式切换"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'stage'}
              onClick={() => setViewMode('stage')}
              className="h-7 rounded-full px-2.5 text-[12px] font-medium transition-colors"
              style={
                viewMode === 'stage'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                  : { color: 'var(--text-secondary)' }
              }
            >
              横滑
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'stream'}
              onClick={() => setViewMode('stream')}
              className="h-7 rounded-full px-2.5 text-[12px] font-medium transition-colors"
              style={
                viewMode === 'stream'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                  : { color: 'var(--text-secondary)' }
              }
            >
              连看
            </button>
          </div>

          <button
            type="button"
            aria-pressed={darkCanvas}
            onClick={toggleDarkCanvas}
            aria-label={darkCanvas ? '切换浅色画布' : '开启护眼暗色画布'}
            title={darkCanvas ? '浅色画布' : '护眼暗色'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors sm:w-auto sm:gap-1 sm:px-2.5"
            style={
              darkCanvas
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                : { backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }
            }
          >
            {darkCanvas ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span className="hidden text-[12px] font-medium sm:inline">{darkCanvas ? '浅色' : '暗室'}</span>
          </button>

          <button
            type="button"
            aria-pressed={hdStream}
            onClick={toggleHdStream}
            aria-label={hdStream ? '切换流畅预览画质' : '开启高清大图模式'}
            title={hdStream ? '原图高清' : '流畅画质'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors sm:w-auto sm:gap-1 sm:px-2.5"
            style={
              hdStream
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                : { backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }
            }
          >
            <Aperture className="h-3.5 w-3.5" />
            <span className="hidden text-[12px] font-medium sm:inline">{hdStream ? '原图' : '高清'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFsLoading(false)
              setFullscreenOpen(true)
            }}
            aria-label="进入全屏灯箱"
            title="全屏浏览"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:text-[var(--text)] sm:w-auto sm:gap-1 sm:px-2.5"
            style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
          >
            <Expand className="h-3.5 w-3.5" />
            <span className="hidden text-[12px] font-medium sm:inline">全屏</span>
          </button>
        </div>
      </div>

      {/* 模式一：静态视口高度展台（彻底消除 iOS 上下滚动因 dvh 变化导致的画面伸缩变形） */}
      {viewMode === 'stage' && activeItem ? (
        <div className="space-y-2.5">
          <div
            className="relative flex min-h-[280px] items-center justify-center overflow-hidden rounded-[10px] touch-pan-y transition-colors sm:min-h-[540px] sm:px-10 sm:py-5"
            style={
              darkCanvas
                ? { backgroundColor: '#111111' }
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
            {items.length > 1 && (
              <button
                type="button"
                onClick={showPrev}
                aria-label="上一张"
                className={`absolute left-2 z-10 flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:left-4 ${darkCanvas ? 'glass-floating-dark hover:bg-white/20' : 'glass-panel text-[var(--text)] hover:bg-[var(--surface)]'}`}
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={1.8} />
              </button>
            )}

            {stageLoading && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center"
              >
                <Loader2 className="h-6 w-6 animate-spin" style={{ color: darkCanvas ? '#a3a3a3' : 'var(--text-muted)' }} />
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
                src={hdStream && activeItem.originalUrl ? activeItem.originalUrl : activeItem.largeUrl}
                srcSet={
                  !hdStream && activeItem.thumbUrl && activeItem.thumbUrl !== activeItem.largeUrl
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
                className={`mx-auto block h-auto max-h-[540px] w-auto max-w-full rounded-[8px] object-contain select-none transition-opacity duration-200 sm:max-h-[74svh] ${
                  stageLoading ? 'opacity-65' : 'opacity-100'
                }`}
              />
            </button>

            {items.length > 1 && (
              <button
                type="button"
                onClick={showNext}
                aria-label="下一张"
                className={`absolute right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:right-4 ${darkCanvas ? 'glass-floating-dark hover:bg-white/20' : 'glass-panel text-[var(--text)] hover:bg-[var(--surface)]'}`}
              >
                <ChevronRight className="h-5 w-5" strokeWidth={1.8} />
              </button>
            )}
          </div>

          {activeItem.caption && (
            <p className="text-center text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {activeItem.caption}
            </p>
          )}

          {/* 底部横向缩略图胶片条（Filmstrip） */}
          {items.length > 1 && (
            <div
              ref={filmstripRef}
              className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain py-1 no-scrollbar"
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
                    className="group relative shrink-0 overflow-hidden rounded-[6px] transition-opacity"
                    style={{
                      outline: isSelected ? '2px solid var(--text)' : '1px solid var(--border)',
                      outlineOffset: isSelected ? '1px' : '0px',
                      opacity: isSelected ? 1 : 0.55,
                    }}
                  >
                    <img
                      src={item.stripThumbUrl || item.thumbUrl}
                      alt={item.alt}
                      width={52}
                      height={68}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                      className="h-14 w-11 object-cover object-top sm:h-16 sm:w-12"
                    />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        /* 模式二：规整无变形连看流（移动端单列满屏大图，桌面端 2~3 列） */
        <div
          className={`grid grid-cols-1 gap-2 transition-colors sm:grid-cols-2 sm:gap-3 lg:grid-cols-3 ${
            darkCanvas ? 'rounded-[10px] p-2 sm:p-3' : ''
          }`}
          style={darkCanvas ? { backgroundColor: '#111111' } : undefined}
        >
          {items.map((item, idx) => (
            <figure
              key={item.id}
              className="group"
            >
              <button
                type="button"
                onClick={() => {
                  setRestoredFromIndex(null)
                  setCurrentIndex(idx)
                  setFsLoading(false)
                  setFullscreenOpen(true)
                }}
                className="relative block w-full cursor-zoom-in overflow-hidden rounded-[6px] text-left"
                style={{ backgroundColor: darkCanvas ? '#1e1e1e' : 'var(--surface-muted)' }}
                aria-label={`查看大图 ${idx + 1} / ${items.length}`}
              >
                <img
                  src={hdStream ? item.largeUrl : item.thumbUrl}
                  alt={item.alt}
                  width={item.width ?? undefined}
                  height={item.height ?? undefined}
                  loading={idx < 4 ? 'eager' : 'lazy'}
                  decoding="async"
                  className="media-zoom block h-auto w-full object-cover"
                  style={
                    item.width && item.height
                      ? { aspectRatio: `${item.width} / ${item.height}` }
                      : undefined
                  }
                />
                <span className="pointer-events-none absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-[5px] bg-black/65 text-white opacity-0 transition-opacity group-hover:opacity-100">
                  <Expand className="h-3.5 w-3.5" />
                </span>
              </button>
              {item.caption && (
                <figcaption className="mt-1.5 text-xs leading-relaxed" style={{ color: darkCanvas ? '#b3b3b3' : 'var(--text-secondary)' }}>
                  {item.caption}
                </figcaption>
              )}
            </figure>
          ))}
        </div>
      )}

      {/* 纯净暗室全屏灯箱（图片优先，极简毛玻璃浮动控制） */}
      {fullscreenOpen && activeItem && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="图集全屏预览"
          className="animate-fade-in fixed inset-0 z-50 flex flex-col bg-[#0a0a0a]/95 text-white backdrop-blur-md"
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
              <span className="tabular-nums text-xs font-medium tracking-[0.16em] text-white/80">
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
                className="flex h-11 w-11 items-center justify-center rounded-[6px] bg-white/10 text-white transition-colors hover:bg-white/20 sm:h-10 sm:w-10"
              >
                {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={closeFullscreen}
                aria-label="关闭灯箱"
                className="flex h-11 w-11 items-center justify-center rounded-[6px] bg-white/10 text-white transition-colors hover:bg-white/20 sm:h-10 sm:w-10"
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
                className="fixed left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 sm:left-6"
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
              src={(hdStream || zoomed) && activeItem.originalUrl ? activeItem.originalUrl : activeItem.largeUrl}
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
                zoomed ? 'm-auto h-auto w-auto max-h-none max-w-none cursor-zoom-out' : 'h-auto w-auto max-h-[82svh] max-w-full cursor-zoom-in'
              }`}
            />

            {items.length > 1 && (
              <button
                type="button"
                onClick={showNext}
                aria-label="下一张"
                className="fixed right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 sm:right-6"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>

          {activeItem.caption && (
            <div className="border-t border-white/10 bg-black/60 px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-xs text-white/75">
              {activeItem.caption}
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}
