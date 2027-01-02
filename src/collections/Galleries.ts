import type { CollectionConfig } from 'payload'

import { canReadProtectedField, isAdmin, publishedOrAdmin } from '../access/roles'
import { normalizeAccessLevel, syncMediaAccessLevels } from '../lib/mediaAccess'
import { cleanupContentRelations } from '../lib/cleanupContentRelations'
import { notifyIndexNow } from '../lib/indexNow'
import { createNotification } from '../lib/notifications'
import {
  invalidateAdminAnalyticsCache,
  invalidateContentListCache,
  invalidateTaxonomyStatsCache,
} from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'

function extractGalleryMediaIds(doc: {
  coverImage?: number | { id?: number } | null
  images?: Array<{ image?: number | { id?: number } | null }> | null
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

  const rawImages = Array.isArray(doc.images) ? doc.images : []
  for (const entry of rawImages) {
    const mediaId =
      typeof entry?.image === 'object' && entry.image
        ? entry.image.id
        : typeof entry?.image === 'number'
          ? entry.image
          : null
    if (typeof mediaId === 'number') ids.add(mediaId)
  }
  return ids
}

export const Galleries: CollectionConfig = {
  slug: 'galleries',
  defaultSort: '-publishedAt',
  forceSelect: {
    accessLevel: true,
    isVip: true,
  },
  labels: {
    singular: '图片',
    plural: '图片管理',
  },
  admin: {
    useAsTitle: 'title',
    group: '内容管理',
    defaultColumns: ['coverImage', 'title', 'category', 'modelName', 'imageCount', 'viewCount', 'accessLevel', 'status', 'publishedAt'],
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
        if (Array.isArray(nextData.images)) {
          nextData.imageCount = nextData.images.length
        }
        // 统一归一化置顶字段，避免 Postgres 存入 NULL 导致 DESC 排序异常
        if (operation === 'create' || 'isPinned' in nextData) {
          nextData.isPinned = nextData.isPinned === true
        }
        if (operation === 'create' || 'pinOrder' in nextData) {
          const parsedPinOrder = Number(nextData.pinOrder)
          nextData.pinOrder = Number.isFinite(parsedPinOrder) ? Math.trunc(parsedPinOrder) : 0
        }
        if ('modelName' in nextData) {
          const trimmedModel = typeof nextData.modelName === 'string' ? nextData.modelName.trim().slice(0, 200) : ''
          nextData.modelName = trimmedModel || null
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
              title: `你的图集投稿已审核通过：${String(doc.title || '').slice(0, 40)}`,
              message: '作品已正式发布，点击查看前台展示页面。',
              link: doc.slug ? `/photos/${encodeURIComponent(String(doc.slug))}` : '/account',
              req,
            })
          }
        }

        if (req.context?.skipMediaAccessSync) return
        // 草稿状态的图集不将其图片公开，等待审核通过发布后再同步权限
        if (doc.status !== 'published' && previousDoc?.status !== 'published') return

        // 已发布图集被撤回为草稿：将不再被其他已发布内容引用的图片自动收紧为 private
        if (doc.status !== 'published' && previousDoc?.status === 'published') {
          const currentIds = extractGalleryMediaIds(doc)
          const prevIds = extractGalleryMediaIds(previousDoc)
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
            excludeCollection: 'galleries',
            excludeDocId: doc.id,
          })
          return
        }

        const galleryLevel = normalizeAccessLevel(doc.accessLevel)
        const previewLimit = Math.max(0, Number(doc.freePreviewCount ?? 2))
        const coverId =
          typeof doc.coverImage === 'object' && doc.coverImage
            ? doc.coverImage.id
            : typeof doc.coverImage === 'number'
              ? doc.coverImage
              : null

        const rawImages = Array.isArray(doc.images) ? doc.images : []
        const publicMediaIds = new Set<number>()
        const protectedMediaIds = new Set<number>()

        if (coverId) publicMediaIds.add(coverId)

        rawImages.forEach((entry: { image?: number | { id?: number } | null }, idx: number) => {
          const mediaId =
            typeof entry?.image === 'object' && entry.image
              ? entry.image.id
              : typeof entry?.image === 'number'
                ? entry.image
                : null
          if (!mediaId) return
          if (galleryLevel === 'public' || idx < previewLimit || mediaId === coverId) {
            publicMediaIds.add(mediaId)
          } else {
            protectedMediaIds.add(mediaId)
          }
        })

        // 对比编辑前被移出的媒体文件，纳入权限重算（若无其他受限内容引用则自动恢复 public）
        const prevIds = extractGalleryMediaIds(previousDoc)
        for (const oldId of prevIds) {
          if (!protectedMediaIds.has(oldId)) {
            publicMediaIds.add(oldId)
          }
        }

        await syncMediaAccessLevels({
          payload: req.payload,
          req,
          protectedMediaIds,
          protectedLevel: galleryLevel,
          publicMediaIds,
          excludeCollection: 'galleries',
          excludeDocId: doc.id,
        })
      },
      async ({ doc, req }) => {
        if (req.context?.skipIndexNow) return
        if (doc?.status !== 'published' || !doc?.slug || doc?.noIndex === true) return
        if (doc.publishedAt && new Date(doc.publishedAt).getTime() > Date.now()) return
        void notifyIndexNow([`/photos/${encodeURIComponent(String(doc.slug))}`], req.payload)
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        invalidateAdminAnalyticsCache()
        if (doc?.status === 'published') {
          invalidateTaxonomyStatsCache()
          invalidateContentListCache()
        }
        await cleanupContentRelations(req.payload, 'galleries', doc.id, req)
        if (req.context?.skipMediaAccessSync || doc?.status !== 'published') return
        const mediaIds = extractGalleryMediaIds(doc)
        if (mediaIds.size === 0) return
        await syncMediaAccessLevels({
          payload: req.payload,
          req,
          protectedMediaIds: [],
          protectedLevel: 'public',
          publicMediaIds: mediaIds,
          excludeCollection: 'galleries',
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
      label: '图集标题',
      type: 'text',
      required: true,
      admin: {
        components: {
          Cell: '/components/payload/ContentTitleCell#ContentTitleCell',
        },
      },
    },
    {
      name: 'modelName',
      label: '出镜模特',
      type: 'text',
      index: true,
      admin: {
        position: 'sidebar',
        placeholder: '例如：陆萱萱、安然（多人用顿号分隔，留空按标签归类）',
        description: '填写出镜模特姓名（支持顿号分隔多位模特），前台「模特专栏」将自动拆分并按别名归并统计',
        components: {
          Cell: '/components/payload/InlineModelNameCell#InlineModelNameCell',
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
        description: '留空将根据图集标题自动生成',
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
      name: 'description',
      label: '图集简介',
      type: 'textarea',
    },
    {
      name: 'images',
      label: '图集图片列表',
      type: 'array',
      required: true,
      minRows: 1,
      access: {
        read: canReadProtectedField,
      },
      labels: {
        singular: '图片项',
        plural: '图片项',
      },
      fields: [
        {
          name: 'image',
          label: '图片',
          type: 'upload',
          relationTo: 'media',
          required: true,
        },
        {
          name: 'caption',
          label: '图片说明',
          type: 'text',
          admin: {
            description: '可选：显示在图片下方与全屏灯箱中的文字说明',
          },
        },
      ],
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
      name: 'galleryType',
      label: '图集类型',
      type: 'select',
      required: true,
      defaultValue: 'photo',
      index: true,
      options: [
        { label: '精选图集（4:3 横图）', value: 'photo' },
        { label: '人像图集（3:4 竖图）', value: 'portrait' },
      ],
      admin: {
        position: 'sidebar',
        description: '选择「人像图集」将以 3:4 竖图比例展示并收录至竖版图集频道',
      },
    },
    {
      name: 'accessLevel',
      label: '浏览权限',
      type: 'select',
      required: true,
      defaultValue: 'public',
      index: true,
      options: [
        { label: '完全公开', value: 'public' },
        { label: '登录后免费看', value: 'login' },
        { label: 'VIP 专属', value: 'vip' },
      ],
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'freePreviewCount',
      label: '免费预览张数',
      type: 'number',
      defaultValue: 2,
      min: 0,
      max: 20,
      admin: {
        position: 'sidebar',
        description: '当图集设为登录可见或 VIP 专属时，允许未解锁访客先预览前 N 张图',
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
        description: '勾选后在写真、图集、分类、标签与发现页的默认排序中优先展示',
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
      name: 'allowDownload',
      label: '允许 VIP 一键打包下载',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        position: 'sidebar',
        description: '开启后 VIP 会员可在图集详情页一键流式打包下载全套原图 (ZIP)',
      },
    },
    {
      name: 'imageCount',
      label: '图片总数',
      type: 'number',
      defaultValue: 0,
      index: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: '保存图集时自动同步，用于列表页快速展示',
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
            description: '勾选后该图集页输出 robots: noindex, follow，并自动从 /sitemap.xml 排除',
          },
        },
      ],
    },
  ],
}
