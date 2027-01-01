import { Lock } from 'lucide-react'
import Link from 'next/link'
import type { Metadata } from 'next'

import { RegisterClient } from '@/components/RegisterClient'
import { getSiteSettings } from '@/lib/payload'
import { buildPageMetadata } from '@/lib/seo'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return buildPageMetadata({
    title: '注册新账号',
    description: '创建新账号，开启收藏、评论与 VIP 会员服务',
    path: '/register',
    noindex: true,
    follow: false,
    settings,
  })
}

export default async function RegisterPage() {
  const settings = await getSiteSettings()

  if (settings.allowRegistration === false) {
    return (
      <div className="mx-auto max-w-[420px] py-12">
      <div
        className="card-surface p-6 text-center sm:p-8"
      >
        <div
          className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-[8px]"
          style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
        >
          <Lock className="h-5 w-5" />
        </div>
        <h1 className="text-[20px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
          暂未开放新用户注册
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          站点管理员已暂时关闭公开注册，已有账号的用户仍可正常登录使用。
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Link prefetch={false} href="/login" className="btn-primary h-10 px-5 text-[14px]">
            前往登录
          </Link>
          <Link prefetch={false} href="/" className="btn-outline h-10 px-5 text-[14px]">
            返回首页
          </Link>
        </div>
      </div>
      </div>
    )
  }

  return <RegisterClient requireEmailVerification={settings.requireEmailVerification === true} />
}
