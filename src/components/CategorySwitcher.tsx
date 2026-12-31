'use client'

import { Check, ChevronDown, Search, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'

export type CategorySwitcherOption = {
  id: number
  name: string
  slug: string
}

type CategorySwitcherProps = {
  categories: CategorySwitcherOption[]
  currentSlug: string
}

export function CategorySwitcher({ categories, currentSlug }: CategorySwitcherProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onMouseDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onMouseDown)
    }
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return categories
    return categories.filter(
      (c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q),
    )
  }, [categories, query])

  return (
    <div ref={rootRef} className="relative inline-block shrink-0">
      <button
        type="button"
        data-testid="category-switcher-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className="relative inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] border px-2.5 text-xs font-medium transition-colors before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] hover:border-[var(--text)] hover:text-[var(--text)] sm:px-3"
        style={{
          borderColor: open ? 'var(--text)' : 'var(--border)',
          backgroundColor: 'var(--surface)',
          color: open ? 'var(--text)' : 'var(--text-secondary)',
        }}
      >
        <span className="whitespace-nowrap">切换栏目</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          strokeWidth={1.75}
        />
      </button>

      {open && (
        <div
          role="menu"
          data-testid="category-switcher-menu"
          className="modal-card animate-fade-in absolute right-0 top-[calc(100%+6px)] z-40 w-[228px] overflow-hidden rounded-[10px] sm:w-[252px]"
        >
          {categories.length > 8 && (
            <div className="border-b p-2" style={{ borderColor: 'var(--border)' }}>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索栏目..."
                  aria-label="搜索栏目"
                  className="h-8 w-full rounded-[6px] border pl-8 pr-7 text-[16px] sm:text-xs"
                  style={{
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--text)',
                  }}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="清空搜索"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="max-h-[260px] overflow-y-auto p-1.5">
            {filtered.map((cat) => {
              const active = cat.slug === currentSlug
              return (
                <Link
                  prefetch={false}
                  key={cat.id}
                  role="menuitem"
                  href={`/categories/${encodeURIComponent(cat.slug)}`}
                  onClick={() => setOpen(false)}
                  className="flex min-h-[34px] items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-[13px] transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{
                    backgroundColor: active ? 'var(--surface-subtle)' : undefined,
                    color: active ? 'var(--text)' : 'var(--text-secondary)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  <span className="truncate">{cat.name}</span>
                  {active && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: 'var(--text)' }}
                      strokeWidth={2}
                    />
                  )}
                </Link>
              )
            })}
            {filtered.length === 0 && (
              <p className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                未找到匹配栏目
              </p>
            )}
          </div>

          <div className="border-t p-1.5" style={{ borderColor: 'var(--border)' }}>
            <Link
              prefetch={false}
              href="/categories"
              data-testid="category-switcher-all"
              onClick={() => setOpen(false)}
              className="flex min-h-[34px] items-center justify-between rounded-[6px] px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>查看全部栏目</span>
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
