import { ChevronDown, Lock } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { SubmitForm } from '@/components/SubmitForm'
import { PageHeader } from '@/components/ui/PageHeader'
import { formatDateTime, getCachedCategories, getCurrentUser, getPayloadClient, getSiteSettings } from '@/lib/payload'
import type { Article, Gallery, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '投稿',
  description: '提交原创视频、写真或文章，审核通过后公开展示。',
  alternates: { canonical: '/submit' },
  robots: { index: false, follow: false },
}

const GUIDELINES = [
  '仅限原创或获授权内容，请勿搬运侵权素材。',
  '视频支持 .mp4 / .m3u8 链接；写真支持多图上传（最多 20 张，单张 10MB 以内）。',
  '提交后进入审核队列，通过后自动公开展示。',
  '文章正文使用空行分隔段落。',
]

export default async function SubmitPage() {
  const [user, settings] = await Promise.all([getCurrentUser(), getSiteSettings()])
  const submissionsClosed = settings.allowUserSubmissions === false

  if (submissionsClosed && user?.role !== 'admin') {
    return (
      <div className="mx-auto max-w-[460px] py-12">
        <div className="card-surface p-6 text-center sm:p-8">
          <div
            className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-[8px]"
            style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
          >
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="text-[20px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            暂未开放投稿
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            站点管理员已暂时关闭前台用户投稿功能，请稍后再试。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <Link prefetch={false} href="/" className="btn-primary h-10 px-5 text-[14px]">
              返回首页
            </Link>
            {!user && (
              <Link prefetch={false} href="/login?redirect=/submit" className="btn-outline h-10 px-5 text-[14px]">
                管理员登录
              </Link>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (!user) {
    redirect('/login?redirect=/submit')
  }
  const payload = await getPayloadClient()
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
    <div className="mx-auto max-w-[1040px] space-y-7 pb-8">
      <PageHeader
        title="投稿"
        description="提交原创视频、写真或文章，审核通过后公开展示"
      />

      {submissionsClosed && (
        <div
          className="rounded-[10px] border px-4 py-2.5 text-[12.5px]"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'var(--surface-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          当前已关闭普通用户前台投稿，你正在以管理员身份访问（不受限制）。
        </div>
      )}

      {/* 默认折叠的投稿须知展开条 */}
      <details
        className="group border-b pb-3.5"
        style={{ borderColor: 'var(--border)' }}
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[13.5px] font-medium transition-colors hover:opacity-80 [&::-webkit-details-marker]:hidden">
          <span style={{ color: 'var(--text)' }}>投稿须知</span>
          <ChevronDown
            className="h-4 w-4 shrink-0 transition-transform duration-200 group-open:rotate-180"
            style={{ color: 'var(--text-muted)' }}
          />
        </summary>
        <ol
          className="mt-3 space-y-1.5 text-[12.5px] leading-relaxed"
          style={{ color: 'var(--text-secondary)' }}
        >
          {GUIDELINES.map((line, index) => (
            <li key={index} className="flex gap-2">
              <span className="tabular-nums font-medium" style={{ color: 'var(--text-muted)' }}>
                {index + 1}.
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      </details>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* 主表单区 */}
        <div className="lg:col-span-8">
          <SubmitForm categories={categories} />
        </div>

        {/* 最近投稿 */}
        <aside
          className="border-t pt-7 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0"
          style={{ borderColor: 'var(--border)' }}
        >
          <section className="space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                最近投稿
              </h2>
              <Link
                prefetch={false}
                href="/account?tab=records"
                className="text-[12px] transition-colors hover:text-[var(--text)]"
                style={{ color: 'var(--text-muted)' }}
              >
                全部 →
              </Link>
            </div>

            {recentSubmissions.length === 0 ? (
              <p className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                暂无投稿记录
              </p>
            ) : (
              <ul className="divide-y border-y" style={{ borderColor: 'var(--border)' }}>
                {recentSubmissions.map((item) => (
                  <li
                    key={item.key}
                    className="flex items-start justify-between gap-3 py-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="min-w-0">
                      {item.href ? (
                        <Link
                          prefetch={false}
                          href={item.href}
                          className="line-clamp-1 text-[13px] font-medium hover:underline"
                          style={{ color: 'var(--text)' }}
                        >
                          {item.title}
                        </Link>
                      ) : (
                        <p className="line-clamp-1 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
                          {item.title}
                        </p>
                      )}
                      <p className="tabular-nums mt-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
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
