import type { Metadata } from 'next'
import Link from 'next/link'

import { Breadcrumb } from '@/components/Breadcrumb'
import { getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return {
    title: '版权声明',
    description: `${siteName} 版权声明与 DMCA 侵权处理指引。`,
    alternates: { canonical: '/dmca' },
  }
}

export default async function DmcaPage() {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'

  return (
    <div className="mx-auto max-w-[880px] space-y-8 pb-8">
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '版权声明' },
        ]}
        currentPath="/dmca"
        className="mb-2"
      />

      <header className="space-y-2.5 border-b pb-6" style={{ borderColor: 'var(--border)' }}>
        <p
          className="text-[11px] font-medium tracking-[0.18em] uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          COPYRIGHT &amp; DMCA
        </p>
        <h1
          className="text-[24px] font-semibold tracking-tight sm:text-[28px]"
          style={{ color: 'var(--text)' }}
        >
          版权声明与侵权处理指引
        </h1>
        <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {siteName} 尊重并保护所有创作者与权利人的合法知识产权。
        </p>
      </header>

      <div className="space-y-7 text-[14.5px] leading-[1.85]" style={{ color: 'var(--text-secondary)' }}>
        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            1. 版权立场
          </h2>
          <p>
            本站部分内容来源于用户投稿、创作者合作或公开合规整理。若您认为本站展示的某项图片、视频或文章涉嫌侵犯您的著作权、肖像权或其他合法权益，请依照下方指引向我们提交正式通知，我们将第一时间核查并采取下架、断开链接等必要措施。
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            2. 侵权通知所需信息
          </h2>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>权利人或其合法授权代理人的姓名/机构名称及有效联系邮箱；</li>
            <li>涉嫌侵权内容在本站的具体页面链接（URL）或作品标题；</li>
            <li>能够证明您拥有对应权利的说明材料或首发来源链接；</li>
            <li>关于所提供信息真实、准确的诚信声明。</li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16.5px] font-semibold" style={{ color: 'var(--text)' }}>
            3. 提交渠道与处理时效
          </h2>
          <p>
            请前往{' '}
            <Link
              prefetch={false}
              href="/contact?type=copyright"
              data-testid="dmca-contact-link"
              className="font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
              style={{ color: 'var(--text)' }}
            >
              联系我们 / 在线留言（选择「版权反馈」）
            </Link>{' '}
            提交上述信息。我们在收到完整有效的通知后，通常会在 24 至 72 小时内完成复核与处理，并通过您留下的联系方式反馈结果。
          </p>
        </section>
      </div>
    </div>
  )
}
