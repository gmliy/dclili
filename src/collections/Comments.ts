import type { CollectionConfig } from 'payload'

import { getVerifiedReqUser, isAdmin } from '../access/roles'
import { createNotification } from '../lib/notifications'
import { getDisplayName } from '../lib/payload'
import { invalidateAdminAnalyticsCache, invalidateCommentsCache } from '../lib/runtimeCache'
import type { TargetCollection, User } from '../payload-types'

export const Comments: CollectionConfig = {
  slug: 'comments',
  labels: {
    singular: '评论',
    plural: '评论管理',
  },
  admin: {
    group: '互动与会员',
    listSearchableFields: ['content'],
    defaultColumns: ['recordId', 'content', 'user', 'targetId', 'approved', 'createdAt'],
  },
  access: {
    read: ({ req }) => {
      const user = getVerifiedReqUser(req)
      if (user?.role === 'admin') return true
      return { approved: { equals: true } }
    },
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        invalidateAdminAnalyticsCache()
        if (doc?.approved === true || previousDoc?.approved === true) {
          invalidateCommentsCache(doc?.targetType, Number(doc?.targetId))
        }

        // 当待审核评论由管理员审核通过时，补发通知给被回复者与作品作者（覆盖 /admin 与 /admin-tools 两条路径）
        if (operation === 'update' && previousDoc?.approved !== true && doc?.approved === true) {
          try {
            const targetType = doc?.targetType as TargetCollection | undefined
            const targetId = Number(doc?.targetId)
            const commenterId = typeof doc?.user === 'object' ? Number(doc.user?.id) : Number(doc?.user)
            if (
              targetType &&
              ['videos', 'galleries', 'articles'].includes(targetType) &&
              Number.isInteger(targetId) &&
              targetId > 0 &&
              Number.isInteger(commenterId) &&
              commenterId > 0
            ) {
              const parentId =
                typeof doc?.parent === 'object' ? Number(doc.parent?.id) : Number(doc?.parent)
              const [commenter, targetDoc, parentDoc] = await Promise.all([
                typeof doc?.user === 'object' && doc.user
                  ? Promise.resolve(doc.user as User)
                  : req.payload
                      .findByID({
                        collection: 'users',
                        id: commenterId,
                        depth: 0,
                        overrideAccess: true,
                        req,
                      })
                      .catch(() => null),
                req.payload
                  .findByID({
                    collection: targetType,
                    id: targetId,
                    depth: 0,
                    select: { title: true, slug: true, author: true } as never,
                    overrideAccess: true,
                    req,
                  })
                  .catch(() => null),
                Number.isInteger(parentId) && parentId > 0
                  ? req.payload
                      .findByID({
                        collection: 'comments',
                        id: parentId,
                        depth: 0,
                        select: { user: true } as never,
                        overrideAccess: true,
                        req,
                      })
                      .catch(() => null)
                  : Promise.resolve(null),
              ])

              const typedTarget = targetDoc as {
                title?: string
                slug?: string
                author?: number | { id: number } | null
              } | null
              const link = typedTarget?.slug
                ? `/${targetType === 'galleries' ? 'photos' : targetType}/${encodeURIComponent(String(typedTarget.slug))}`
                : ''
              const actorName = getDisplayName(commenter as User | null)
              const contentPreview = String(doc?.content || '').slice(0, 80)
              const notifiedIds = new Set<number>([commenterId])

              const typedParent = parentDoc as { user?: number | { id: number } | null } | null
              const parentAuthorId =
                typeof typedParent?.user === 'object' ? typedParent.user?.id : typedParent?.user
              if (parentAuthorId && !notifiedIds.has(parentAuthorId)) {
                notifiedIds.add(parentAuthorId)
                await createNotification({
                  recipientId: parentAuthorId,
                  actorId: commenterId,
                  type: 'comment',
                  title: `${actorName} 回复了你的评论`,
                  message: `「${typedTarget?.title || '作品'}」：${contentPreview}`,
                  link,
                  req,
                })
              }

              const authorId =
                typeof typedTarget?.author === 'object' ? typedTarget.author?.id : typedTarget?.author
              if (authorId && !notifiedIds.has(authorId)) {
                await createNotification({
                  recipientId: authorId,
                  actorId: commenterId,
                  type: 'comment',
                  title: `${actorName} 评论了你的作品`,
                  message: `「${typedTarget?.title || '作品'}」：${contentPreview}`,
                  link,
                  req,
                })
              }
            }
          } catch {
            // 通知补发失败不影响评论审核主流程
          }
        }
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        invalidateAdminAnalyticsCache()
        if (doc?.approved === true) {
          invalidateCommentsCache(doc?.targetType, Number(doc?.targetId))
        }
        if (req.context?.skipCommentCascade) return
        const commentId = Number(doc.id)
        if (!Number.isFinite(commentId) || commentId <= 0) return

        const tasks: Array<Promise<unknown>> = [
          req.payload.delete({
            collection: 'reports',
            where: {
              and: [
                { targetType: { equals: 'comments' } },
                { targetId: { equals: commentId } },
              ],
            },
            overrideAccess: true,
            req,
          }),
        ]
        // 仅顶层评论才可能有子回复，删除子回复时跳过子回复查询，并同步清理子回复对应的举报记录
        if (!doc.parent) {
          tasks.push(
            req.payload
              .delete({
                collection: 'comments',
                where: { parent: { equals: commentId } },
                context: { skipCommentCascade: true },
                overrideAccess: true,
                req,
              })
              .then(async (childRes) => {
                const childIds = (childRes?.docs || [])
                  .map((c) => Number(c.id))
                  .filter((id) => Number.isFinite(id) && id > 0)
                if (childIds.length > 0) {
                  await req.payload.delete({
                    collection: 'reports',
                    where: {
                      and: [
                        { targetType: { equals: 'comments' } },
                        { targetId: { in: childIds } },
                      ],
                    },
                    overrideAccess: true,
                    req,
                  })
                }
              }),
          )
        }
        await Promise.allSettled(tasks)
      },
    ],
  },
  indexes: [
    { fields: ['targetType', 'targetId', 'approved'] },
  ],
  fields: [
    {
      name: 'recordId',
      label: 'ID',
      type: 'ui',
      admin: {
        condition: () => false,
        components: {
          Cell: '/components/payload/RecordIdCell#RecordIdCell',
        },
      },
    },
    {
      name: 'user',
      label: '评论用户',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      index: true,
      admin: {
        components: {
          Cell: '/components/payload/CommentUserCell#CommentUserCell',
        },
      },
    },
    {
      name: 'parent',
      label: '回复父评论（选填）',
      type: 'relationship',
      relationTo: 'comments',
      index: true,
    },
    {
      name: 'targetType',
      label: '内容类型',
      type: 'select',
      required: true,
      index: true,
      options: [
        { label: '视频', value: 'videos' },
        { label: '图集', value: 'galleries' },
        { label: '文章', value: 'articles' },
      ],
    },
    {
      name: 'targetId',
      label: '关联内容',
      type: 'number',
      required: true,
      index: true,
      admin: {
        components: {
          Cell: '/components/payload/CommentTargetCell#CommentTargetCell',
        },
      },
    },
    {
      name: 'content',
      label: '评论内容',
      type: 'textarea',
      required: true,
      maxLength: 1000,
    },
    {
      name: 'approved',
      label: '前台展示（审核通过）',
      type: 'checkbox',
      defaultValue: true,
      index: true,
      admin: {
        position: 'sidebar',
        description: '取消勾选即可在前台隐藏该评论',
      },
    },
  ],
}
