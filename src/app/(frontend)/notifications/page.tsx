import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { NotificationsClient } from '@/components/NotificationsClient'
import { PageHeader } from '@/components/ui/PageHeader'
import { formatDateTime, getCurrentUser, getPayloadClient } from '@/lib/payload'
import { sanitizeHref } from '@/lib/security'
import type { Notification } from '@/payload-types'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '消息通知',
  description: '查看系统公告、评论回复、互动提醒与 VIP 会员状态通知。',
  alternates: { canonical: '/notifications' },
  robots: { index: false, follow: false },
}

export default async function NotificationsPage() {
  const [user, payload] = await Promise.all([getCurrentUser(), getPayloadClient()])
  if (!user) {
    redirect('/login?redirect=/notifications')
  }
  const res = await payload.find({
    collection: 'notifications',
    where: { recipient: { equals: user.id } },
    sort: '-createdAt',
    limit: 50,
    pagination: false,
    depth: 0,
    select: {
      type: true,
      title: true,
      message: true,
      link: true,
      read: true,
      createdAt: true,
    } as never,
    overrideAccess: true,
  })

  const items = (res.docs as Notification[]).map((doc) => ({
    id: doc.id,
    type: doc.type,
    title: doc.title,
    message: doc.message || '',
    link: sanitizeHref(doc.link, ''),
    read: Boolean(doc.read),
    createdAt: formatDateTime(doc.createdAt),
  }))

  return (
    <div className="mx-auto max-w-[960px] space-y-6 pb-6">
      <PageHeader title="消息通知" description="查看评论回复、关注动态、VIP 权益与系统通知" />
      <NotificationsClient initialItems={items} />
    </div>
  )
}
