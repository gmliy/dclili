import type { CollectionConfig } from 'payload'

import { canReadProtectedField, isAdmin, publishedOrAdmin } from '../access/roles'
import { cleanupContentRelations } from '../lib/cleanupContentRelations'
import { extractMediaId, syncMediaAccessLevels } from '../lib/mediaAccess'
import { notifyIndexNow } from '../lib/indexNow'
import { createNotification } from '../lib/notifications'
import {
  invalidateAdminAnalyticsCache,
  invalidateContentListCache,
  invalidateTaxonomyStatsCache,
} from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'

export const Videos: CollectionConfig = {
  slug: 'videos',
  defaultSort: '-publishedAt',
  forceSelect: {
    accessLevel: true,
    isVip: true,
  },
  labels: {
    singular: '视频',
    plural: '视频管理',
  },
  admin: {
    useAsTitle: 'title',
    group: '内容管理',
    defaultColumns: ['coverImage', 'title', 'category', 'modelName', 'duration', 'viewCount', 'accessLevel', 'status', 'publishedAt'],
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
        // 保持 accessLevel 与 isVip 同步兼容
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
              title: `你的视频投稿已审核通过：${String(doc.title || '').slice(0, 40)}`,
              message: '作品已正式发布，点击查看前台播放页面。',
              link: doc.slug ? `/videos/${encodeURIComponent(String(doc.slug))}` : '/account',
              req,
            })
          }
        }
        if (req.context?.skipMediaAccessSync) return
        // 已发布视频被撤回为草稿：若封面图不再被其他已发布内容引用，自动收紧为 private
        if (doc?.status !== 'published' && previousDoc?.status === 'published') {
          const currentCoverId = extractMediaId(doc?.coverImage)
          const prevCoverId = extractMediaId(previousDoc?.coverImage)
          const privateMediaIds = new Set<number>()
          const removedIds = new Set<number>()
          if (currentCoverId) privateMediaIds.add(currentCoverId)
          if (prevCoverId && prevCoverId !== currentCoverId) removedIds.add(prevCoverId)
          if (privateMediaIds.size > 0 || removedIds.size > 0) {
            await syncMediaAccessLevels({
              payload: req.payload,
              req,
              protectedMediaIds: [],
              protectedLevel: 'public',
              publicMediaIds: removedIds,
              privateMediaIds,
              excludeCollection: 'videos',
              excludeDocId: doc.id,
            })
          }
          return
        }
        // 已发布视频若封面图仍为草稿期 private，自动转为 public 以便前台正常展示
        if (doc?.status === 'published' && doc.coverImage) {
          const coverId = extractMediaId(doc.coverImage)
          if (coverId) {
            const coverDoc = await req.payload
              .findByID({ collection: 'media', id: coverId, depth: 0, overrideAccess: true, req })
              .catch(() => null)
            if (coverDoc && coverDoc.accessLevel === 'private') {
              await req.payload
                .update({
                  collection: 'media',
                  id: coverId,
                  data: { accessLevel: 'public' },
                  overrideAccess: true,
                  req,
                })
                .catch(() => {})
            }
          }
        }
      },
      async ({ doc, req }) => {
        if (req.context?.skipIndexNow) return
        if (doc?.status !== 'published' || !doc?.slug || doc?.noIndex === true) return
        if (doc.publishedAt && new Date(doc.publishedAt).getTime() > Date.now()) return
        void notifyIndexNow([`/videos/${encodeURIComponent(String(doc.slug))}`], req.payload)
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        invalidateAdminAnalyticsCache()
        if (doc?.status === 'published') {
          invalidateTaxonomyStatsCache()
          invalidateContentListCache()
        }
        await cleanupContentRelations(req.payload, 'videos', doc.id, req)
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
      label: '视频标题',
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
        description: '留空将根据视频标题自动生成',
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
      name: 'videoUrl',
      label: '主播放地址（默认线路）',
      type: 'text',
      required: true,
      access: {
        read: canReadProtectedField,
      },
      admin: {
        description: '支持 HLS (.m3u8) 与直链 (.mp4) 视频地址',
        components: {
          afterInput: ['/components/payload/FieldCopyAction#FieldCopyAction'],
        },
      },
    },
    {
      name: 'sources',
      label: '备用播放线路 / 多画质源（选填）',
      type: 'array',
      labels: {
        singular: '备用线路',
        plural: '备用线路',
      },
      access: {
        read: canReadProtectedField,
      },
      admin: {
        description: '配置后前台播放器下方会显示线路切换按钮，切换时自动保持当前播放进度',
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'label',
              label: '线路 / 画质名称',
              type: 'text',
              required: true,
              admin: {
                placeholder: '例如：线路二 / 4K 超清',
                width: '35%',
              },
            },
            {
              name: 'url',
              label: '播放地址 (.m3u8 / .mp4)',
              type: 'text',
              required: true,
              admin: {
                width: '65%',
              },
            },
          ],
        },
      ],
    },
    {
      name: 'previewUrl',
      label: '试看播放地址（选填）',
      type: 'text',
      admin: {
        description: '当视频设为登录可见或 VIP 专属时，未解锁访客可播放此试看片段（支持 .m3u8 / .mp4）',
      },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'duration',
          label: '视频时长',
          type: 'text',
          admin: {
            placeholder: '例如 12:35',
            width: '50%',
          },
        },
        {
          name: 'quality',
          label: '清晰度标签',
          type: 'select',
          defaultValue: '1080P',
          options: [
            { label: '4K 超清', value: '4K' },
            { label: '1080P 高清', value: '1080P' },
            { label: '720P 标清', value: '720P' },
            { label: 'HDR 臻彩', value: 'HDR' },
          ],
          admin: {
            width: '50%',
          },
        },
      ],
    },
    {
      name: 'description',
      label: '视频简介',
      type: 'textarea',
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
      label: '观看权限',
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
        description: '控制前台播放权限；非公开视频在未解锁时不会下发正式播放地址',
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
        description: '勾选后在视频、分类、标签与发现页的默认排序中优先展示',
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
            description: '勾选后该视频页输出 robots: noindex, follow，并自动从 /sitemap.xml 排除',
          },
        },
      ],
    },
  ],
}
