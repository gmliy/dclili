import type { Metadata } from 'next'

import { LoginClient } from '@/components/LoginClient'
import { getSiteSettings } from '@/lib/payload'
import { buildPageMetadata } from '@/lib/seo'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return buildPageMetadata({
    title: '账号登录',
    description: '登录您的账号以访问收藏、点赞与 VIP 专属内容',
    path: '/login',
    noindex: true,
    follow: false,
    settings,
  })
}

export default async function LoginPage() {
  const settings = await getSiteSettings()
  return <LoginClient allowRegistration={settings.allowRegistration !== false} />
}
