import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'
import { invalidateAdminAnalyticsCache } from '../lib/runtimeCache'

export const Reports: CollectionConfig = {
  slug: 'reports',
  labels: {
    singular: '内容反馈/举报',
    plural: '举报与反馈',
  },
  admin: {
    group: '互动与会员',
    defaultColumns: ['recordId', 'reason', 'reporter', 'targetId', 'targetType', 'status', 'createdAt'],
  },
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      () => {
        invalidateAdminAnalyticsCache()
      },
    ],
    afterDelete: [
      () => {
        invalidateAdminAnalyticsCache()
      },
    ],
  },
  indexes: [
    { fields: ['status', 'createdAt'] },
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
      name: 'ticketSummary',
      type: 'ui',
      admin: {
        condition: (_data, _siblingData, { operation }) => operation === 'update',
        components: {
          Field: '/components/payload/ReportDetailCard#ReportDetailCard',
        },
      },
    },
    {
      name: 'reporter',
      label: '提交人',
      type: 'relationship',
      relationTo: 'users',
      admin: {
        condition: (_data, _siblingData, { operation }) => operation === 'create',
        components: {
          Cell: '/components/payload/ReportReporterCell#ReportReporterCell',
        },
      },
    },
    {
      name: 'targetType',
      label: '对象类型',
      type: 'select',
      required: true,
      options: [
        { label: '视频', value: 'videos' },
        { label: '图集', value: 'galleries' },
        { label: '文章', value: 'articles' },
        { label: '评论', value: 'comments' },
        { label: '在线留言', value: 'site' },
      ],
      admin: {
        condition: (_data, _siblingData, { operation }) => operation === 'create',
      },
    },
    {
      name: 'targetId',
      label: '关联目标',
      type: 'number',
      required: true,
      defaultValue: 0,
      index: true,
      admin: {
        condition: (data, _siblingData, { operation }) =>
          operation === 'create' && data?.targetType !== 'site',
        components: {
          Cell: '/components/payload/ReportTargetCell#ReportTargetCell',
          afterInput: ['/components/payload/ReportTargetLink#ReportTargetLink'],
        },
      },
    },
    {
      name: 'reason',
      label: '反馈原因',
      type: 'select',
      required: true,
      defaultValue: 'broken_link',
      options: [
        { label: '合作咨询', value: 'cooperation' },
        { label: '内容建议', value: 'suggestion' },
        { label: '资源失效 / 无法播放或加载异常', value: 'broken_link' },
        { label: '违规或不当内容', value: 'inappropriate' },
        { label: '侵权/版权问题', value: 'copyright' },
        { label: '垃圾广告', value: 'spam' },
        { label: '其他问题', value: 'other' },
      ],
      admin: {
        condition: (_data, _siblingData, { operation }) => operation === 'create',
        components: {
          Cell: '/components/payload/ReportReasonCell#ReportReasonCell',
        },
      },
    },
    {
      name: 'details',
      label: '补充说明',
      type: 'textarea',
      maxLength: 500,
      admin: {
        condition: (_data, _siblingData, { operation }) => operation === 'create',
      },
    },
    {
      name: 'status',
      label: '处理状态',
      type: 'select',
      required: true,
      defaultValue: 'pending',
      index: true,
      options: [
        { label: '待处理', value: 'pending' },
        { label: '已处理', value: 'resolved' },
        { label: '已忽略', value: 'dismissed' },
      ],
    },
  ],
}
