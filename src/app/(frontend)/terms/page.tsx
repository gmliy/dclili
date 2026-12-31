import type { Metadata } from 'next'
import Link from 'next/link'

import { Breadcrumb } from '@/components/Breadcrumb'
import { getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return {
    title: '服务条款',
    description: `${siteName} 服务条款：使用本站点服务前请阅读相关账号、内容与行为规范。`,
    alternates: { canonical: '/terms' },
  }
}

export default async function TermsPage() {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'

  return (
    <div className="mx-auto max-w-[880px] space-y-8 pb-8">
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '服务条款' },
        ]}
        currentPath="/terms"
        className="mb-2"
      />

      <header className="space-y-2.5 border-b pb-6" style={{ borderColor: 'var(--border)' }}>
        <p
          className="text-[11px] font-medium tracking-[0.18em] uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          TERMS OF SERVICE
        </p>
        <h1
          className="text-[24px] font-semibold tracking-tight sm:text-[28px]"
          style={{ color: 'var(--text)' }}
        >
          服务条款
        </h1>
        <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
          生效与更新日期：2026 年
        </p>
      </header>

      <div className="space-y-7 text-[14.5px] leading-[1.85]" style={{ color: 'var(--text-secondary)' }}>
        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            1. 接受条款
          </h2>
          <p>
            访问或使用 {siteName} 提供的网页浏览、账号注册、互动评论及会员服务，即表示您已阅读并同意遵守本服务条款以及本站发布的各项补充规则。
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            2. 账号与行为规范
          </h2>
          <p>
            您应妥善保管自己的登录凭证，并对账号下的所有操作负责。使用本站时不得发布违法违规、侵犯他人合法权益、恶意刷屏或传播垃圾广告的内容，不得通过自动化爬虫、高频并发脚本等方式干扰站点正常运行。
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            3. 内容使用与会员服务
          </h2>
          <p>
            本站展示的图片、视频、文章及界面设计仅供个人合法欣赏与学习交流，未经权利人授权不得用于商业再分发或二次转售。数字会员权益自开通或兑换生效起按对应周期提供服务，具体说明以会员页面实时公示为准。
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            4. 免责声明与条款变更
          </h2>
          <p>
            我们尽力保障站点服务的连续与稳定，但对于因不可抗力、网络波动或第三方基础设施故障导致的服务中断不承担额外赔偿责任。我们可能根据业务演进适时修订本条款，更新后将在本页公布。如有疑问，请前往{' '}
            <Link
              prefetch={false}
              href="/contact"
              className="font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
              style={{ color: 'var(--text)' }}
            >
              联系我们 / 在线留言
            </Link>{' '}
            反馈。
          </p>
        </section>
      </div>
    </div>
  )
}
