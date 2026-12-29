import type { Payload, PayloadRequest, Where } from 'payload'

import type { TargetCollection } from '@/payload-types'

const REPORT_DELETE_CHUNK_SIZE = 200

/**
 * 删除视频 / 图集 / 文章后，级联清理关联的评论、点赞、收藏、浏览足迹与举报记录
 * （含指向已删评论的举报记录），避免数据库长期残留孤立互动数据。
 */
export async function cleanupContentRelations(
  payload: Payload,
  targetType: TargetCollection,
  targetId: number | string,
  req?: PayloadRequest,
): Promise<void> {
  const numericId = Number(targetId)
  if (!Number.isFinite(numericId) || numericId <= 0) return

  const where: Where = {
    and: [
      { targetType: { equals: targetType } },
      { targetId: { equals: numericId } },
    ],
  }

  const commonOpts = {
    where,
    overrideAccess: true,
    ...(req ? { req } : {}),
  }

  const deleteCommentsAndTheirReports = async () => {
    const deletedComments = await payload.delete({
      collection: 'comments',
      ...commonOpts,
      context: { skipCommentCascade: true },
    })
    const deletedCommentIds = (deletedComments?.docs || [])
      .map((doc) => Number(doc.id))
      .filter((id) => Number.isFinite(id) && id > 0)

    for (let i = 0; i < deletedCommentIds.length; i += REPORT_DELETE_CHUNK_SIZE) {
      const chunk = deletedCommentIds.slice(i, i + REPORT_DELETE_CHUNK_SIZE)
      await payload.delete({
        collection: 'reports',
        where: {
          and: [
            { targetType: { equals: 'comments' } },
            { targetId: { in: chunk } },
          ],
        },
        overrideAccess: true,
        ...(req ? { req } : {}),
      })
    }
  }

  const results = await Promise.allSettled([
    deleteCommentsAndTheirReports(),
    payload.delete({
      collection: 'likes',
      ...commonOpts,
    }),
    payload.delete({
      collection: 'bookmarks',
      ...commonOpts,
    }),
    payload.delete({
      collection: 'view-history',
      ...commonOpts,
    }),
    payload.delete({
      collection: 'reports',
      ...commonOpts,
    }),
  ])

  for (const res of results) {
    if (res.status === 'rejected') {
      console.error(
        `[cleanupContentRelations] failed for ${targetType}#${numericId}:`,
        res.reason,
      )
    }
  }
}
