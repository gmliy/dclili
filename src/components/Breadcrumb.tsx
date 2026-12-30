import Link from 'next/link'

import { getServerUrl } from '@/lib/payload'
import { buildBreadcrumbJsonLd } from '@/lib/seo'

export type BreadcrumbItem = {
  label: string
  href?: string
}

type BreadcrumbProps = {
  items: BreadcrumbItem[]
  /** 移动端（< 768px）紧凑面包屑项；不传时在 4 级及以上自动省略末尾长标题 */
  mobileItems?: BreadcrumbItem[]
  /** 当前页面路径，用于 BreadcrumbList JSON-LD 中末项的 item URL */
  currentPath?: string
  /** 是否输出 BreadcrumbList JSON-LD（默认 true） */
  includeJsonLd?: boolean
  className?: string
}

export function Breadcrumb({
  items,
  mobileItems,
  currentPath,
  includeJsonLd = true,
  className = 'mb-4',
}: BreadcrumbProps) {
  if (items.length === 0) return null

  const resolvedMobileItems =
    mobileItems && mobileItems.length > 0
      ? mobileItems
      : items.length >= 4
        ? items.slice(0, -1)
        : items

  const jsonLd = includeJsonLd
    ? buildBreadcrumbJsonLd(
        items.map((item, idx) => ({
          name: item.label,
          path: item.href || (idx === items.length - 1 && currentPath ? currentPath : '/'),
        })),
        getServerUrl(),
      )
    : null

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
      )}

      <nav
        aria-label="面包屑导航"
        data-testid="breadcrumb"
        className={`w-full min-w-0 ${className}`}
      >
        {/* PC 与平板端（>= 768px）：标准面包屑，末尾超长自动 truncate 不换行 */}
        <ol
          data-testid="breadcrumb-desktop"
          className="hidden min-w-0 flex-nowrap items-center gap-1.5 text-[13px] leading-none md:flex"
          style={{ color: 'var(--text-muted)' }}
        >
          {items.map((item, idx) => {
            const isLast = idx === items.length - 1
            return (
              <li
                key={`${item.label}-${idx}`}
                className={`flex items-center gap-1.5 ${isLast ? 'min-w-0' : 'shrink-0'}`}
              >
                {idx > 0 && (
                  <span
                    aria-hidden="true"
                    className="shrink-0 select-none text-[12px]"
                    style={{ color: 'var(--border-strong)' }}
                  >
                    /
                  </span>
                )}
                {item.href ? (
                  <Link
                    prefetch={false}
                    href={item.href}
                    className={`py-1 transition-colors hover:text-[var(--text)] ${isLast ? 'truncate font-medium' : 'whitespace-nowrap'}`}
                    style={isLast ? { color: 'var(--text-secondary)' } : undefined}
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className={`py-1 ${isLast ? 'truncate font-medium' : 'whitespace-nowrap'}`}
                    style={isLast ? { color: 'var(--text-secondary)' } : undefined}
                    title={isLast ? item.label : undefined}
                  >
                    {item.label}
                  </span>
                )}
              </li>
            )
          })}
        </ol>

        {/* 手机端（< 768px）：紧凑单行面包屑 */}
        <ol
          data-testid="breadcrumb-mobile"
          className="flex min-w-0 flex-nowrap items-center gap-1.5 text-[12.5px] leading-none md:hidden"
          style={{ color: 'var(--text-muted)' }}
        >
          {resolvedMobileItems.map((item, idx) => {
            const isLast = idx === resolvedMobileItems.length - 1
            return (
              <li
                key={`m-${item.label}-${idx}`}
                className={`flex items-center gap-1.5 ${isLast ? 'min-w-0' : 'shrink-0'}`}
              >
                {idx > 0 && (
                  <span
                    aria-hidden="true"
                    className="shrink-0 select-none text-[11px]"
                    style={{ color: 'var(--border-strong)' }}
                  >
                    /
                  </span>
                )}
                {item.href ? (
                  <Link
                    prefetch={false}
                    href={item.href}
                    className={`py-1 transition-colors hover:text-[var(--text)] ${isLast ? 'truncate font-medium' : 'whitespace-nowrap'}`}
                    style={isLast ? { color: 'var(--text-secondary)' } : undefined}
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className={`py-1 ${isLast ? 'truncate font-medium' : 'whitespace-nowrap'}`}
                    style={isLast ? { color: 'var(--text-secondary)' } : undefined}
                  >
                    {item.label}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      </nav>
    </>
  )
}
