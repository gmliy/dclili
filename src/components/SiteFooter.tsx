'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

type SocialLinkItem = {
  label: string
  href: string
}

type SiteFooterProps = {
  siteName?: string
  footerText?: string
  isAdmin?: boolean
  socialLinks?: SocialLinkItem[]
}

const LEGAL_LINKS = [
  { href: '/about', label: '关于本站', external: false },
  { href: '/privacy', label: '隐私政策', external: false },
  { href: '/terms', label: '服务条款', external: false },
  { href: '/dmca', label: '版权声明', external: false },
  { href: '/feed.xml', label: 'RSS', external: true },
] as const

export function SiteFooter({
  siteName = 'DCLILI',
  footerText = '视频、高清写真与深度文章综合数字媒体平台',
}: SiteFooterProps) {
  const pathname = usePathname()
  const year = new Date().getFullYear()

  // 运营工具箱采用独立工作台布局，隐藏冗余前台页脚
  if (pathname?.startsWith('/admin-tools')) {
    return null
  }

  return (
    <footer
      className="mt-14 border-t sm:mt-16"
      style={{
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--border)',
      }}
    >
      <div
        data-testid="site-footer-inner"
        className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-7 xl:px-8"
      >
        {/* 第一行：左品牌与简短定位语，右横向轻量说明链接 */}
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
            <Link
              prefetch={false}
              href="/"
              className="inline-block shrink-0 text-[13.5px] font-semibold tracking-[0.18em] uppercase transition-opacity hover:opacity-75"
              style={{ color: 'var(--text)' }}
            >
              {siteName}
            </Link>
            {footerText ? (
              <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {footerText}
              </p>
            ) : null}
          </div>

          <nav
            aria-label="站点说明与订阅"
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] sm:gap-x-5"
            style={{ color: 'var(--text-secondary)' }}
          >
            {LEGAL_LINKS.map((item) =>
              item.external ? (
                <a
                  key={item.href}
                  href={item.href}
                  className="whitespace-nowrap transition-colors hover:text-[var(--text)]"
                >
                  {item.label}
                </a>
              ) : (
                <Link
                  key={item.href}
                  prefetch={false}
                  href={item.href}
                  className="whitespace-nowrap transition-colors hover:text-[var(--text)]"
                >
                  {item.label}
                </Link>
              ),
            )}
          </nav>
        </div>

        {/* 第二行：细分割线下方，左版权声明，右轻灰 Sitemap */}
        <div
          className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t pt-4 text-[12px]"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <p className="tabular-nums">
            © {year} {siteName}. All rights reserved.
          </p>
          <a
            href="/sitemap.xml"
            className="transition-colors hover:text-[var(--text-secondary)]"
            style={{ color: 'var(--text-muted)' }}
          >
            Sitemap
          </a>
        </div>
      </div>
    </footer>
  )
}
