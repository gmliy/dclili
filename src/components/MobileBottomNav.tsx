'use client'

import { Camera, FileText, Film, Home, User as UserIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

type MobileBottomNavProps = {
  isLoggedIn: boolean
}

export function MobileBottomNav({ isLoggedIn }: MobileBottomNavProps) {
  const pathname = usePathname()

  const tabs = [
    { href: '/', label: '首页', icon: Home },
    { href: '/videos', label: '视频', icon: Film },
    { href: '/photosets', label: '写真', icon: Camera },
    { href: '/articles', label: '文章', icon: FileText },
    { href: isLoggedIn ? '/account' : '/login', label: isLoggedIn ? '我的' : '登录', icon: UserIcon },
  ]

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/'
    if (href === '/photosets') {
      return (
        pathname === '/photosets' ||
        pathname.startsWith('/photosets/') ||
        pathname === '/galleries' ||
        pathname.startsWith('/galleries/')
      )
    }
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  return (
    <nav
      aria-label="移动端底部导航"
      className="glass-bar fixed inset-x-0 bottom-0 z-40 border-t md:hidden"
      style={{
        borderColor: 'var(--border)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="mx-auto grid h-14 max-w-lg grid-cols-5">
        {tabs.map((tab) => {
          const Icon = tab.icon
          const active = isActive(tab.href)
          return (
            <Link
              prefetch={false}
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className="relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] transition-colors"
              style={{
                color: active ? 'var(--text)' : 'var(--text-muted)',
                fontWeight: active ? 600 : 400,
              }}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-6 top-0 h-[2px] rounded-b-full"
                  style={{ backgroundColor: 'var(--text)' }}
                />
              )}
              <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.1 : 1.6} />
              <span>{tab.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
