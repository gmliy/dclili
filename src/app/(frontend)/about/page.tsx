import type { Metadata } from 'next'
import Link from 'next/link'

import { Breadcrumb } from '@/components/Breadcrumb'
import { getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return {
    title: '关于本站',
    description: `了解 ${siteName} 的内容定位、视觉呈现标准以及联系与反馈方式。`,
    alternates: { canonical: '/about' },
  }
}

export default async function AboutPage() {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  const tagline = settings.siteTagline || '视频、高清写真与深度文章综合数字媒体平台'

  return (
    <div className="mx-auto max-w-[880px] space-y-8 pb-8">
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '关于本站' },
        ]}
        currentPath="/about"
        className="mb-2"
      />

      <header className="space-y-2.5 border-b pb-6" style={{ borderColor: 'var(--border)' }}>
        <p
          className="text-[11px] font-medium tracking-[0.18em] uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          ABOUT {siteName}
        </p>
        <h1
          className="text-[24px] font-semibold tracking-tight sm:text-[28px]"
          style={{ color: 'var(--text)' }}
        >
          关于本站
        </h1>
        <p className="text-[14px] leading-relaxed sm:text-[15px]" style={{ color: 'var(--text-secondary)' }}>
          {tagline}
        </p>
      </header>

      <div className="space-y-8 text-[14.5px] leading-[1.85]" style={{ color: 'var(--text-secondary)' }}>
        <section className="space-y-3">
          <h2 className="text-[17px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            站点简介
          </h2>
          <p>
            {siteName} 致力于打造克制、纯净、高质感的视觉与内容浏览空间。我们专注于汇集高清人像写真、精选影像视频与深度专题文章，摒弃冗余干扰与浮躁堆砌，让每一组作品都以清晰、专注的方式呈现。
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-[17px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            内容定位
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div
              className="rounded-[12px] border p-4"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
            >
              <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                高清写真与图集
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                支持单张沉浸浏览、连看与缩略图一览，兼顾移动端与桌面端阅读手感。
              </p>
            </div>
            <div
              className="rounded-[12px] border p-4"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
            >
              <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                精选影像视频
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                清晰稳定的流畅播放体验，配合合集、标签与创作者维度快速检索。
              </p>
            </div>
            <div
              className="rounded-[12px] border p-4"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
            >
              <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                深度专题文章
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                聚焦视觉美学、创作幕后与实用专题，提供安静舒适的长文阅读排版。
              </p>
            </div>
          </div>
        </section>

        <section
          className="space-y-3 rounded-[14px] border p-5 sm:p-6"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <h2 className="text-[17px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            联系与反馈
          </h2>
          <p>
            如果您有合作咨询、内容建议、资源异常反馈或版权相关事宜，欢迎前往{' '}
            <Link
              prefetch={false}
              href="/contact"
              data-testid="about-contact-link"
              className="font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
              style={{ color: 'var(--text)' }}
            >
              联系我们 / 在线留言
            </Link>{' '}
            页面提交信息，我们会及时查收并跟进处理。
          </p>
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            如需查阅站点规范与合规指引，也可浏览{' '}
            <Link prefetch={false} href="/privacy" className="underline underline-offset-4 hover:text-[var(--text)]">
              隐私政策
            </Link>
            、{' '}
            <Link prefetch={false} href="/terms" className="underline underline-offset-4 hover:text-[var(--text)]">
              服务条款
            </Link>{' '}
            与{' '}
            <Link prefetch={false} href="/dmca" className="underline underline-offset-4 hover:text-[var(--text)]">
              版权声明
            </Link>
            。
          </p>
        </section>
      </div>
    </div>
  )
}
