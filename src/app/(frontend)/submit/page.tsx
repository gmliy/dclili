import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { SubmitForm } from '@/components/SubmitForm'
import { PageHeader } from '@/components/ui/PageHeader'
import { formatDateTime, getCachedCategories, getCurrentUser, getPayloadClient } from '@/lib/payload'
import type { Article, Gallery, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '创作投稿',
  description: '提交原创视频、高清写真图集或深度专栏文章草稿，审核通过后展示于前台与创作者主页。',
  alternates: { canonical: '/submit' },
  robots: { index: false, follow: false },
}

const GUIDELINES = [
  '内容原创性：仅限原创或获授权的影像及文字内容，请勿搬运侵权素材。',
  '画质与格式：视频支持 .m3u8 或 .mp4 直链；图集/写真支持多图上传（最多 20 张，单张 10MB 以内）。',
  '审核与发布：提交后将进入待审核队列，管理员通过后自动展示到前台与你的创作者主页。',
  '排版建议：文章正文使用空行分隔段落，简洁标题更易获得首页编辑精选推荐。',
]

export default async function SubmitPage() {
  const [user, payload] = await Promise.all([getCurrentUser(), getPayloadClient()])
  if (!user) {
    redirect('/login?redirect=/submit')
  }
  const [cachedCategories, myVideosRes, myGalleriesRes, myArticlesRes] = await Promise.all([
    getCachedCategories(),
    payload.find({
      collection: 'videos',
      where: { author: { equals: user.id } },
      sort: '-createdAt',
      limit: 5,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, status: true, createdAt: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'galleries',
      where: { author: { equals: user.id } },
      sort: '-createdAt',
      limit: 5,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, status: true, galleryType: true, createdAt: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'articles',
      where: { author: { equals: user.id } },
      sort: '-createdAt',
      limit: 5,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, status: true, createdAt: true } as never,
      overrideAccess: true,
    }),
  ])

  const categories = cachedCategories.slice(0, 50).map((cat) => ({
    id: cat.id,
    name: cat.name,
  }))

  const recentSubmissions = [
    ...(myVideosRes.docs as Video[]).map((v) => ({
      key: `v-${v.id}`,
      typeLabel: '视频',
      title: v.title,
      status: v.status,
      href: v.status === 'published' && v.slug ? `/videos/${encodeURIComponent(v.slug)}` : null,
      createdAt: v.createdAt || '',
    })),
    ...(myGalleriesRes.docs as Gallery[]).map((g) => ({
      key: `g-${g.id}`,
      typeLabel: g.galleryType === 'portrait' ? '写真' : '图集',
      title: g.title,
      status: g.status,
      href: g.status === 'published' && g.slug ? `/galleries/${encodeURIComponent(g.slug)}` : null,
      createdAt: g.createdAt || '',
    })),
    ...(myArticlesRes.docs as Article[]).map((a) => ({
      key: `a-${a.id}`,
      typeLabel: '文章',
      title: a.title,
      status: a.status,
      href: a.status === 'published' && a.slug ? `/articles/${encodeURIComponent(a.slug)}` : null,
      createdAt: a.createdAt || '',
    })),
  ]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5)

  return (
    <div className="mx-auto max-w-[1160px] space-y-8 pb-6">
      <PageHeader
        title="创作投稿"
        description="发布高品质视频、高清写真图集与专栏文章，提交后经管理员审核即可自动上线"
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* 左侧主表单区（65%） */}
        <div className="lg:col-span-8">
          <SubmitForm categories={categories} />
        </div>

        {/* 右侧规范与最近投稿状态（35%） */}
        <aside className="space-y-6 lg:col-span-4">
          <section
            className="rounded-[8px] border p-5"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
            }}
          >
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              投稿规范与审核说明
            </h2>
            <ol className="mt-3.5 space-y-2.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {GUIDELINES.map((line, index) => (
                <li key={index} className="flex gap-2">
                  <span className="tabular-nums font-semibold" style={{ color: 'var(--text)' }}>
                    {index + 1}.
                  </span>
                  <span>{line}</span>
                </li>
              ))}
            </ol>
          </section>

          <section
            className="rounded-[8px] border p-5"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                最近投稿记录
              </h2>
              <Link
                prefetch={false}
                href="/account?tab=records"
                className="text-xs font-medium transition-opacity hover:opacity-70"
                style={{ color: 'var(--text-muted)' }}
              >
                全部记录 →
              </Link>
            </div>

            {recentSubmissions.length === 0 ? (
              <p className="mt-4 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                暂无投稿记录，完成左侧表单即可发布你的第一篇作品。
              </p>
            ) : (
              <ul className="mt-4 divide-y" style={{ borderColor: 'var(--border)' }}>
                {recentSubmissions.map((item) => (
                  <li
                    key={item.key}
                    className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="min-w-0">
                      {item.href ? (
                        <Link
                          prefetch={false}
                          href={item.href}
                          className="line-clamp-1 text-xs font-medium hover:underline"
                          style={{ color: 'var(--text)' }}
                        >
                          {item.title}
                        </Link>
                      ) : (
                        <p className="line-clamp-1 text-xs font-medium" style={{ color: 'var(--text)' }}>
                          {item.title}
                        </p>
                      )}
                      <p className="tabular-nums mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {item.typeLabel} · {formatDateTime(item.createdAt)}
                      </p>
                    </div>
                    <span
                      className="shrink-0 rounded-[4px] px-2 py-0.5 text-[11px] font-medium"
                      style={
                        item.status === 'published'
                          ? { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                          : { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }
                      }
                    >
                      {item.status === 'published' ? '已发布' : '审核中'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
