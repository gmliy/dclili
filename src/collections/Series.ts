import type { CollectionConfig } from 'payload'

import { getVerifiedReqUser, isAdmin } from '../access/roles'
import { notifyIndexNow } from '../lib/indexNow'
import { invalidateSeriesCache } from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'

export const Series: CollectionConfig = {
  slug: 'series',
  labels: {
    singular: '专题合集',
    plural: '专题合集',
  },
  admin: {
    useAsTitle: 'title',
    group: '内容管理',
    defaultColumns: ['title', 'slug', 'status', 'featured', 'sortOrder', 'updatedAt'],
  },
  access: {
    read: ({ req }) => {
      const user = getVerifiedReqUser(req)
      if (user?.role === 'admin') return true
      return { status: { equals: 'published' } }
    },
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      ({ doc, req }) => {
        invalidateSeriesCache()
        if (!req.context?.skipIndexNow && doc?.status === 'published' && doc?.slug && doc?.noIndex !== true) {
          void notifyIndexNow([`/series/${encodeURIComponent(String(doc.slug))}`], req.payload)
        }
      },
    ],
    afterDelete: [
      () => {
        invalidateSeriesCache()
      },
    ],
  },
  indexes: [
    { fields: ['status', 'sortOrder'] },
  ],
  fields: [
    {
      name: 'title',
      label: '专题名称',
      type: 'text',
      required: true,
    },
    {
      name: 'slug',
      label: 'URL 标识（Slug）',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      hooks: {
        beforeValidate: [formatSlug('title')],
      },
      admin: {
        description: '留空将根据专题名称自动生成，用于 /series/xxx 访问路径',
      },
    },
    {
      name: 'description',
      label: '专题简介',
      type: 'textarea',
    },
    {
      name: 'coverImage',
      label: '专题封面图',
      type: 'upload',
      relationTo: 'media',
    },
    {
      type: 'row',
      fields: [
        {
          name: 'status',
          label: '发布状态',
          type: 'select',
          required: true,
          defaultValue: 'published',
          index: true,
          options: [
            { label: '已发布', value: 'published' },
            { label: '草稿', value: 'draft' },
          ],
          admin: { width: '34%' },
        },
        {
          name: 'featured',
          label: '推荐置顶',
          type: 'checkbox',
          defaultValue: false,
          index: true,
          admin: { width: '33%' },
        },
        {
          name: 'sortOrder',
          label: '排序权重（越小越靠前）',
          type: 'number',
          defaultValue: 0,
          admin: { width: '33%' },
        },
      ],
    },
    {
      name: 'videos',
      label: '收录视频（按选择顺序展示）',
      type: 'relationship',
      relationTo: 'videos',
      hasMany: true,
    },
    {
      name: 'galleries',
      label: '收录图集 / 写真（按选择顺序展示）',
      type: 'relationship',
      relationTo: 'galleries',
      hasMany: true,
    },
    {
      name: 'articles',
      label: '收录专栏文章（按选择顺序展示）',
      type: 'relationship',
      relationTo: 'articles',
      hasMany: true,
    },
    {
      type: 'collapsible',
      label: 'SEO 设置（选填）',
      admin: {
        initCollapsed: true,
      },
      fields: [
        {
          name: 'seoTitle',
          label: '自定义 SEO 标题',
          type: 'text',
          admin: {
            description: '留空则自动使用「专题名称 · 专题合集」',
          },
        },
        {
          name: 'seoDescription',
          label: '自定义 SEO 描述',
          type: 'textarea',
          admin: {
            description: '建议 60~150 字，留空则自动回退专题简介或站点默认描述',
          },
        },
        {
          name: 'noIndex',
          label: '禁止搜索引擎收录（noindex）',
          type: 'checkbox',
          defaultValue: false,
          admin: {
            description: '勾选后该合集页输出 robots: noindex, follow，并自动从 /sitemap.xml 排除',
          },
        },
      ],
    },
  ],
}
