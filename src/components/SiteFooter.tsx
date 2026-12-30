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

const CORE_LINKS = [
  { href: '/photosets', label: '写真' },
  { href: '/videos', label: '视频' },
  { href: '/articles', label: '文章' },
  { href: '/tags', label: '标签' },
  { href: '/vip', label: '会员' },
] as const

export function SiteFooter({
  siteName = 'DCLILI',
  footerText = '视频、高清写真与深度文章综合数字媒体平台',
  isAdmin = false,
  socialLinks = [],
}: SiteFooterProps) {
  const pathname = usePathname()
  const year = new Date().getFullYear()

  // 运营工具箱采用独立工作台布局，隐藏冗余前台大 Footer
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
        className="mx-auto max-w-[1440px] px-4 py-7 sm:px-6 sm:py-8 xl:px-8"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          {/* 极简品牌字标与一句话简介 */}
          <div className="space-y-1">
            <Link
              prefetch={false}
              href="/"
              className="inline-block text-[14px] font-semibold tracking-[0.18em] uppercase transition-opacity hover:opacity-75"
              style={{ color: 'var(--text)' }}
            >
              {siteName}
            </Link>
            {footerText ? (
              <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                {footerText}
              </p>
            ) : null}
          </div>

          {/* 精简核心导航（仅保留常用入口，去除冗余目录墙） */}
          <nav
            aria-label="页脚导航"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {CORE_LINKS.map((item) => (
              <Link
                key={item.href}
                prefetch={false}
                href={item.href}
                className="transition-colors hover:text-[var(--text)]"
              >
                {item.label}
              </Link>
            ))}
            {isAdmin && (
              <>
                <Link
                  href="/admin-tools"
                  prefetch={false}
                  className="font-medium transition-colors hover:text-[var(--text)]"
                  style={{ color: 'var(--text)' }}
                >
                  运营工具
                </Link>
                <Link
                  href="/admin"
                  prefetch={false}
                  className="font-medium transition-colors hover:text-[var(--text)]"
                  style={{ color: 'var(--text)' }}
                >
                  后台
                </Link>
              </>
            )}
          </nav>
        </div>

        {/* 底部极简版权与社媒行 */}
        <div
          className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-5 text-[12px]"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <p className="tabular-nums">© {year} {siteName}. All rights reserved.</p>

          {socialLinks.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {socialLinks.map((social) => (
                <a
                  key={social.href}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer me"
                  className="transition-colors hover:text-[var(--text)]"
                >
                  {social.label}
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </footer>
  )
}
