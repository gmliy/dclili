import type { Metadata } from 'next'
import Link from 'next/link'

import { Breadcrumb } from '@/components/Breadcrumb'
import { getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return {
    title: '隐私政策',
    description: `${siteName} 隐私政策：说明我们如何收集、使用和保护您的个人信息。`,
    alternates: { canonical: '/privacy' },
  }
}

export default async function PrivacyPage() {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'

  return (
    <div className="mx-auto max-w-[880px] space-y-8 pb-8">
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '隐私政策' },
        ]}
        currentPath="/privacy"
        className="mb-2"
      />

      <header className="space-y-2.5 border-b pb-6" style={{ borderColor: 'var(--border)' }}>
        <p
          className="text-[11px] font-medium tracking-[0.18em] uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          PRIVACY POLICY
        </p>
        <h1
          className="text-[24px] font-semibold tracking-tight sm:text-[28px]"
          style={{ color: 'var(--text)' }}
        >
          隐私政策
        </h1>
        <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
          生效与更新日期：2026 年
        </p>
      </header>

      <div className="space-y-7 text-[14.5px] leading-[1.85]" style={{ color: 'var(--text-secondary)' }}>
        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            1. 我们收集的信息
          </h2>
          <p>
            当您访问 {siteName}、注册账号、收藏内容、发表评论或通过在线表单提交反馈时，我们仅在提供对应服务所必需的最小范围内收集信息，包括：您主动提供的电子邮箱、昵称、头像、留言内容，以及维持站点安全与防刷所需的基础访问日志（如请求时间、IP 限流记录与浏览器类型）。
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            2. Cookie 与本地存储
          </h2>
          <p>
            我们使用必要的 Cookie 与浏览器本地存储（LocalStorage）来维持您的登录会话、记住深色/浅色主题偏好、保存图集浏览进度以及避免重复弹出站点公告。您可随时在浏览器设置中清除或限制 Cookie，但部分依赖登录态的功能可能因此受限。
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            3. 信息的使用与保护
          </h2>
          <p>
            我们不会向无关第三方出售或出租您的个人资料。您提交的信息仅用于账号鉴权、会员权益核验、互动消息通知、反垃圾防护与改进站点体验。密码均采用单向加密存储，关键传输过程全程采用 HTTPS 加密保护。
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            4. 您的权利与联系方式
          </h2>
          <p>
            您可以随时在个人中心修改资料、清理浏览历史或管理收藏记录。如您希望查询、更正或申请删除与您相关的个人信息，请通过{' '}
            <Link
              prefetch={false}
              href="/contact"
              className="font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
              style={{ color: 'var(--text)' }}
            >
              联系我们 / 在线留言
            </Link>{' '}
            与我们取得联系，我们将在核验身份后尽快处理。
          </p>
        </section>
      </div>
    </div>
  )
}
