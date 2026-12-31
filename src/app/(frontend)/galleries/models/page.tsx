import { permanentRedirect } from 'next/navigation'

import { buildPassthroughQuery } from '@/lib/reservedSlugs'

export const dynamic = 'force-dynamic'

type LegacyGalleryModelsRedirectProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function LegacyGalleryModelsRedirectPage({
  searchParams,
}: LegacyGalleryModelsRedirectProps) {
  const rawQuery = await searchParams
  const query = buildPassthroughQuery(rawQuery)
  permanentRedirect(query ? `/photos/models?${query}` : '/photos/models')
}
