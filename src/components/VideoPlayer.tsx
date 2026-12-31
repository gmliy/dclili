'use client'

import type HlsType from 'hls.js'
import { AlertCircle, Check, ChevronDown, Crown, Lock, Radio, RefreshCw, RotateCcw, SlidersHorizontal } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import { trackEvent } from '@/lib/analytics'

type VideoSourceOption = {
  label: string
  url: string
}

type VideoPreviewPrompt = {
  title: string
  description: string
  ctaLabel: string
  ctaHref: string
  isVipCta?: boolean
}

type NextVideoOption = {
  title: string
  href: string
  sourceLabel?: string
}

type VideoPlayerProps = {
  videoId?: number | string
  src: string
  sources?: VideoSourceOption[]
  poster?: string | null
  title: string
  previewPrompt?: VideoPreviewPrompt
  initialProgressSeconds?: number | null
  isLoggedIn?: boolean
  nextVideo?: NextVideoOption | null
}

const VOLUME_STORAGE_KEY = 'dclili:volume'
const MUTED_STORAGE_KEY = 'dclili:muted'

function formatSeconds(sec: number): string {
  const total = Math.max(0, Math.floor(sec))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function VideoPlayer({
  videoId,
  src,
  sources = [],
  poster,
  title,
  previewPrompt,
  initialProgressSeconds = null,
  isLoggedIn = false,
}: VideoPlayerProps) {
  const allSources: VideoSourceOption[] = [
    { label: '默认线路', url: src },
    ...sources.filter((s) => s.url && s.url !== src),
  ]

  const [activeIndex, setActiveIndex] = useState(0)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [previewEnded, setPreviewEnded] = useState(false)
  const [resumedFrom, setResumedFrom] = useState<number | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [hlsLevels, setHlsLevels] = useState<Array<{ index: number; label: string }>>([])
  const [activeHlsLevel, setActiveHlsLevel] = useState<number>(-1)
  const [openMenu, setOpenMenu] = useState<'quality' | 'source' | null>(null)
  const controlsRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const hlsRef = useRef<HlsType | null>(null)
  const resumeTimeRef = useRef<number | null>(null)
  const hasPreviewPromptRef = useRef(Boolean(previewPrompt))
  const initialProgressRef = useRef(initialProgressSeconds)
  const isLoggedInRef = useRef(isLoggedIn)
  hasPreviewPromptRef.current = Boolean(previewPrompt)
  initialProgressRef.current = initialProgressSeconds
  isLoggedInRef.current = isLoggedIn
  const trackedPlaySrcRef = useRef<string | null>(null)

  const currentSrc = allSources[activeIndex]?.url || src
  const progressStorageKey =
    videoId !== undefined && videoId !== null
      ? `dclili:progress:v:${videoId}`
      : `dclili:progress:${src}`

  useEffect(() => {
    setActiveIndex(0)
    setPreviewEnded(false)
    resumeTimeRef.current = null
  }, [videoId, src])

  const handleSwitchSource = (idx: number) => {
    if (idx === activeIndex) return
    const video = videoRef.current
    if (video && Number.isFinite(video.currentTime) && video.currentTime > 1) {
      resumeTimeRef.current = video.currentTime
    }
    setPreviewEnded(false)
    setActiveIndex(idx)
  }

  const handleReplayPreview = () => {
    const video = videoRef.current
    setPreviewEnded(false)
    if (video) {
      video.currentTime = 0
      void video.play().catch(() => {})
    }
  }

  // 键盘快捷键：空格播放/暂停，左右键快进/后退 5 秒（输入框内自动屏蔽）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (document.querySelector('[role="dialog"]')) return
      const target = e.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.tagName === 'BUTTON' ||
        target?.tagName === 'A' ||
        target?.isContentEditable
      ) {
        return
      }
      const video = videoRef.current
      if (!video) return

      if (e.code === 'Space') {
        e.preventDefault()
        if (video.paused) {
          void video.play().catch(() => {})
        } else {
          video.pause()
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (Number.isFinite(video.duration)) {
          video.currentTime = Math.min(video.duration, video.currentTime + 5)
        } else {
          video.currentTime += 5
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        video.currentTime = Math.max(0, video.currentTime - 5)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!openMenu) return
    const onPointerDown = (e: MouseEvent) => {
      if (controlsRef.current && !controlsRef.current.contains(e.target as Node)) {
        setOpenMenu(null)
      }
    }
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onEscape)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onEscape)
    }
  }, [openMenu])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !currentSrc) return

    setErrorMessage(null)
    setPreviewEnded(false)
    setHlsLevels([])
    setActiveHlsLevel(-1)

    const storageKey = progressStorageKey
    const isHlsSource = /\.m3u8(\?.*)?$/i.test(currentSrc) || currentSrc.includes('.m3u8')
    let hls: HlsType | null = null
    let cancelled = false
    let hlsRetryTimer: number | null = null

    const setupSource = async () => {
      if (isHlsSource) {
        // Safari 等原生支持 HLS 的浏览器无需下载 hls.js
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = currentSrc
          return
        }
        try {
          const { default: Hls } = await import('hls.js')
          if (cancelled) return
          if (Hls.isSupported()) {
            hls = new Hls({
              enableWorker: true,
              lowLatencyMode: false,
              startFragPrefetch: false,
              backBufferLength: 30,
              maxBufferLength: 20,
              maxMaxBufferLength: 45,
              maxBufferSize: 30 * 1000 * 1000,
            })
            hlsRef.current = hls
            hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
              if (cancelled || !data?.levels || data.levels.length < 2) {
                setHlsLevels([])
                setActiveHlsLevel(-1)
                return
              }
              const seen = new Set<string>()
              const mapped = data.levels
                .map((lvl, idx) => ({
                  index: idx,
                  height: lvl.height || 0,
                  bitrate: lvl.bitrate || 0,
                  label: lvl.height ? `${lvl.height}p` : `${Math.round((lvl.bitrate || 0) / 1000)}k`,
                }))
                .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
                .filter((item) => {
                  if (seen.has(item.label)) return false
                  seen.add(item.label)
                  return true
                })
                .map(({ index, label }) => ({ index, label }))
              setHlsLevels(mapped.length >= 2 ? mapped : [])
              setActiveHlsLevel(-1)
            })
            hls.loadSource(currentSrc)
            hls.attachMedia(video)

            let networkRetries = 0
            let mediaRetries = 0
            hls.on(Hls.Events.FRAG_LOADED, () => {
              networkRetries = 0
              mediaRetries = 0
            })
            hls.on(Hls.Events.ERROR, (_event, data) => {
              if (!data.fatal || !hls || cancelled) return
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 3) {
                const attempt = networkRetries
                networkRetries += 1
                const backoffMs = Math.min(4000, 1000 * 2 ** attempt)
                if (hlsRetryTimer !== null) window.clearTimeout(hlsRetryTimer)
                hlsRetryTimer = window.setTimeout(() => {
                  hlsRetryTimer = null
                  if (!cancelled && hls) {
                    hls.startLoad()
                  }
                }, backoffMs)
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
                if (mediaRetries === 1) {
                  hls.swapAudioCodec()
                }
                mediaRetries += 1
                hls.recoverMediaError()
              } else {
                if (hlsRetryTimer !== null) {
                  window.clearTimeout(hlsRetryTimer)
                  hlsRetryTimer = null
                }
                setErrorMessage('视频流加载失败，请切换备用线路或检查网络后重试。')
                hls.destroy()
                hls = null
                hlsRef.current = null
                setHlsLevels([])
              }
            })
          } else {
            setErrorMessage('当前浏览器不支持 HLS (.m3u8) 视频播放，请更换现代浏览器。')
          }
        } catch {
          if (!cancelled) {
            setErrorMessage('视频播放器组件加载失败，请刷新页面重试。')
          }
        }
      } else {
        video.src = currentSrc
      }
    }

    void setupSource()

    const numericVideoId = typeof videoId === 'number' && Number.isInteger(videoId) && videoId > 0 ? videoId : null
    const syncServerProgress = (seconds: number, duration?: number) => {
      if (!isLoggedInRef.current || !numericVideoId || hasPreviewPromptRef.current) return
      void fetch('/site-api/engage/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: 'videos',
          targetId: numericVideoId,
          progressOnly: true,
          progressSeconds: Math.max(0, Math.floor(seconds)),
          ...(duration && Number.isFinite(duration) && duration > 0
            ? { durationSeconds: Math.floor(duration) }
            : {}),
        }),
        keepalive: true,
      })
        .then((res) => res.text())
        .catch(() => {})
    }

    let resumeNoticeTimer: number | null = null

    const handleLoadedMetadata = () => {
      try {
        const savedVol = localStorage.getItem(VOLUME_STORAGE_KEY)
        if (savedVol !== null) {
          const parsedVol = Number(savedVol)
          if (Number.isFinite(parsedVol) && parsedVol >= 0 && parsedVol <= 1) {
            video.volume = parsedVol
          }
        }
        const savedMuted = localStorage.getItem(MUTED_STORAGE_KEY)
        if (savedMuted === '1') {
          video.muted = true
        }
      } catch {
        // 忽略存储限制
      }

      if (resumeTimeRef.current !== null && Number.isFinite(video.duration)) {
        const target = Math.min(resumeTimeRef.current, Math.max(0, video.duration - 2))
        video.currentTime = target
        resumeTimeRef.current = null
        void video.play().catch(() => {})
        return
      }
      if (!hasPreviewPromptRef.current) {
        try {
          const parsedLocal = Number(localStorage.getItem(storageKey) || '0')
          const localSaved = Number.isFinite(parsedLocal) ? parsedLocal : 0
          const serverSavedRaw = initialProgressRef.current
          const serverSaved =
            typeof serverSavedRaw === 'number' && Number.isFinite(serverSavedRaw)
              ? serverSavedRaw
              : 0
          const candidate = Math.max(localSaved, serverSaved)
          if (candidate > 5 && Number.isFinite(video.duration) && candidate < video.duration - 10) {
            video.currentTime = candidate
            setResumedFrom(candidate)
            if (resumeNoticeTimer) window.clearTimeout(resumeNoticeTimer)
            resumeNoticeTimer = window.setTimeout(() => setResumedFrom(null), 7000)
          }
        } catch {
          // 忽略无痕模式下的 localStorage 限制
        }
      }
    }

    let lastSavedAt = 0
    let lastServerSyncAt = 0
    const handleTimeUpdate = () => {
      if (hasPreviewPromptRef.current) return
      const now = Date.now()
      if (now - lastSavedAt < 5000) return
      lastSavedAt = now
      const validProgress =
        video.currentTime > 5 &&
        (!Number.isFinite(video.duration) || video.currentTime < video.duration - 10)
      if (!validProgress) return
      try {
        localStorage.setItem(storageKey, String(Math.floor(video.currentTime)))
      } catch {
        // 忽略存储异常
      }
      if (now - lastServerSyncAt >= 15_000) {
        lastServerSyncAt = now
        syncServerProgress(video.currentTime, video.duration)
      }
    }

    const handlePause = () => {
      if (hasPreviewPromptRef.current) return
      if (
        video.currentTime > 5 &&
        (!Number.isFinite(video.duration) || video.currentTime < video.duration - 10)
      ) {
        try {
          localStorage.setItem(storageKey, String(Math.floor(video.currentTime)))
        } catch {
          // 忽略存储异常
        }
        syncServerProgress(video.currentTime, video.duration)
      }
    }

    const handleVolumeChange = () => {
      try {
        localStorage.setItem(VOLUME_STORAGE_KEY, String(Number(video.volume.toFixed(2))))
        localStorage.setItem(MUTED_STORAGE_KEY, video.muted ? '1' : '0')
      } catch {
        // 忽略存储异常
      }
    }

    const handleEnded = () => {
      try {
        localStorage.removeItem(storageKey)
      } catch {
        // 忽略存储异常
      }
      syncServerProgress(0, video.duration)
      if (hasPreviewPromptRef.current) {
        setPreviewEnded(true)
      }
    }

    const handleNativeError = () => {
      setErrorMessage('视频无法播放，请尝试切换其他线路或确认视频源可正常访问。')
    }

    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        handlePause()
      }
    }

    video.addEventListener('loadedmetadata', handleLoadedMetadata)
    video.addEventListener('timeupdate', handleTimeUpdate)
    video.addEventListener('pause', handlePause)
    video.addEventListener('volumechange', handleVolumeChange)
    video.addEventListener('ended', handleEnded)
    video.addEventListener('error', handleNativeError)
    document.addEventListener('visibilitychange', handleVisibilityOrHide)
    window.addEventListener('pagehide', handlePause)

    return () => {
      cancelled = true
      if (hlsRetryTimer !== null) window.clearTimeout(hlsRetryTimer)
      if (resumeNoticeTimer) window.clearTimeout(resumeNoticeTimer)
      video.removeEventListener('loadedmetadata', handleLoadedMetadata)
      video.removeEventListener('timeupdate', handleTimeUpdate)
      video.removeEventListener('pause', handlePause)
      video.removeEventListener('volumechange', handleVolumeChange)
      video.removeEventListener('ended', handleEnded)
      video.removeEventListener('error', handleNativeError)
      document.removeEventListener('visibilitychange', handleVisibilityOrHide)
      window.removeEventListener('pagehide', handlePause)
      if (hls) {
        hls.destroy()
      }
      if (hlsRef.current === hls) {
        hlsRef.current = null
      }
      video.removeAttribute('src')
      video.load()
    }
  }, [currentSrc, videoId, reloadKey])

  const activeSourceLabel = allSources[activeIndex]?.label || '默认线路'
  const activeQualityLabel =
    activeHlsLevel === -1
      ? '自动'
      : hlsLevels.find((l) => l.index === activeHlsLevel)?.label || '自动'

  return (
    <div className="space-y-2">
      <div
        className="relative -mx-2.5 aspect-video w-[calc(100%+1.25rem)] overflow-hidden bg-black sm:mx-0 sm:w-full sm:rounded-[12px]"
      >
        <video
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          poster={poster || undefined}
          aria-label={title}
          onPlay={() => {
            setPreviewEnded(false)
            if (trackedPlaySrcRef.current === currentSrc) return
            trackedPlaySrcRef.current = currentSrc
            trackEvent('video_play', {
              video_id: videoId !== undefined ? String(videoId) : undefined,
              video_title: title,
            })
          }}
          className="h-full w-full object-contain"
        />

        {resumedFrom !== null && !previewEnded && !errorMessage && (
          <div className="glass-floating-dark animate-fade-in absolute left-3 top-3 z-10 flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-[12px]">
            <span>已续播至 {formatSeconds(resumedFrom)}</span>
            <button
              type="button"
              onClick={() => {
                const video = videoRef.current
                try {
                  localStorage.removeItem(progressStorageKey)
                } catch {
                  // 忽略存储异常
                }
                if (video) {
                  video.currentTime = 0
                  if (isLoggedIn && typeof videoId === 'number' && videoId > 0) {
                    const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.floor(video.duration) : undefined
                    void fetch('/site-api/engage/view', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        targetType: 'videos',
                        targetId: videoId,
                        progressSeconds: 0,
                        durationSeconds: dur,
                        progressOnly: true,
                      }),
                      keepalive: true,
                    })
                      .then((res) => res.text())
                      .catch(() => {})
                  }
                  void video.play().catch(() => {})
                }
                setResumedFrom(null)
              }}
              className="min-h-9 rounded-[4px] bg-white/15 px-2.5 py-1 font-medium hover:bg-white/25 sm:min-h-6 sm:px-2 sm:py-0.5"
            >
              从头播放
            </button>
          </div>
        )}

        {previewEnded && previewPrompt && !errorMessage && (
          <div className="animate-fade-in absolute inset-0 z-10 flex flex-col items-center justify-center overflow-y-auto bg-black/82 p-4 text-center text-white backdrop-blur-md sm:p-6">
            <span
              className="mb-2.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/12 text-white sm:mb-3 sm:h-11 sm:w-11"
            >
              {previewPrompt.isVipCta ? (
                <Crown className="h-4 w-4 sm:h-5 sm:w-5" />
              ) : (
                <Lock className="h-4 w-4 sm:h-5 sm:w-5" />
              )}
            </span>
            <h3 className="text-[15px] font-semibold tracking-tight sm:text-[18px]">
              {previewPrompt.title}
            </h3>
            <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-white/75">
              {previewPrompt.description}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                prefetch={false}
                href={previewPrompt.ctaHref}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[6px] bg-white px-5 text-[13px] font-semibold text-[#111111] transition-opacity hover:opacity-90"
              >
                {previewPrompt.isVipCta && <Crown className="h-3.5 w-3.5" />}
                <span>{previewPrompt.ctaLabel}</span>
              </Link>
              <button
                type="button"
                onClick={handleReplayPreview}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[6px] border border-white/25 bg-white/10 px-4 text-[13px] font-medium text-white transition-colors hover:bg-white/20"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重播试看</span>
              </button>
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="absolute inset-0 flex flex-col items-center justify-center overflow-y-auto bg-black/90 p-4 text-center text-white sm:p-6">
            <AlertCircle className="mb-3 h-9 w-9 text-neutral-300" />
            <p className="max-w-md text-sm leading-relaxed text-neutral-200">{errorMessage}</p>
            <button
              type="button"
              onClick={() => setReloadKey((prev) => prev + 1)}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-[6px] bg-white px-5 text-xs font-semibold text-neutral-900 transition-opacity hover:opacity-90"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重新加载</span>
            </button>
          </div>
        )}
      </div>

      {/* 仅在存在多线路或多清晰度时才显示轻量化切换入口，普通视频保持播放器下方完全纯净 */}
      {(allSources.length > 1 || hlsLevels.length >= 2) && (
        <div
          ref={controlsRef}
          className="flex flex-wrap items-center gap-1.5 pt-0.5"
        >
          {allSources.length > 1 && (
            <div className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'source'}
                onClick={() => setOpenMenu((prev) => (prev === 'source' ? null : 'source'))}
                className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] font-medium transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
              >
                <Radio className="h-3 w-3 shrink-0" />
                <span>{activeSourceLabel}</span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </button>
              {openMenu === 'source' && (
                <div
                  role="menu"
                  className="glass-panel animate-dropdown-in absolute left-0 top-full z-30 mt-1.5 min-w-[112px] rounded-[10px] p-1"
                >
                  {allSources.map((source, idx) => {
                    const active = idx === activeIndex
                    return (
                      <button
                        key={`${source.label}-${idx}`}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          handleSwitchSource(idx)
                          setOpenMenu(null)
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] transition-colors hover:bg-[var(--surface-subtle)]"
                        style={{ color: active ? 'var(--text)' : 'var(--text-secondary)', fontWeight: active ? 600 : 400 }}
                      >
                        <span>{source.label}</span>
                        {active && <Check className="h-3 w-3 shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {hlsLevels.length >= 2 && (
            <div className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'quality'}
                onClick={() => setOpenMenu((prev) => (prev === 'quality' ? null : 'quality'))}
                className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] font-medium transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0" />
                <span className="tabular-nums">{activeQualityLabel}</span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </button>
              {openMenu === 'quality' && (
                <div
                  role="menu"
                  className="glass-panel animate-dropdown-in absolute left-0 top-full z-30 mt-1.5 min-w-[96px] rounded-[10px] p-1"
                >
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeHlsLevel === -1}
                    onClick={() => {
                      setActiveHlsLevel(-1)
                      if (hlsRef.current) hlsRef.current.currentLevel = -1
                      setOpenMenu(null)
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] transition-colors hover:bg-[var(--surface-subtle)]"
                    style={{
                      color: activeHlsLevel === -1 ? 'var(--text)' : 'var(--text-secondary)',
                      fontWeight: activeHlsLevel === -1 ? 600 : 400,
                    }}
                  >
                    <span>自动</span>
                    {activeHlsLevel === -1 && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                  {hlsLevels.map((lvl) => {
                    const active = activeHlsLevel === lvl.index
                    return (
                      <button
                        key={lvl.index}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setActiveHlsLevel(lvl.index)
                          if (hlsRef.current) hlsRef.current.currentLevel = lvl.index
                          setOpenMenu(null)
                        }}
                        className="tabular-nums flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] transition-colors hover:bg-[var(--surface-subtle)]"
                        style={{ color: active ? 'var(--text)' : 'var(--text-secondary)', fontWeight: active ? 600 : 400 }}
                      >
                        <span>{lvl.label}</span>
                        {active && <Check className="h-3 w-3 shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
