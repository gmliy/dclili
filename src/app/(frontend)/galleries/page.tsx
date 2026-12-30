import { permanentRedirect } from 'next/navigation'

type GalleriesRedirectProps = {
  searchParams: Promise<{
    category?: string
    tag?: string
    sort?: string
    access?: string
    page?: string
  }>
}

export const dynamic = 'force-dynamic'

export default async function GalleriesPage({ searchParams }: GalleriesRedirectProps) {
  const { category, tag, sort, access, page } = await searchParams
  const params = new URLSearchParams()
  if (category) params.set('category', category)
  if (tag) params.set('tag', tag)
  if (sort) params.set('sort', sort)
  if (access) params.set('access', access)
  if (page) params.set('page', page)
  const query = params.toString()
  permanentRedirect(query ? `/photosets?${query}` : '/photosets')
}
