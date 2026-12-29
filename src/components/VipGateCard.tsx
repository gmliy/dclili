import { Crown, Lock, LogIn, Ticket } from 'lucide-react'
import Link from 'next/link'

type VipGateCardProps = {
  mode?: 'login_required' | 'vip_required'
  title?: string
  description: string
  isLoggedIn: boolean
  redirectPath?: string
  allowRegistration?: boolean
}

export function VipGateCard({
  mode = 'vip_required',
  title,
  description,
  isLoggedIn,
  redirectPath = '/',
  allowRegistration = true,
}: VipGateCardProps) {
  const isLoginGate = mode === 'login_required'
  const resolvedTitle = title || (isLoginGate ? '登录后免费查看' : 'VIP 专属内容')
  const loginHref = `/login?redirect=${encodeURIComponent(redirectPath)}`
  const registerHref = `/register?redirect=${encodeURIComponent(redirectPath)}`

  return (
    <div
      className="flex flex-col items-center justify-center rounded-[16px] border px-6 py-11 text-center"
      style={{
        backgroundColor: 'var(--surface-subtle)',
        borderColor: 'var(--border)',
      }}
    >
      <div
        className="mb-4 flex h-11 w-11 items-center justify-center rounded-full"
        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
      >
        {isLoginGate ? (
          <LogIn className="h-5 w-5" />
        ) : isLoggedIn ? (
          <Crown className="h-5 w-5" />
        ) : (
          <Lock className="h-5 w-5" />
        )}
      </div>
      <h2 className="text-[17px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
        {resolvedTitle}
      </h2>
      <p className="mt-1.5 max-w-md text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {description}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        {isLoginGate || !isLoggedIn ? (
          <>
            <Link
              prefetch={false}
              href={loginHref}
              className="btn-primary h-10 rounded-full px-5 text-[13px]"
            >
              <LogIn className="h-4 w-4" />
              <span>立即登录</span>
            </Link>
            {allowRegistration && (
              <Link
                prefetch={false}
                href={registerHref}
                className="btn-outline h-10 rounded-full px-5 text-[13px]"
              >
                免费注册账号
              </Link>
            )}
          </>
        ) : (
          <>
            <Link
              prefetch={false}
              href="/vip"
              className="btn-primary h-10 rounded-full px-5 text-[13px]"
            >
              <Crown className="h-4 w-4" />
              <span>开通 VIP 会员</span>
            </Link>
            <Link
              prefetch={false}
              href="/account#vip"
              className="btn-outline h-10 rounded-full px-5 text-[13px]"
            >
              <Ticket className="h-4 w-4" />
              <span>使用兑换码</span>
            </Link>
          </>
        )}
      </div>
    </div>
  )
}
