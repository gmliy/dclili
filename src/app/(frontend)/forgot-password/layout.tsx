import type { Metadata } from 'next'
import type React from 'react'

import { getSiteSettings } from '@/lib/payload'
import { buildPageMetadata } from '@/lib/seo'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return buildPageMetadata({
    title: '找回密码',
    description: '通过注册邮箱找回并重置你的账号登录密码。',
    path: '/forgot-password',
    noindex: true,
    follow: false,
    settings,
  })
}

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return children
}
