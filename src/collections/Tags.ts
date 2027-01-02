import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'
import { invalidateContentListCache, invalidateTaxonomyListCache, invalidateTaxonomyStatsCache } from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'

export const Tags: CollectionConfig = {
  slug: 'tags',
  labels: {
    singular: '标签',
    plural: '标签管理',
  },
  admin: {
    useAsTitle: 'name',
    group: '媒体与分类',
    defaultColumns: ['name', 'isModel', 'slug', 'contentCount', 'description', 'updatedAt'],
  },
  access: {
    read: () => true,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      () => {
        invalidateTaxonomyListCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
      },
    ],
    afterDelete: [
      () => {
        invalidateTaxonomyListCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
      },
    ],
  },
  fields: [
    {
      name: 'name',
      label: '标签名称',
      type: 'text',
      required: true,
    },
    {
      name: 'slug',
      label: 'URL 标识 (Slug)',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      hooks: {
        beforeValidate: [formatSlug('name')],
      },
      admin: {
        description: '留空将根据标签名称自动生成',
      },
    },
    {
      name: 'isModel',
      label: '是否为模特',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        description: '勾选后将在前台模特专栏展示',
        components: {
          Cell: '/components/payload/IsModelBadgeCell#IsModelBadgeCell',
        },
      },
    },
    {
      name: 'aliases',
      label: '别名 / 曾用名',
      type: 'text',
      admin: {
        condition: (data) => Boolean(data?.isModel),
        placeholder: '例如：Yanni、王馨瑶Yanni',
        description: '支持顿号或逗号分隔多个别名（如「Yanni、王馨瑶Yanni」），全站将自动归并到主名下统计与搜索',
      },
    },
    {
      name: 'contentCount',
      label: '关联内容数',
      type: 'ui',
      admin: {
        components: {
          Cell: '/components/payload/TaxonomyCountCell#TaxonomyCountCell',
        },
      },
    },
    {
      name: 'description',
      label: '标签简介',
      type: 'textarea',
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
            description: '留空则自动使用标签名称',
          },
        },
        {
          name: 'seoDescription',
          label: '自定义 SEO 描述',
          type: 'textarea',
          admin: {
            description: '建议 60~150 字，留空则自动回退标签简介或站点默认描述',
          },
        },
        {
          name: 'noIndex',
          label: '禁止搜索引擎收录（noindex）',
          type: 'checkbox',
          defaultValue: false,
          admin: {
            description: '勾选后该标签页输出 robots: noindex, follow，并自动从 /sitemap.xml 排除',
          },
        },
      ],
    },
  ],
}
