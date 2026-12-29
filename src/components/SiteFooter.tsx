import Link from 'next/link'

import { ThemeSegmentedControl } from '@/components/ThemeToggle'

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

export function SiteFooter({
  siteName = 'DCLILI',
  footerText = '视频、高清写真与深度文章综合数字媒体平台',
  isAdmin = false,
  socialLinks = [],
}: SiteFooterProps) {
  const year = new Date().getFullYear()

  return (
    <footer
      className="cv-auto mt-16 border-t sm:mt-20"
      style={{
        backgroundColor: 'var(--bg-subtle)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="mx-auto max-w-[1400px] px-4 py-10 sm:px-6 lg:px-8 lg:py-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          {/* 品牌与简介 */}
          <div className="space-y-2.5 md:col-span-5">
            <Link
              prefetch={false}
              href="/"
              className="inline-block text-[15px] font-semibold tracking-[0.16em] uppercase transition-opacity hover:opacity-80"
              style={{ color: 'var(--text)' }}
            >
              {siteName}
            </Link>
            <p className="max-w-sm text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {footerText}
            </p>
            <div className="pt-2">
              <ThemeSegmentedControl compact />
            </div>
          </div>

          {/* 频道导航 */}
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:col-span-7">
            <div className="space-y-2.5">
              <h2 className="text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                内容频道
              </h2>
              <ul className="space-y-1.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                <li>
                  <Link prefetch={false} href="/videos" className="transition-colors hover:text-[var(--text)]">
                    视频频道
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/photosets" className="transition-colors hover:text-[var(--text)]">
                    高清写真
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/galleries" className="transition-colors hover:text-[var(--text)]">
                    精选图集
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/articles" className="transition-colors hover:text-[var(--text)]">
                    专栏文章
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <h2 className="text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                发现与社区
              </h2>
              <ul className="space-y-1.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                <li>
                  <Link prefetch={false} href="/explore" className="transition-colors hover:text-[var(--text)]">
                    探索广场
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/series" className="transition-colors hover:text-[var(--text)]">
                    专题合集
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/creators" className="transition-colors hover:text-[var(--text)]">
                    创作者广场
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/categories" className="transition-colors hover:text-[var(--text)]">
                    全部分类
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/tags" className="transition-colors hover:text-[var(--text)]">
                    热门标签
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <h2 className="text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                会员与服务
              </h2>
              <ul className="space-y-1.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                <li>
                  <Link prefetch={false} href="/vip" className="transition-colors hover:text-[var(--text)]">
                    VIP 会员中心
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/submit" className="transition-colors hover:text-[var(--text)]">
                    创作者投稿
                  </Link>
                </li>
                <li>
                  <Link prefetch={false} href="/search" className="transition-colors hover:text-[var(--text)]">
                    全站搜索
                  </Link>
                </li>
                <li>
                  <a href="/feed.xml" className="transition-colors hover:text-[var(--text)]">
                    RSS 订阅
                  </a>
                </li>
                {isAdmin && (
                  <>
                    <li>
                      <Link href="/admin-tools" prefetch={false} className="font-medium transition-colors hover:underline" style={{ color: 'var(--text)' }}>
                        运营工具箱
                      </Link>
                    </li>
                    <li>
                      <Link href="/admin" prefetch={false} className="font-medium transition-colors hover:underline" style={{ color: 'var(--text)' }}>
                        管理后台
                      </Link>
                    </li>
                  </>
                )}
              </ul>
            </div>
          </div>
        </div>

        {/* 底部版权 */}
        <div
          className="mt-8 flex flex-col items-start justify-between gap-3 border-t pt-6 text-[12px] sm:flex-row sm:items-center"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <p>© {year} {siteName}. All rights reserved.</p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link prefetch={false} href="/account" className="transition-colors hover:text-[var(--text)]">
              个人中心
            </Link>
            <Link prefetch={false} href="/vip" className="transition-colors hover:text-[var(--text)]">
              会员权益与说明
            </Link>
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
        </div>
      </div>
    </footer>
  )
}
