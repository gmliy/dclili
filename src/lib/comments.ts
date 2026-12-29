import type { CommentItem } from '@/components/CommentSection'
import {
  getDisplayName,
  getMediaUrl,
  getPayloadClient,
  hasVipAccess,
  hydrateCreatorAvatars,
} from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import type { Comment, TargetCollection, User } from '@/payload-types'

type CommentPageResult = {
  items: CommentItem[]
  hasNextPage: boolean
  totalDocs: number
  page: number
}

const COMMENT_SELECT = {
  user: true,
  parent: true,
  content: true,
  createdAt: true,
} as const

function mapCommentDoc(doc: Comment, avatarUserMap?: Map<number, User>): CommentItem {
  const rawAuthor = typeof doc.user === 'object' ? (doc.user as User) : null
  const author =
    rawAuthor && avatarUserMap?.has(rawAuthor.id)
      ? avatarUserMap.get(rawAuthor.id)!
      : rawAuthor
  const parentId =
    typeof doc.parent === 'object' && doc.parent
      ? doc.parent.id
      : typeof doc.parent === 'number'
        ? doc.parent
        : null
  return {
    id: doc.id,
    parentId,
    content: doc.content,
    createdAt: doc.createdAt,
    author: {
      id: author?.id ?? null,
      name: getDisplayName(author),
      role: author?.role ?? 'member',
      isVipActive: hasVipAccess(author),
      avatarUrl: getMediaUrl(author?.avatar, 'thumbnail'),
    },
  }
}

async function queryApprovedCommentsPage(
  targetType: TargetCollection,
  targetId: number,
  safePage: number,
  safeLimit: number,
): Promise<CommentPageResult> {
  const payload = await getPayloadClient()

  const [rootsRes, totalCountRes] = await Promise.all([
    payload.find({
      collection: 'comments',
      where: {
        and: [
          { targetType: { equals: targetType } },
          { targetId: { equals: targetId } },
          { approved: { equals: true } },
          { parent: { exists: false } },
        ],
      },
      sort: '-createdAt',
      page: safePage,
      limit: safeLimit,
      depth: 1,
      select: COMMENT_SELECT as never,
      overrideAccess: true,
    }),
    payload.count({
      collection: 'comments',
      where: {
        and: [
          { targetType: { equals: targetType } },
          { targetId: { equals: targetId } },
          { approved: { equals: true } },
        ],
      },
      overrideAccess: true,
    }),
  ])

  const rootDocs = rootsRes.docs as Comment[]
  const rootIds = rootDocs.map((doc) => doc.id)

  let replyDocs: Comment[] = []
  if (rootIds.length > 0) {
    const repliesRes = await payload.find({
      collection: 'comments',
      where: {
        and: [
          { targetType: { equals: targetType } },
          { targetId: { equals: targetId } },
          { approved: { equals: true } },
          { parent: { in: rootIds } },
        ],
      },
      sort: 'createdAt',
      limit: Math.max(200, rootIds.length * 20),
      pagination: false,
      depth: 1,
      select: COMMENT_SELECT as never,
      overrideAccess: true,
    })
    replyDocs = repliesRes.docs as Comment[]
  }

  // 统一一次批量补齐评论作者头像，避免 depth: 2 触发 parent -> parent.user 级联深层 JOIN
  const allDocs = [...rootDocs, ...replyDocs]
  const uniqueAuthorsMap = new Map<number, User>()
  for (const doc of allDocs) {
    if (typeof doc.user === 'object' && doc.user) {
      const u = doc.user as User
      if (!uniqueAuthorsMap.has(u.id)) {
        uniqueAuthorsMap.set(u.id, u)
      }
    }
  }
  const hydratedAuthors =
    uniqueAuthorsMap.size > 0
      ? await hydrateCreatorAvatars(Array.from(uniqueAuthorsMap.values()))
      : []
  const avatarUserMap = new Map<number, User>(hydratedAuthors.map((u) => [u.id, u]))

  return {
    items: allDocs.map((doc) => mapCommentDoc(doc, avatarUserMap)),
    hasNextPage: Boolean(rootsRes.hasNextPage),
    totalDocs: totalCountRes.totalDocs,
    page: safePage,
  }
}

/**
 * 按顶层评论分页拉取评论，并一次性补全当前页顶层评论对应的全部子回复，
 * 避免评论超过 100 条时出现子回复被截断或丢失的问题。
 * 第一页评论启用 20 秒短时缓存（发评/删评/后台审核时立即失效）。
 */
export async function fetchApprovedCommentsPage(
  targetType: TargetCollection,
  targetId: number,
  page = 1,
  limit = 30,
): Promise<CommentPageResult> {
  const safePage = Math.max(1, Math.floor(page) || 1)
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit) || 30))

  if (safePage === 1) {
    return getCachedOrCompute(
      `comments:${targetType}:${targetId}:p1:l${safeLimit}`,
      20_000,
      () => queryApprovedCommentsPage(targetType, targetId, safePage, safeLimit),
      { staleWhileRevalidateMs: 40_000 },
    )
  }

  return queryApprovedCommentsPage(targetType, targetId, safePage, safeLimit)
}

