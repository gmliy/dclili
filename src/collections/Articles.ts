import type { CollectionConfig } from 'payload'

import { canReadProtectedField, isAdmin, publishedOrAdmin } from '../access/roles'
import { extractLexicalMediaIds, normalizeAccessLevel, syncMediaAccessLevels } from '../lib/mediaAccess'
import { cleanupContentRelations } from '../lib/cleanupContentRelations'
import { notifyIndexNow } from '../lib/indexNow'
import { createNotification } from '../lib/notifications'
import {
  invalidateAdminAnalyticsCache,
  invalidateContentListCache,
  invalidateTaxonomyStatsCache,
} from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'

function extractArticleMediaIds(doc: {
  coverImage?: number | { id?: number } | null
  content?: unknown
} | null | undefined): Set<number> {
  const ids = new Set<number>()
  if (!doc) return ids
  const coverId =
    typeof doc.coverImage === 'object' && doc.coverImage
      ? doc.coverImage.id
      : typeof doc.coverImage === 'number'
        ? doc.coverImage
        : null
  if (typeof coverId === 'number') ids.add(coverId)
  for (const id of extractLexicalMediaIds(doc.content)) {
    ids.add(id)
  }
  return ids
}

export const Articles: CollectionConfig = {
  slug: 'articles',
  defaultSort: '-publishedAt',
  forceSelect: {
    accessLevel: true,
    isVip: true,
  },
  labels: {
    singular: '文章',
    plural: '文章管理',
  },
  admin: {
    useAsTitle: 'title',
    group: '内容管理',
    defaultColumns: ['coverImage', 'title', 'category', 'viewCount', 'accessLevel', 'status', 'publishedAt'],
    components: {
      edit: {
        beforeDocumentControls: [
          '/components/payload/FormPristineGuard#FormPristineGuard',
          '/components/payload/DocumentPreviewButton#DocumentPreviewButton',
        ],
      },
    },
  },
  access: {
    read: publishedOrAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    beforeChange: [
      ({ data, req, operation }) => {
        const nextData = { ...data }
        if (operation === 'create' && !nextData.author && req.user) {
          nextData.author = req.user.id
        }
        if (nextData.accessLevel === 'vip') {
          nextData.isVip = true
        } else if (nextData.accessLevel === 'public' || nextData.accessLevel === 'login') {
          nextData.isVip = false
        } else if (nextData.isVip === true) {
          nextData.accessLevel = 'vip'
        }
        // 统一归一化置顶字段，避免 Postgres 存入 NULL 导致 DESC 排序异常
        if (operation === 'create' || 'isPinned' in nextData) {
          nextData.isPinned = nextData.isPinned === true
        }
        if (operation === 'create' || 'pinOrder' in nextData) {
          const parsedPinOrder = Number(nextData.pinOrder)
          nextData.pinOrder = Number.isFinite(parsedPinOrder) ? Math.trunc(parsedPinOrder) : 0
        }
        return nextData
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        invalidateAdminAnalyticsCache()
        if (doc?.status === 'published' || previousDoc?.status === 'published') {
          invalidateTaxonomyStatsCache()
          invalidateContentListCache()
        }
        // 投稿审核通过（草稿 -> 已发布）自动通知作者
        if (
          !req.context?.skipApprovalNotification &&
          operation === 'update' &&
          previousDoc?.status === 'draft' &&
          doc.status === 'published'
        ) {
          const authorId =
            typeof doc.author === 'object' && doc.author ? doc.author.id : doc.author
          const actorId = req.user?.id ? Number(req.user.id) : null
          if (typeof authorId === 'number' && authorId > 0 && authorId !== actorId) {
            await createNotification({
              recipientId: authorId,
              actorId,
              type: 'system',
              title: `你的文章投稿已审核通过：${String(doc.title || '').slice(0, 40)}`,
              message: '作品已正式发布，点击查看前台展示页面。',
              link: doc.slug ? `/articles/${encodeURIComponent(String(doc.slug))}` : '/account',
              req,
            })
          }
        }

        if (req.context?.skipMediaAccessSync) return
        // 草稿状态的文章不将其封面与插图公开，等待审核通过发布后再同步权限
        if (doc.status !== 'published' && previousDoc?.status !== 'published') return

        // 已发布文章被撤回为草稿：将不再被其他已发布内容引用的媒体自动收紧为 private
        if (doc.status !== 'published' && previousDoc?.status === 'published') {
          const currentIds = extractArticleMediaIds(doc)
          const prevIds = extractArticleMediaIds(previousDoc)
          const removedIds = new Set<number>()
          for (const oldId of prevIds) {
            if (!currentIds.has(oldId)) removedIds.add(oldId)
          }
          await syncMediaAccessLevels({
            payload: req.payload,
            req,
            protectedMediaIds: [],
            protectedLevel: 'public',
            publicMediaIds: removedIds,
            privateMediaIds: currentIds,
            excludeCollection: 'articles',
            excludeDocId: doc.id,
          })
          return
        }

        const articleLevel = normalizeAccessLevel(doc.accessLevel)
        const coverId =
          typeof doc.coverImage === 'object' && doc.coverImage
            ? doc.coverImage.id
            : typeof doc.coverImage === 'number'
              ? doc.coverImage
              : null

        const embeddedIds = extractLexicalMediaIds(doc.content)
        const publicMediaIds = new Set<number>()
        const protectedMediaIds = new Set<number>()

        if (coverId) publicMediaIds.add(coverId)

        for (const mediaId of embeddedIds) {
          if (articleLevel === 'public' || mediaId === coverId) {
            publicMediaIds.add(mediaId)
          } else {
            protectedMediaIds.add(mediaId)
          }
        }

        // 对比编辑前被移出的插图/封面，纳入权限重算
        const prevIds = extractArticleMediaIds(previousDoc)
        for (const oldId of prevIds) {
          if (!protectedMediaIds.has(oldId)) {
            publicMediaIds.add(oldId)
          }
        }

        await syncMediaAccessLevels({
          payload: req.payload,
          req,
          protectedMediaIds,
          protectedLevel: articleLevel,
          publicMediaIds,
          excludeCollection: 'articles',
          excludeDocId: doc.id,
        })
      },
      async ({ doc, req }) => {
        if (req.context?.skipIndexNow) return
        if (doc?.status !== 'published' || !doc?.slug || doc?.noIndex === true) return
        if (doc.publishedAt && new Date(doc.publishedAt).getTime() > Date.now()) return
        void notifyIndexNow([`/articles/${encodeURIComponent(String(doc.slug))}`], req.payload)
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        invalidateAdminAnalyticsCache()
        if (doc?.status === 'published') {
          invalidateTaxonomyStatsCache()
          invalidateContentListCache()
        }
        await cleanupContentRelations(req.payload, 'articles', doc.id, req)
        if (req.context?.skipMediaAccessSync || doc?.status !== 'published') return
        const mediaIds = extractArticleMediaIds(doc)
        if (mediaIds.size === 0) return
        await syncMediaAccessLevels({
          payload: req.payload,
          req,
          protectedMediaIds: [],
          protectedLevel: 'public',
          publicMediaIds: mediaIds,
          excludeCollection: 'articles',
          excludeDocId: doc.id,
        })
      },
    ],
  },
  indexes: [
    { fields: ['status', 'isPinned', 'pinOrder', 'publishedAt'] },
    { fields: ['status', 'publishedAt'] },
    { fields: ['status', 'viewCount'] },
    { fields: ['status', 'likeCount'] },
    { fields: ['status', 'author'] },
  ],
  fields: [
    {
      name: 'title',
      label: '文章标题',
      type: 'text',
      required: true,
      admin: {
        components: {
          Cell: '/components/payload/ContentTitleCell#ContentTitleCell',
        },
      },
    },
    {
      name: 'slug',
      label: 'URL 标识 (Slug)',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      hooks: {
        beforeValidate: [formatSlug('title')],
      },
      admin: {
        position: 'sidebar',
        description: '留空将根据文章标题自动生成',
        components: {
          afterInput: ['/components/payload/FieldCopyAction#FieldCopyAction'],
        },
      },
    },
    {
      name: 'author',
      label: '发布作者',
      type: 'relationship',
      relationTo: 'users',
      index: true,
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'coverImage',
      label: '封面图',
      type: 'upload',
      relationTo: 'media',
      admin: {
        components: {
          Cell: '/components/payload/ContentCoverCell#ContentCoverCell',
        },
      },
    },
    {
      name: 'summary',
      label: '文章摘要',
      type: 'textarea',
      admin: {
        description: '展示在列表页和分享卡片中的简短摘要；当文章受权限锁定时也会展示给访客试读',
      },
    },
    {
      name: 'content',
      label: '文章正文',
      type: 'richText',
      required: true,
      access: {
        read: canReadProtectedField,
      },
      admin: {
        description: '支持 Lexical 富文本排版与插入媒体库图片',
      },
    },
    {
      name: 'categories',
      label: '所属分类',
      type: 'relationship',
      relationTo: 'categories',
      hasMany: true,
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'tags',
      label: '标签',
      type: 'relationship',
      relationTo: 'tags',
      hasMany: true,
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'accessLevel',
      label: '阅读权限',
      type: 'select',
      required: true,
      defaultValue: 'public',
      index: true,
      options: [
        { label: '完全公开', value: 'public' },
        { label: '登录后免费阅读', value: 'login' },
        { label: 'VIP 专属', value: 'vip' },
      ],
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'isVip',
      label: 'VIP 专属（自动同步）',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        readOnly: true,
        condition: () => false,
      },
    },
    {
      name: 'status',
      label: '发布状态',
      type: 'select',
      required: true,
      defaultValue: 'published',
      index: true,
      options: [
        { label: '草稿', value: 'draft' },
        { label: '已发布', value: 'published' },
      ],
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'isPinned',
      label: '列表置顶',
      type: 'checkbox',
      defaultValue: false,
      index: true,
      admin: {
        position: 'sidebar',
        description: '勾选后在文章、分类、标签与发现页的默认排序中优先展示',
      },
    },
    {
      name: 'pinOrder',
      label: '置顶权重',
      type: 'number',
      defaultValue: 0,
      admin: {
        position: 'sidebar',
        description: '数字越大越靠前，仅开启「列表置顶」时生效（默认为 0）',
        condition: (data) => Boolean(data?.isPinned),
      },
    },
    {
      name: 'publishedAt',
      label: '发布时间',
      type: 'date',
      index: true,
      defaultValue: () => new Date().toISOString(),
      admin: {
        position: 'sidebar',
        date: {
          pickerAppearance: 'dayAndTime',
          displayFormat: 'yyyy-MM-dd HH:mm',
        },
      },
    },
    {
      name: 'viewCount',
      label: '浏览量',
      type: 'number',
      defaultValue: 0,
      index: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'likeCount',
      label: '点赞数',
      type: 'number',
      defaultValue: 0,
      index: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'bookmarkCount',
      label: '收藏数',
      type: 'number',
      defaultValue: 0,
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      type: 'collapsible',
      label: 'SEO 自定义（选填，留空自动复用标题与简介）',
      admin: {
        initCollapsed: true,
      },
      fields: [
        {
          name: 'seoTitle',
          label: 'SEO 标题',
          type: 'text',
          admin: {
            description: '留空则自动使用内容标题',
          },
        },
        {
          name: 'seoDescription',
          label: 'SEO 描述',
          type: 'textarea',
          admin: {
            description: '建议 60~150 字，留空则自动使用简介/摘要',
          },
        },
        {
          name: 'seoKeywords',
          label: 'SEO 关键词（逗号分隔）',
          type: 'text',
          admin: {
            placeholder: '例如：高清写真, 人像, 4K',
          },
        },
        {
          name: 'noIndex',
          label: '禁止搜索引擎收录（noindex）',
          type: 'checkbox',
          defaultValue: false,
          admin: {
            description: '勾选后该文章页输出 robots: noindex, follow，并自动从 /sitemap.xml 排除',
          },
        },
      ],
    },
  ],
}
