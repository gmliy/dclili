import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'

type PaginationProps = {
  basePath: string
  currentPage: number
  totalPages: number
  searchParams?: Record<string, string | undefined>
}

function buildPageWindow(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }

  const pages: Array<number | 'ellipsis'> = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)

  if (start > 2) pages.push('ellipsis')
  for (let p = start; p <= end; p++) {
    pages.push(p)
  }
  if (end < total - 1) pages.push('ellipsis')
  pages.push(total)

  return pages
}

export function Pagination({
  basePath,
  currentPage,
  totalPages,
  searchParams = {},
}: PaginationProps) {
  if (totalPages <= 1) return null

  const buildHref = (page: number) => {
    const params = new URLSearchParams()
    Object.entries(searchParams).forEach(([key, value]) => {
      if (value) params.set(key, value)
    })
    if (page > 1) params.set('page', String(page))
    const query = params.toString()
    return query ? `${basePath}?${query}` : basePath
  }

  const pageItems = buildPageWindow(currentPage, totalPages)

  return (
    <nav className="mt-10 flex items-center justify-center gap-2" aria-label="分页导航">
      {currentPage > 1 ? (
        <Link
          prefetch={false}
          href={buildHref(currentPage - 1)}
          className="btn-outline h-9 rounded-full px-3.5 text-[13px]"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>上一页</span>
        </Link>
      ) : (
        <span
          aria-disabled="true"
          className="inline-flex h-9 cursor-not-allowed items-center gap-1 rounded-full border px-3.5 text-[13px] opacity-35"
          style={{
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          <ChevronLeft className="h-4 w-4" />
          <span>上一页</span>
        </span>
      )}

      <div className="hidden items-center gap-1 sm:flex">
        {pageItems.map((item, idx) => {
          if (item === 'ellipsis') {
            return (
              <span
                key={`el-${idx}`}
                className="flex h-9 w-8 items-center justify-center text-[13px]"
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              >
                …
              </span>
            )
          }
          const active = item === currentPage
          return (
            <Link
              prefetch={false}
              key={item}
              href={buildHref(item)}
              aria-current={active ? 'page' : undefined}
              className={`tabular-nums flex h-9 min-w-9 items-center justify-center rounded-full border px-2.5 text-[13px] font-medium transition-colors ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:border-[var(--border)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
              }`}
            >
              {item}
            </Link>
          )
        })}
      </div>

      <span
        className="tabular-nums inline-flex h-9 items-center rounded-full px-3.5 text-[12.5px] font-medium sm:hidden"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        {currentPage} / {totalPages}
      </span>

      {currentPage < totalPages ? (
        <Link
          prefetch={false}
          href={buildHref(currentPage + 1)}
          className="btn-outline h-9 rounded-full px-3.5 text-[13px]"
        >
          <span>下一页</span>
          <ChevronRight className="h-4 w-4" />
        </Link>
      ) : (
        <span
          aria-disabled="true"
          className="inline-flex h-9 cursor-not-allowed items-center gap-1 rounded-full border px-3.5 text-[13px] opacity-35"
          style={{
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          <span>下一页</span>
          <ChevronRight className="h-4 w-4" />
        </span>
      )}
    </nav>
  )
}
