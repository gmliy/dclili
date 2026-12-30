import type { Metadata } from 'next'

import { TagsExplorerClient } from '@/components/TagsExplorerClient'
import { getServerUrl, getSiteSettings } from '@/lib/payload'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import { getTagChannelStats } from '@/lib/taxonomyStats'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: TagsPageProps): Promise<Metadata> {
  const [{ channel }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const hasChannel = Boolean(channel && channel !== 'all')
  return buildPageMetadata({
    title: '标签',
    description: '通过标签快速发现感兴趣的高清视频、人像写真、图集与专栏文章。',
    path: '/tags',
    noindex: hasChannel,
    follow: true,
    settings,
  })
}


type TagsPageProps = {
  searchParams: Promise<{ channel?: string }>
}

export default async function TagsPage({ searchParams }: TagsPageProps) {
  const [{ channel }, tags] = await Promise.all([searchParams, getTagChannelStats()])
  const initialChannel =
    channel === 'videos' || channel === 'galleries' || channel === 'articles' ? channel : 'all'

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '标签', path: '/tags' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: '标签',
    description: '通过标签快速发现感兴趣的高清视频、人像写真、图集与专栏文章',
    path: '/tags',
    items: tags.map((t) => ({ name: t.name, path: `/tags/${encodeURIComponent(t.slug)}` })),
    baseUrl,
  })

  return (
    <div className="mx-auto w-full max-w-[1200px]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([breadcrumbJsonLd, collectionJsonLd]).replace(/</g, '\\u003c') }}
      />
      <TagsExplorerClient tags={tags} initialChannel={initialChannel} />
    </div>
  )
}
