import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'
import {
  invalidateContentListCache,
  invalidateSiteSettingsCache,
  invalidateTaxonomyListCache,
  invalidateTaxonomyStatsCache,
} from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'
import { validateCategorySlug } from '../lib/reservedSlugs'

async function revalidateLayoutForNav() {
  invalidateSiteSettingsCache()
  try {
    const { revalidatePath } = await import('next/cache')
    revalidatePath('/', 'layout')
  } catch {
    // Ignore when executed outside Next.js request lifecycle
  }
}

export const Categories: CollectionConfig = {
  slug: 'categories',
  labels: {
    singular: '分类',
    plural: '分类管理',
  },
  admin: {
    useAsTitle: 'name',
    group: '媒体与分类',
    defaultColumns: ['name', 'slug', 'contentCount', 'isFeatured', 'sortOrder', 'updatedAt'],
  },
  access: {
    read: () => true,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    beforeChange: [
      ({ data, operation }) => {
        const nextData = { ...data }
        if (operation === 'create' || 'isFeatured' in nextData) {
          nextData.isFeatured = nextData.isFeatured === true
        }
        if (operation === 'create' || 'sortOrder' in nextData) {
          const parsedOrder = Number(nextData.sortOrder)
          nextData.sortOrder = Number.isFinite(parsedOrder) ? Math.trunc(parsedOrder) : 0
        }
        return nextData
      },
    ],
    afterChange: [
      async () => {
        invalidateTaxonomyListCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
        await revalidateLayoutForNav()
      },
    ],
    afterDelete: [
      async () => {
        invalidateTaxonomyListCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
        await revalidateLayoutForNav()
      },
    ],
  },
  indexes: [
    { fields: ['isFeatured', 'sortOrder'] },
  ],
  fields: [
    {
      name: 'name',
      label: '分类名称',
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
      validate: validateCategorySlug,
      hooks: {
        beforeValidate: [formatSlug('name')],
      },
      admin: {
        description: '留空将根据分类名称自动生成，前台访问路径为 /<slug>（不可使用系统保留路径）',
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
      label: '分类简介',
      type: 'textarea',
    },
    {
      name: 'isFeatured',
      label: '推荐分类',
      type: 'checkbox',
      defaultValue: false,
      index: true,
      admin: {
        position: 'sidebar',
        description: '勾选后在 /categories 分类总览页及各栏目筛选中优先靠前展示',
      },
    },
    {
      name: 'sortOrder',
      label: '分类排序权重',
      type: 'number',
      defaultValue: 0,
      index: true,
      admin: {
        position: 'sidebar',
        description: '数字越大越靠前（例如 100 排在 10 前面），留空默认为 0',
      },
    },
    {
      name: 'featuredContents',
      label: '分类推荐内容（选填）',
      type: 'relationship',
      relationTo: ['galleries', 'videos', 'articles'],
      hasMany: true,
      admin: {
        description:
          '可选关联该分类下的写真/图集、视频或文章；访问 /<slug> 时将按选择顺序置顶展示在对应区块最前（自动去重且仅展示已发布项，留空则走默认置顶 + 最新排序）',
      },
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
            description: '留空则自动使用分类名称',
          },
        },
        {
          name: 'seoDescription',
          label: '自定义 SEO 描述',
          type: 'textarea',
          admin: {
            description: '建议 60~150 字，留空则自动回退分类简介或站点默认描述',
          },
        },
        {
          name: 'noIndex',
          label: '禁止搜索引擎收录（noindex）',
          type: 'checkbox',
          defaultValue: false,
          admin: {
            description: '勾选后该分类页输出 robots: noindex, follow，并自动从 /sitemap.xml 排除',
          },
        },
      ],
    },
  ],
}
