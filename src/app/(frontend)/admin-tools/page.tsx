import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'

import { AdminToolsClient } from '@/components/AdminToolsClient'
import { getCurrentUser, getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return {
    title: '运营工具箱',
    description: `${siteName} 管理员快捷运营工具箱：待办审核、图集整包上传、视频批量导入、卡密导出、孤儿媒体清理与死链巡检`,
    alternates: { canonical: '/admin-tools' },
    robots: { index: false, follow: false },
  }
}

export default async function AdminToolsPage() {
  const user = await getCurrentUser()
  if (!user) {
    redirect('/login?redirect=/admin-tools')
  }
  if (user.role !== 'admin') {
    notFound()
  }

  return (
    <div className="w-full pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-8">
      <AdminToolsClient adminEmail={user.email} />
    </div>
  )
}
