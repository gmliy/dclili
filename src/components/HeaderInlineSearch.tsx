'use client'

import { ArrowRight, Clock, Film, FileText, Hash, Images, Loader2, Search, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import React, { useCallback, useEffect, useRef, useState } from 'react'

import { trackEvent } from '@/lib/analytics'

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

type HeaderInlineSearchProps = {
  inputRef: React.RefObject<HTMLInputElement | null>
  hotKeywords?: string[]
}

export function HeaderInlineSearch({ inputRef, hotKeywords }: HeaderInlineSearchProps) {
  const router = useRouter()
  const containerRef = useRef<HTMLDivElement>(null)
  const reqIdRef = useRef(0)

  const [open, setOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [suggestState, setSuggestState] = useState<{
    query: string
    tags: SuggestTag[]
    items: SuggestItem[]
  }>({ query: '', tags: [], items: [] })
  const [loading, setLoading] = useState(false)

  const suggestedList = (hotKeywords || []).filter((k) => k.trim().length > 0)

  const loadHistory = useCallback(() => {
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
  }, [])

  useEffect(() => {
    if (open) {
      loadHistory()
    }
  }, [open, loadHistory])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  useEffect(() => {
    const trimmedQuery = keyword.trim()
    const currentReqId = ++reqIdRef.current

    if (!open || trimmedQuery.length === 0) {
      setSuggestState({ query: '', tags: [], items: [] })
      setLoading(false)
      return
    }

    const controller = new AbortController()
    setLoading(true)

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
          setLoading(false)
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
      setOpen(false)
      inputRef.current?.blur()
      const params = new URLSearchParams({ q })
      if (type) params.set('type', type)
      router.push(`/search?${params.toString()}`)
    },
    [inputRef, persistQuery, router],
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

  const trimmed = keyword.trim()
  const isFreshSuggest = suggestState.query === trimmed && trimmed.length > 0
  const suggestTags = isFreshSuggest ? suggestState.tags : []
  const suggestItems = isFreshSuggest ? suggestState.items : []
  const hasSuggestions = suggestTags.length > 0 || suggestItems.length > 0
  const showEmptyPanel = !trimmed && (history.length > 0 || suggestedList.length > 0)

  return (
    <div ref={containerRef} className="relative hidden lg:block">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          executeSearch(keyword)
        }}
        className="flex h-8 w-[220px] items-center gap-1.5 rounded-[8px] border px-2.5 transition-colors duration-200 focus-within:border-[var(--border-focus)] focus-within:bg-[var(--surface)] xl:w-[240px]"
        style={{
          backgroundColor: open ? 'var(--surface)' : 'var(--surface-subtle)',
          borderColor: open ? 'var(--border-strong)' : 'var(--border)',
        }}
      >
        <Search
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: 'var(--text-muted)' }}
          strokeWidth={1.75}
        />
        <input
          ref={inputRef}
          type="search"
          value={keyword}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setKeyword(e.target.value)
            if (!open) setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false)
              inputRef.current?.blur()
            }
          }}
          placeholder="搜索写真、视频、文章..."
          aria-label="站内搜索"
          aria-expanded={open}
          aria-controls="header-inline-search-dropdown"
          className="h-full min-w-0 flex-1 border-0 bg-transparent text-[12.5px] font-normal shadow-none focus:outline-none focus:ring-0"
          style={{ color: 'var(--text)', boxShadow: 'none' }}
        />
        {loading && trimmed ? (
          <Loader2
            className="h-3.5 w-3.5 shrink-0 animate-spin"
            style={{ color: 'var(--text-muted)' }}
          />
        ) : null}
        {trimmed ? (
          <button
            type="button"
            onClick={() => {
              setKeyword('')
              setSuggestState({ query: '', tags: [], items: [] })
              inputRef.current?.focus()
            }}
            aria-label="清空输入"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface-muted)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3 w-3" />
          </button>
        ) : (
          <kbd
            className="hidden shrink-0 font-sans text-[10.5px] font-normal opacity-60 xl:inline"
            style={{ color: 'var(--text-muted)' }}
          >
            ⌘K
          </kbd>
        )}
      </form>

      {open && (trimmed || showEmptyPanel) && (
        <div
          id="header-inline-search-dropdown"
          role="region"
          aria-label="搜索联想建议"
          className="glass-panel animate-dropdown-in absolute right-0 top-full z-50 mt-2 max-h-[70vh] w-[360px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-[12px] p-3.5"
        >
          {trimmed ? (
            <div className="space-y-3">
              {hasSuggestions ? (
                <>
                  {suggestTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="mr-0.5 text-[11.5px] font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        标签
                      </span>
                      {suggestTags.map((tag) => (
                        <Link
                          prefetch={false}
                          key={tag.id}
                          href={`/tags/${encodeURIComponent(tag.slug)}`}
                          onClick={() => {
                            persistQuery(tag.name)
                            setOpen(false)
                          }}
                          className="inline-flex h-6 items-center gap-1 rounded-[5px] border px-2 text-[11.5px] font-medium transition-colors hover:border-[var(--text)]"
                          style={{
                            borderColor: 'var(--border)',
                            backgroundColor: 'var(--surface)',
                            color: 'var(--text)',
                          }}
                        >
                          <Hash className="h-2.5 w-2.5 opacity-55" />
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
                            setOpen(false)
                          }}
                          className="flex items-center justify-between gap-2.5 px-3 py-2 transition-colors hover:bg-[var(--surface-subtle)]"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {item.type === 'videos' ? (
                              <Film
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: 'var(--text-muted)' }}
                              />
                            ) : item.type === 'galleries' ? (
                              <Images
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: 'var(--text-muted)' }}
                              />
                            ) : (
                              <FileText
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: 'var(--text-muted)' }}
                              />
                            )}
                            <span
                              className="truncate text-[13px] font-medium"
                              style={{ color: 'var(--text)' }}
                            >
                              {item.title}
                            </span>
                          </span>
                          <span
                            className="shrink-0 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium"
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
                </>
              ) : !loading ? (
                <p className="py-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  按回车搜索「{trimmed}」全部结果
                </p>
              ) : null}

              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => executeSearch(trimmed, 'videos')}
                  className="flex h-8 items-center justify-between gap-1 rounded-[6px] border px-2 text-[11.5px] transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-body)' }}
                >
                  <span className="truncate">搜视频</span>
                  <ArrowRight className="h-3 w-3 shrink-0 opacity-60" />
                </button>
                <button
                  type="button"
                  onClick={() => executeSearch(trimmed, 'galleries')}
                  className="flex h-8 items-center justify-between gap-1 rounded-[6px] border px-2 text-[11.5px] transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-body)' }}
                >
                  <span className="truncate">搜写真</span>
                  <ArrowRight className="h-3 w-3 shrink-0 opacity-60" />
                </button>
                <button
                  type="button"
                  onClick={() => executeSearch(trimmed, 'articles')}
                  className="flex h-8 items-center justify-between gap-1 rounded-[6px] border px-2 text-[11.5px] transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-body)' }}
                >
                  <span className="truncate">搜文章</span>
                  <ArrowRight className="h-3 w-3 shrink-0 opacity-60" />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {history.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span
                      className="inline-flex items-center gap-1.5 text-[11.5px] font-medium"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Clock className="h-3 w-3" />
                      <span>最近搜索</span>
                    </span>
                    <button
                      type="button"
                      onClick={clearHistory}
                      className="text-[11.5px] transition-colors hover:text-[var(--text)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {history.map((item) => (
                      <span
                        key={item}
                        className="inline-flex h-6 items-center rounded-[5px] border text-[11.5px]"
                        style={{
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-body)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => executeSearch(item)}
                          className="px-2 hover:underline"
                        >
                          {item}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeHistoryItem(item)}
                          aria-label={`移除搜索历史 ${item}`}
                          className="pr-1.5 opacity-60 hover:opacity-100"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {suggestedList.length > 0 && (
                <div>
                  <p
                    className="mb-2 text-[11.5px] font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    热门探索
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {suggestedList.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => executeSearch(tag)}
                        className="h-6 rounded-[5px] border px-2 text-[11.5px] font-medium transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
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
          )}
        </div>
      )}
    </div>
  )
}
