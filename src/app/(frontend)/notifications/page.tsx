import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { NotificationsClient } from '@/components/NotificationsClient'
import { PageHeader } from '@/components/ui/PageHeader'
import { formatDateTime, getCurrentUser, getPayloadClient } from '@/lib/payload'
import { sanitizeHref } from '@/lib/security'
import type { Article, Comment, Gallery, Notification, Video } from '@/payload-types'

const RAW_TARGET_REF_RE = /\b(videos|galleries|articles|comments)#(\d+)\b/g

type ResolvedTargetInfo = {
  label: string
  href: string | null
}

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

  const docs = res.docs as Notification[]

  // 解析历史举报通知中残留的内部引用（如 galleries#180 / videos#12 / articles#5），替换为真实作品标题并支持直达
  const videoIds = new Set<number>()
  const galleryIds = new Set<number>()
  const articleIds = new Set<number>()
  const commentIds = new Set<number>()

  for (const doc of docs) {
    const combined = `${doc.title || ''} ${doc.message || ''}`
    for (const match of combined.matchAll(RAW_TARGET_REF_RE)) {
      const kind = match[1]
      const id = Number(match[2])
      if (!Number.isInteger(id) || id <= 0) continue
      if (kind === 'videos') videoIds.add(id)
      else if (kind === 'galleries') galleryIds.add(id)
      else if (kind === 'articles') articleIds.add(id)
      else if (kind === 'comments') commentIds.add(id)
    }
  }

  const [videosRes, galleriesRes, articlesRes, commentsRes] = await Promise.all([
    videoIds.size > 0
      ? payload.find({
          collection: 'videos',
          where: { id: { in: Array.from(videoIds) } },
          limit: videoIds.size,
          pagination: false,
          depth: 0,
          select: { title: true, slug: true } as never,
          overrideAccess: true,
        })
      : Promise.resolve({ docs: [] }),
    galleryIds.size > 0
      ? payload.find({
          collection: 'galleries',
          where: { id: { in: Array.from(galleryIds) } },
          limit: galleryIds.size,
          pagination: false,
          depth: 0,
          select: { title: true, slug: true } as never,
          overrideAccess: true,
        })
      : Promise.resolve({ docs: [] }),
    articleIds.size > 0
      ? payload.find({
          collection: 'articles',
          where: { id: { in: Array.from(articleIds) } },
          limit: articleIds.size,
          pagination: false,
          depth: 0,
          select: { title: true, slug: true } as never,
          overrideAccess: true,
        })
      : Promise.resolve({ docs: [] }),
    commentIds.size > 0
      ? payload.find({
          collection: 'comments',
          where: { id: { in: Array.from(commentIds) } },
          limit: commentIds.size,
          pagination: false,
          depth: 0,
          select: { content: true } as never,
          overrideAccess: true,
        })
      : Promise.resolve({ docs: [] }),
  ])

  const resolvedMap = new Map<string, ResolvedTargetInfo>()
  for (const v of videosRes.docs as Video[]) {
    resolvedMap.set(`videos#${v.id}`, {
      label: v.title ? `《${v.title}》` : '视频作品',
      href: v.slug ? `/videos/${encodeURIComponent(v.slug)}` : null,
    })
  }
  for (const g of galleriesRes.docs as Gallery[]) {
    resolvedMap.set(`galleries#${g.id}`, {
      label: g.title ? `《${g.title}》` : '写真/图集作品',
      href: g.slug ? `/galleries/${encodeURIComponent(g.slug)}` : null,
    })
  }
  for (const a of articlesRes.docs as Article[]) {
    resolvedMap.set(`articles#${a.id}`, {
      label: a.title ? `《${a.title}》` : '专栏文章',
      href: a.slug ? `/articles/${encodeURIComponent(a.slug)}` : null,
    })
  }
  for (const c of commentsRes.docs as Comment[]) {
    const snippet = (c.content || '').trim().slice(0, 30)
    resolvedMap.set(`comments#${c.id}`, {
      label: snippet ? `评论「${snippet}」` : '用户评论',
      href: null,
    })
  }

  const FALLBACK_TYPE_LABEL: Record<string, string> = {
    videos: '相关视频作品',
    galleries: '相关写真/图集作品',
    articles: '相关专栏文章',
    comments: '相关评论',
  }

  const items = docs.map((doc) => {
    let resolvedHref: string | null = null
    const replaceRefs = (text: string) =>
      text.replace(RAW_TARGET_REF_RE, (_full, kind: string, idStr: string) => {
        const key = `${kind}#${idStr}`
        const hit = resolvedMap.get(key)
        if (hit) {
          if (!resolvedHref && hit.href) resolvedHref = hit.href
          return hit.label
        }
        return FALLBACK_TYPE_LABEL[kind] || '相关内容'
      })

    const title = replaceRefs(doc.title || '')
    const message = replaceRefs(doc.message || '')
    const rawLink = sanitizeHref(doc.link, '')
    const link =
      resolvedHref && (!rawLink || rawLink === '/admin/collections/reports')
        ? resolvedHref
        : rawLink

    return {
      id: doc.id,
      type: doc.type,
      title,
      message,
      link,
      read: Boolean(doc.read),
      createdAt: formatDateTime(doc.createdAt),
    }
  })

  return (
    <div className="mx-auto max-w-[960px] space-y-6 pb-6">
      <PageHeader title="消息通知" description="查看评论回复、关注动态、VIP 权益与系统通知" />
      <NotificationsClient initialItems={items} />
    </div>
  )
}
