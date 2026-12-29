import type { Metadata } from 'next'
import type React from 'react'

import { getSiteSettings } from '@/lib/payload'
import { buildPageMetadata } from '@/lib/seo'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return buildPageMetadata({
    title: '重置密码',
    description: '为你的账号设置新的登录密码。',
    path: '/reset-password',
    noindex: true,
    follow: false,
    settings,
  })
}

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return children
}
