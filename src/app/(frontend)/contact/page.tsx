import type { Metadata } from 'next'
import Link from 'next/link'

import { Breadcrumb } from '@/components/Breadcrumb'
import { ContactFormClient, type ContactCategory } from '@/components/ContactFormClient'
import { getCurrentUser, getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return {
    title: '联系我们',
    description: `联系 ${siteName} 团队，提交合作咨询、内容建议或版权反馈在线留言。`,
    alternates: { canonical: '/contact' },
  }
}

const VALID_CATEGORIES = new Set<ContactCategory>(['cooperation', 'suggestion', 'copyright', 'other'])

export default async function ContactPage({
  searchParams,
}: {
  searchParams?: Promise<{ type?: string }>
}) {
  const [settings, user, resolvedSearchParams] = await Promise.all([
    getSiteSettings(),
    getCurrentUser(),
    searchParams ?? Promise.resolve({} as { type?: string }),
  ])
  const siteName = settings.siteName || 'DCLILI'
  const rawType = resolvedSearchParams?.type
  const initialCategory: ContactCategory =
    rawType && VALID_CATEGORIES.has(rawType as ContactCategory)
      ? (rawType as ContactCategory)
      : 'suggestion'

  return (
    <div className="mx-auto max-w-[1040px] space-y-8 pb-8">
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '联系我们' },
        ]}
        currentPath="/contact"
        className="mb-2"
      />

      <header className="space-y-2.5 border-b pb-6" style={{ borderColor: 'var(--border)' }}>
        <p
          className="text-[11px] font-medium tracking-[0.18em] uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          CONTACT {siteName}
        </p>
        <h1
          className="text-[24px] font-semibold tracking-tight sm:text-[28px]"
          style={{ color: 'var(--text)' }}
        >
          联系我们与在线留言
        </h1>
        <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          欢迎就合作事宜、内容体验或版权问题给我们留言，每一条信息都会进入后台审核队列并由专人跟进。
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)] lg:items-start lg:gap-8">
        {/* 左侧（移动端顶部）：简明联系说明 */}
        <aside className="space-y-4">
          <div
            className="space-y-4 rounded-[14px] border p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
          >
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
              受理范围
            </h2>
            <ul className="space-y-3 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <li>
                <span className="font-medium" style={{ color: 'var(--text)' }}>
                  合作咨询：
                </span>
                创作者入驻、内容授权、品牌与渠道合作。
              </li>
              <li>
                <span className="font-medium" style={{ color: 'var(--text)' }}>
                  内容建议：
                </span>
                站点功能优化、阅读体验改进与栏目建议。
              </li>
              <li>
                <span className="font-medium" style={{ color: 'var(--text)' }}>
                  版权反馈：
                </span>
                请附带涉及页面的具体链接及权属说明，也可先阅读{' '}
                <Link
                  prefetch={false}
                  href="/dmca"
                  className="underline underline-offset-4 hover:text-[var(--text)]"
                >
                  版权声明
                </Link>
                。
              </li>
            </ul>
          </div>

          <p className="px-1 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            若针对单个视频、图集或文章反馈失效或违规，亦可直接使用对应详情页内的「反馈 / 举报」入口，便于系统自动关联作品。
          </p>
        </aside>

        {/* 主区域：极简在线留言表单 */}
        <div className="min-w-0">
          <ContactFormClient
            initialCategory={initialCategory}
            defaultName={user?.nickname || ''}
            defaultEmail={user?.email || ''}
            isLoggedIn={Boolean(user)}
          />
        </div>
      </div>
    </div>
  )
}
