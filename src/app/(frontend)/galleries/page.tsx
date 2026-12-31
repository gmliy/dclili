import { permanentRedirect } from 'next/navigation'

import { buildPassthroughQuery } from '@/lib/reservedSlugs'

export const dynamic = 'force-dynamic'

type GalleriesRedirectProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function LegacyGalleriesRedirectPage({ searchParams }: GalleriesRedirectProps) {
  const rawQuery = await searchParams
  const query = buildPassthroughQuery(rawQuery)
  permanentRedirect(query ? `/photos?${query}` : '/photos')
}
