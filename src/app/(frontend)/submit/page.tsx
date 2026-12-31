import { BookOpen, Inbox, Lock } from 'lucide-react'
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
    <div data-testid="submit-page" className="mx-auto w-full max-w-[1440px] space-y-6 pb-10 lg:pb-8">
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

      <div
        data-testid="submit-layout"
        className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start"
      >
        {/* 左侧主表单卡片 */}
        <section
          data-testid="submit-form-card"
          className="min-w-0 rounded-[12px] border p-5 sm:p-6 lg:p-7"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <SubmitForm categories={categories} />
        </section>

        {/* 右侧辅助栏：上下两张精致卡片（默认展开的投稿须知 + 最近投稿） */}
        <aside
          data-testid="submit-sidebar"
          className="w-full space-y-5 lg:sticky lg:top-[calc(var(--site-header-height,56px)+20px)]"
        >
          {/* 卡片 1：默认展开的投稿须知 */}
          <section
            data-testid="submit-guidelines-card"
            className="rounded-[12px] border p-5"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px]"
                style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              >
                <BookOpen className="h-3.5 w-3.5" strokeWidth={1.8} />
              </span>
              <h2 className="text-[14px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--text)' }}>
                投稿须知
              </h2>
            </div>
            <ol
              className="mt-3.5 space-y-2.5 text-[12.5px] leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {GUIDELINES.map((line, index) => (
                <li key={index} className="flex items-start gap-2">
                  <span
                    className="tabular-nums mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold"
                    style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">{line}</span>
                </li>
              ))}
            </ol>
          </section>

          {/* 卡片 2：最近投稿 */}
          <section
            data-testid="submit-recent-card"
            className="rounded-[12px] border p-5"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div
              className="flex items-center justify-between gap-2 border-b pb-3"
              style={{ borderColor: 'var(--border)' }}
            >
              <h2 className="text-[14px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--text)' }}>
                最近投稿
              </h2>
              <Link
                prefetch={false}
                href="/account?tab=records"
                className="inline-flex min-h-[32px] items-center text-[12px] font-medium transition-colors hover:text-[var(--text)]"
                style={{ color: 'var(--text-muted)' }}
              >
                全部 →
              </Link>
            </div>

            {recentSubmissions.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <span
                  className="mb-3 flex h-10 w-10 items-center justify-center rounded-[10px] border"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <Inbox className="h-4.5 w-4.5" strokeWidth={1.6} />
                </span>
                <p className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  暂无投稿记录
                </p>
                <p className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  提交后的作品将在这里展示审核状态
                </p>
              </div>
            ) : (
              <ul className="mt-1 divide-y" style={{ borderColor: 'var(--border)' }}>
                {recentSubmissions.map((item) => (
                  <li
                    key={item.key}
                    className="flex items-start justify-between gap-3 py-3 last:pb-0"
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
