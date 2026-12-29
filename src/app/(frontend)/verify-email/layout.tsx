import type { Metadata } from 'next'
import type React from 'react'

import { getSiteSettings } from '@/lib/payload'
import { buildPageMetadata } from '@/lib/seo'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return buildPageMetadata({
    title: '验证邮箱',
    description: '验证你的注册邮箱以激活账号登录权限。',
    path: '/verify-email',
    noindex: true,
    follow: false,
    settings,
  })
}

export default function VerifyEmailLayout({ children }: { children: React.ReactNode }) {
  return children
}
