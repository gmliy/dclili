'use client'

import { ArrowRight, Clock, Film, FileText, Hash, Images, Loader2, Search, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { trackEvent } from '@/lib/analytics'
import { lockBodyScroll } from '@/lib/scrollLock'

const STORAGE_KEY = 'dclili-recent-searches'
const MAX_HISTORY = 8

type SuggestTag = {
  id: number
  name: string
  slug: string
}

type SuggestItem = {
  type: 'videos' | 'galleries' | 'articles'
  id: number
  title: string
  href: string
  badge: string
}

type SearchOverlayProps = {
  open: boolean
  onClose: () => void
  siteName?: string
  hotKeywords?: string[]
}

export function SearchOverlay({ open, onClose, hotKeywords }: SearchOverlayProps) {
  const suggestedList = (hotKeywords || []).filter((k) => k.trim().length > 0)
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const reqIdRef = useRef(0)
  const [keyword, setKeyword] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [suggestState, setSuggestState] = useState<{
    query: string
    tags: SuggestTag[]
    items: SuggestItem[]
  }>({ query: '', tags: [], items: [] })
  const [suggestLoading, setSuggestLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          setHistory(parsed.filter((item): item is string => typeof item === 'string').slice(0, MAX_HISTORY))
        }
      }
    } catch {
      // ignore storage errors
    }

    const unlockScroll = lockBodyScroll()
    const timer = window.setTimeout(() => {
      inputRef.current?.focus()
    }, 30)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)

    return () => {
      window.clearTimeout(timer)
      unlockScroll()
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  useEffect(() => {
    const trimmedQuery = keyword.trim()
    const currentReqId = ++reqIdRef.current
    if (!open || trimmedQuery.length === 0) {
      setSuggestState({ query: '', tags: [], items: [] })
      setSuggestLoading(false)
      return
    }

    const controller = new AbortController()
    setSuggestLoading(true)
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/site-api/search/suggest?q=${encodeURIComponent(trimmedQuery)}`, {
          signal: controller.signal,
        })
        if (controller.signal.aborted || reqIdRef.current !== currentReqId) return
        if (!res.ok) {
          setSuggestState({ query: trimmedQuery, tags: [], items: [] })
          return
        }
        const data = (await res.json().catch(() => ({}))) as {
          tags?: SuggestTag[]
          items?: SuggestItem[]
        }
        if (controller.signal.aborted || reqIdRef.current !== currentReqId) return
        setSuggestState({
          query: trimmedQuery,
          tags: Array.isArray(data.tags) ? data.tags : [],
          items: Array.isArray(data.items) ? data.items : [],
        })
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError' && reqIdRef.current === currentReqId) {
          setSuggestState({ query: trimmedQuery, tags: [], items: [] })
        }
      } finally {
        if (!controller.signal.aborted && reqIdRef.current === currentReqId) {
          setSuggestLoading(false)
        }
      }
    }, 200)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [keyword, open])

  const persistQuery = useCallback(
    (q: string) => {
      try {
        const next = [q, ...history.filter((item) => item !== q)].slice(0, MAX_HISTORY)
        setHistory(next)
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
    },
    [history],
  )

  const executeSearch = useCallback(
    (raw: string, type?: 'videos' | 'galleries' | 'articles') => {
      const q = raw.trim()
      if (!q) return
      trackEvent('search', { search_term: q, content_type: type || 'all' })
      persistQuery(q)
      onClose()
      const params = new URLSearchParams({ q })
      if (type) params.set('type', type)
      router.push(`/search?${params.toString()}`)
    },
    [onClose, persistQuery, router],
  )

  const removeHistoryItem = (item: string) => {
    const next = history.filter((entry) => entry !== item)
    setHistory(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // ignore
    }
  }

  const clearHistory = () => {
    setHistory([])
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
  }

  if (!open || typeof document === 'undefined') return null

  const trimmed = keyword.trim()
  const isFreshSuggest = suggestState.query === trimmed && trimmed.length > 0
  const suggestTags = isFreshSuggest ? suggestState.tags : []
  const suggestItems = isFreshSuggest ? suggestState.items : []
  const hasSuggestions = suggestTags.length > 0 || suggestItems.length > 0

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="全局站内搜索"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[min(10vh,72px)] pb-6 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="glass-panel animate-modal-in flex max-h-[82dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[12px]">
        {/* 搜索输入栏 */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            executeSearch(keyword)
          }}
          className="flex items-center gap-2 border-b px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <Search className="h-[18px] w-[18px] shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索视频、高清写真、图集、文章或标签..."
            aria-label="全局搜索关键词"
            className="h-9 min-w-0 flex-1 border-0 bg-transparent text-[15px] font-normal shadow-none focus:outline-none focus:ring-0"
            style={{
              color: 'var(--text)',
              boxShadow: 'none',
            }}
          />
          {suggestLoading && trimmed && (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: 'var(--text-muted)' }} />
          )}
          {trimmed && (
            <button
              type="button"
              onClick={() => {
                setKeyword('')
                inputRef.current?.focus()
              }}
              aria-label="清空输入"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--surface-subtle)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button type="submit" className="btn-primary h-8 px-3.5 text-[13px]">
            搜索
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭搜索浮层"
            className="hidden h-8 items-center rounded-[6px] border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--surface-subtle)] sm:inline-flex"
            style={{
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
            }}
          >
            ESC
          </button>
        </form>

        {/* 内容滚动区 */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {trimmed && hasSuggestions && (
            <div className="space-y-3.5">
              {suggestTags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    相关标签
                  </span>
                  {suggestTags.map((tag) => (
                    <Link
                      prefetch={false}
                      key={tag.id}
                      href={`/tags/${encodeURIComponent(tag.slug)}`}
                      onClick={() => {
                        persistQuery(tag.name)
                        onClose()
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--text)]"
                    >
                      <Hash className="h-3 w-3 opacity-55" />
                      <span>{tag.name}</span>
                    </Link>
                  ))}
                </div>
              )}

              {suggestItems.length > 0 && (
                <div
                  className="divide-y overflow-hidden rounded-[8px] border"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                >
                  {suggestItems.map((item) => (
                    <Link
                      prefetch={false}
                      key={`${item.type}-${item.id}`}
                      href={item.href}
                      onClick={() => {
                        persistQuery(trimmed)
                        onClose()
                      }}
                      className="group flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-[var(--surface-subtle)]"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        {item.type === 'videos' ? (
                          <Film className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        ) : item.type === 'galleries' ? (
                          <Images className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        )}
                        <span className="truncate text-[14px] font-medium" style={{ color: 'var(--text)' }}>
                          {item.title}
                        </span>
                      </span>
                      <span
                        className="shrink-0 rounded-[4px] px-2 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: 'var(--surface-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {item.badge}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}

          {trimmed && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => executeSearch(trimmed, 'videos')}
                className="flex h-9 items-center justify-between rounded-[6px] border px-3 text-left text-[13px] transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Film className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span className="truncate">视频：{trimmed}</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </button>
              <button
                type="button"
                onClick={() => executeSearch(trimmed, 'galleries')}
                className="flex h-9 items-center justify-between rounded-[6px] border px-3 text-left text-[13px] transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Images className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span className="truncate">图集：{trimmed}</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </button>
              <button
                type="button"
                onClick={() => executeSearch(trimmed, 'articles')}
                className="flex h-9 items-center justify-between rounded-[6px] border px-3 text-left text-[13px] transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span className="truncate">文章：{trimmed}</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <h3
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>最近搜索</span>
                </h3>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={clearHistory}
                    className="text-[12px] transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    清空
                  </button>
                )}
              </div>
              {history.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {history.map((item) => (
                    <span
                      key={item}
                      className="inline-flex h-7 items-center rounded-[5px] border text-[12px]"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-body)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => executeSearch(item)}
                        className="px-2.5 hover:underline"
                      >
                        {item}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeHistoryItem(item)}
                        aria-label={`移除搜索历史 ${item}`}
                        className="pr-2 opacity-60 hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  暂无搜索记录，输入关键词即可实时联想。
                </p>
              )}
            </div>

          {suggestedList.length > 0 && (
            <div>
              <h3 className="mb-2.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                热门探索
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {suggestedList.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => executeSearch(tag)}
                    className="h-7 rounded-[5px] border px-2.5 text-[12px] font-medium transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
                    style={{
                      borderColor: 'var(--border)',
                      color: 'var(--text-body)',
                    }}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
