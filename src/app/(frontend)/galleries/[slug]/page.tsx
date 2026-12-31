import { notFound, permanentRedirect } from 'next/navigation'

import { safeDecodeSlug } from '@/lib/payload'
import { buildPassthroughQuery } from '@/lib/reservedSlugs'

export const dynamic = 'force-dynamic'

type LegacyGalleryDetailRedirectProps = {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function LegacyGalleryDetailRedirectPage({
  params,
  searchParams,
}: LegacyGalleryDetailRedirectProps) {
  const [{ slug: rawSlug }, rawQuery] = await Promise.all([params, searchParams])
  const slug = safeDecodeSlug(rawSlug)
  if (!slug) notFound()

  const query = buildPassthroughQuery(rawQuery)
  const target = `/photos/${encodeURIComponent(slug)}`
  permanentRedirect(query ? `${target}?${query}` : target)
}
