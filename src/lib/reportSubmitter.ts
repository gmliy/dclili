import type { Payload } from 'payload'

import { isSafeEmailAddress, parseContactMessageDetails } from '@/lib/reportLabels'

export type ContentCollection = 'videos' | 'galleries' | 'articles'

export const CONTENT_COLLECTIONS = new Set<ContentCollection>(['videos', 'galleries', 'articles'])

export const CHANNEL_LABELS: Record<ContentCollection, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
}

type ReporterRef =
  | number
  | string
  | {
      id?: number | string | null
      email?: string | null
    }
  | null
  | undefined

export type ResolvedReportSubmitter = {
  isRegisteredUser: boolean
  email: string | null
}

export async function resolveReportSubmitter(
  reporter: unknown,
  details: string,
  payload?: Payload | null,
): Promise<ResolvedReportSubmitter> {
  const ref = reporter as ReporterRef
  const parsed = parseContactMessageDetails(details)

  let hasReporter = false
  let reporterEmail: string | null = null
  let reporterId: number | null = null

  if (ref && typeof ref === 'object') {
    if (ref.id !== undefined && ref.id !== null && String(ref.id).trim() !== '') {
      hasReporter = true
      const idNum = Number(ref.id)
      if (Number.isFinite(idNum) && idNum > 0) {
        reporterId = idNum
      }
    }
    if (typeof ref.email === 'string' && isSafeEmailAddress(ref.email)) {
      hasReporter = true
      reporterEmail = ref.email.trim()
    }
  } else if (typeof ref === 'number' && Number.isFinite(ref) && ref > 0) {
    hasReporter = true
    reporterId = ref
  } else if (typeof ref === 'string' && ref.trim() !== '') {
    const idNum = Number(ref.trim())
    if (Number.isFinite(idNum) && idNum > 0) {
      hasReporter = true
      reporterId = idNum
    }
  }

  if (hasReporter && !reporterEmail && reporterId && payload) {
    try {
      const userDoc = (await payload.findByID({
        collection: 'users',
        id: reporterId,
        depth: 0,
        select: { email: true } as never,
        overrideAccess: true,
      })) as { email?: string | null } | null
      if (userDoc && typeof userDoc.email === 'string' && isSafeEmailAddress(userDoc.email)) {
        reporterEmail = userDoc.email.trim()
      }
    } catch {
      // ignore deleted user lookup errors
    }
  }

  if (hasReporter) {
    return {
      isRegisteredUser: true,
      email: reporterEmail || parsed.email || null,
    }
  }

  return {
    isRegisteredUser: false,
    email: parsed.email || null,
  }
}

export function getFrontHref(targetType: ContentCollection, slug?: string | null): string | null {
  const cleanSlug = typeof slug === 'string' ? slug.trim() : ''
  if (!cleanSlug) return null
  const prefix = targetType === 'galleries' ? 'photos' : targetType
  return `/${prefix}/${encodeURIComponent(cleanSlug)}`
}

function extractFirstCategoryName(categories: unknown): string {
  if (!Array.isArray(categories)) return ''
  for (const item of categories) {
    if (item && typeof item === 'object' && 'name' in item) {
      const name = (item as { name?: unknown }).name
      if (typeof name === 'string' && name.trim()) {
        return name.trim()
      }
    }
  }
  return ''
}

export type ResolvedReportTarget =
  | { kind: 'site' }
  | { kind: 'empty' }
  | {
      kind: 'comment'
      id: number
      exists: boolean
      snippet: string
      adminHref: string
    }
  | {
      kind: 'content'
      id: number
      targetType: ContentCollection
      channelLabel: string
      exists: boolean
      categoryName: string
      title: string
      frontHref: string | null
      adminHref: string
    }
  | {
      kind: 'unknown'
      id: number
    }

export async function resolveReportTarget(
  rawType: string,
  targetId: unknown,
  payload?: Payload | null,
): Promise<ResolvedReportTarget> {
  const idNum = Number(targetId)

  if (rawType === 'site' || idNum === 0) {
    return { kind: 'site' }
  }

  if (!Number.isInteger(idNum) || idNum <= 0) {
    return { kind: 'empty' }
  }

  if (rawType === 'comments') {
    let exists = false
    let snippet = ''
    if (payload) {
      try {
        const commentDoc = (await payload.findByID({
          collection: 'comments',
          id: idNum,
          depth: 0,
          select: { content: true } as never,
          overrideAccess: true,
        })) as { content?: string | null } | null
        if (commentDoc) {
          exists = true
          snippet = typeof commentDoc.content === 'string' ? commentDoc.content.trim().slice(0, 48) : ''
        }
      } catch {
        exists = false
      }
    }
    return {
      kind: 'comment',
      id: idNum,
      exists,
      snippet,
      adminHref: `/admin/collections/comments/${idNum}`,
    }
  }

  const targetType = CONTENT_COLLECTIONS.has(rawType as ContentCollection)
    ? (rawType as ContentCollection)
    : null

  if (!targetType) {
    return { kind: 'unknown', id: idNum }
  }

  const channelLabel = CHANNEL_LABELS[targetType]
  let exists = false
  let title = ''
  let slug = ''
  let categoryName = ''

  if (payload) {
    try {
      const doc = (await payload.findByID({
        collection: targetType,
        id: idNum,
        depth: 1,
        select: { title: true, slug: true, categories: true } as never,
        overrideAccess: true,
      })) as { title?: string | null; slug?: string | null; categories?: unknown } | null
      if (doc) {
        exists = true
        title = typeof doc.title === 'string' ? doc.title.trim() : ''
        slug = typeof doc.slug === 'string' ? doc.slug.trim() : ''
        categoryName = extractFirstCategoryName(doc.categories)
      }
    } catch {
      exists = false
    }
  }

  return {
    kind: 'content',
    id: idNum,
    targetType,
    channelLabel,
    exists,
    categoryName,
    title,
    frontHref: getFrontHref(targetType, slug),
    adminHref: `/admin/collections/${targetType}/${idNum}`,
  }
}
