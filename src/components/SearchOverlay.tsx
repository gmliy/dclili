'use client'

import { Hash, Loader2, Search, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { trackEvent } from '@/lib/analytics'
import { lockBodyScroll } from '@/lib/scrollLock'

const STORAGE_KEY = 'dclili-recent-searches'
const MAX_HISTORY = 8
const MAX_SUGGEST_ITEMS = 6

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

function getSuggestTypeLabel(type: SuggestItem['type']): string {
  if (type === 'videos') return '视频'
  if (type === 'galleries') return '写真'
  return '文章'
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
          setHistory(
            parsed.filter((item): item is string => typeof item === 'string').slice(0, MAX_HISTORY),
          )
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
    (raw: string) => {
      const q = raw.trim()
      if (!q) return
      trackEvent('search', { search_term: q, content_type: 'all' })
      persistQuery(q)
      onClose()
      const params = new URLSearchParams({ q })
      router.push(`/search?${params.toString()}`)
    },
    [onClose, persistQuery, router],
  )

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
  const suggestItems = isFreshSuggest ? suggestState.items.slice(0, MAX_SUGGEST_ITEMS) : []
  const hasSuggestions = suggestTags.length > 0 || suggestItems.length > 0

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="全局站内搜索"
      data-testid="search-overlay-root"
      className="fixed inset-0 z-50 flex flex-col bg-white md:items-center md:justify-start md:bg-black/45 md:px-4 md:pt-[min(10vh,72px)] md:pb-6 md:backdrop-blur-xs"
      style={{ backgroundColor: undefined }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        data-testid="search-overlay-panel"
        className="flex h-full w-full flex-col overflow-hidden md:h-auto md:max-h-[82dvh] md:max-w-2xl md:rounded-[12px] md:border md:shadow-xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
          paddingTop: 'env(safe-area-inset-top)',
        }}
      >
        {/* 顶部单行搜索栏：左侧全宽浅灰圆角输入框 + 右侧纯文字「取消」 */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            executeSearch(keyword)
          }}
          className="flex h-14 shrink-0 items-center gap-3 border-b border-neutral-100 px-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-neutral-100 px-3.5"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            <Search
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--text-muted)' }}
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索写真、视频、文章或标签"
              aria-label="全局搜索关键词"
              className="h-full min-w-0 flex-1 border-0 bg-transparent text-[16px] font-normal shadow-none focus:outline-none focus:ring-0 [&::-webkit-search-cancel-button]:appearance-none"
              style={{
                color: 'var(--text)',
                boxShadow: 'none',
              }}
            />
            {suggestLoading && trimmed && (
              <Loader2
                className="h-3.5 w-3.5 shrink-0 animate-spin"
                style={{ color: 'var(--text-muted)' }}
              />
            )}
            {trimmed && (
              <button
                type="button"
                onClick={() => {
                  setKeyword('')
                  inputRef.current?.focus()
                }}
                aria-label="清空输入"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="search-overlay-cancel"
            onClick={onClose}
            className="shrink-0 text-sm text-neutral-600 transition-colors hover:text-[var(--text)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            取消
          </button>
        </form>

        {/* 内容滚动区：输入为空与正在输入两种状态严格互斥 */}
        <div
          className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          style={{ overscrollBehavior: 'contain' }}
        >
          {!trimmed ? (
            <div data-testid="search-empty-state" className="space-y-6">
              {history.length > 0 && (
                <section data-testid="search-recent-section">
                  <div className="mb-3 flex items-center justify-between">
                    <h3
                      className="text-xs font-medium"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      最近搜索
                    </h3>
                    <button
                      type="button"
                      onClick={clearHistory}
                      className="text-xs transition-colors hover:text-[var(--text)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {history.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => executeSearch(item)}
                        className="max-w-full truncate rounded-md bg-neutral-100 px-3 py-1.5 text-xs transition-colors hover:bg-[var(--surface-hover)]"
                        style={{
                          backgroundColor: 'var(--surface-subtle)',
                          color: 'var(--text-body)',
                        }}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {suggestedList.length > 0 && (
                <section data-testid="search-hot-section">
                  <h3
                    className="mb-3 text-xs font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    热门搜索
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {suggestedList.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => executeSearch(tag)}
                        className="max-w-full truncate rounded-md bg-neutral-100 px-3 py-1.5 text-xs transition-colors hover:bg-[var(--surface-hover)]"
                        style={{
                          backgroundColor: 'var(--surface-subtle)',
                          color: 'var(--text-body)',
                        }}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div data-testid="search-typing-state" className="space-y-3">
              {suggestTags.length > 0 && (
                <div
                  data-testid="search-suggest-tags"
                  className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
                >
                  {suggestTags.map((tag) => (
                    <Link
                      prefetch={false}
                      key={tag.id}
                      href={`/tags/${encodeURIComponent(tag.slug)}`}
                      onClick={() => {
                        persistQuery(tag.name)
                        onClose()
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-neutral-100 px-2.5 py-1 text-xs transition-colors hover:bg-[var(--surface-hover)]"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        color: 'var(--text-body)',
                      }}
                    >
                      <Hash className="h-3 w-3 opacity-55" aria-hidden="true" />
                      <span>{tag.name}</span>
                    </Link>
                  ))}
                </div>
              )}

              {suggestItems.length > 0 && (
                <div
                  data-testid="search-suggest-list"
                  className="divide-y divide-neutral-100"
                  style={{ borderColor: 'var(--border-subtle)' }}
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
                      className="flex h-11 items-center justify-between gap-3 border-neutral-100 transition-colors hover:bg-[var(--surface-subtle)]"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <span
                        className="min-w-0 flex-1 truncate text-sm"
                        style={{ color: 'var(--text)' }}
                      >
                        {item.title}
                      </span>
                      <span
                        className="shrink-0 text-xs"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {getSuggestTypeLabel(item.type)}
                      </span>
                    </Link>
                  ))}
                </div>
              )}

              {!suggestLoading && isFreshSuggest && !hasSuggestions && (
                <button
                  type="button"
                  onClick={() => executeSearch(trimmed)}
                  className="flex h-11 w-full items-center gap-2 text-left text-sm transition-colors hover:text-[var(--text)]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span className="truncate">搜索「{trimmed}」</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
