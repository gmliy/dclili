import type { CollectionConfig } from 'payload'

import { getVerifiedReqUser, isAdmin, isAdminField, isAdminOrSelf } from '../access/roles'
import {
  invalidateAdminAnalyticsCache,
  invalidateCommentsCache,
  invalidateContentListCache,
  invalidateCreatorProfileCache,
  invalidateTaxonomyStatsCache,
} from '../lib/runtimeCache'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: {
    singular: '用户',
    plural: '用户管理',
  },
  admin: {
    useAsTitle: 'email',
    group: '系统管理',
    defaultColumns: ['email', 'nickname', 'role', 'vipExpiresAt', 'createdAt'],
  },
  indexes: [
    { fields: ['role', 'vipExpiresAt'] },
  ],
  auth: {
    tokenExpiration: 60 * 60 * 24 * 7, // 7 天登录态
    maxLoginAttempts: 10,
    lockTime: 15 * 60 * 1000, // 连续输错 10 次锁定 15 分钟，防止 /admin 与 /api/users/login 暴力撞库
  },
  access: {
    read: isAdminOrSelf,
    // 禁止匿名直接调用 Payload 原生 POST /api/users 绕过限流与人机验证；
    // 后台首个管理员初始化与前台 /site-api/auth/register 均通过内部通道创建。
    create: isAdmin,
    update: isAdminOrSelf,
    delete: isAdmin,
    admin: ({ req }) => {
      const user = getVerifiedReqUser(req)
      return user?.role === 'admin'
    },
  },
  hooks: {
    beforeChange: [
      async ({ data, operation, originalDoc, req }) => {
        if (operation === 'create') {
          const isPublicRegister = Boolean(req.context?.fromPublicRegister)
          if (!isPublicRegister) {
            const existing = await req.payload.count({
              collection: 'users',
              overrideAccess: true,
              req,
            })
            // 仅允许通过后台初始化创建首个账号时自动赋予管理员权限，防止前台 /register 被抢注提权
            if (existing.totalDocs === 0) {
              return {
                ...data,
                role: 'admin',
                sessionVersion: 0,
              }
            }
          }
          // 非管理员创建账号时强制降级为普通用户
          const currentUser = getVerifiedReqUser(req)
          if (currentUser?.role !== 'admin') {
            return {
              ...data,
              role: 'member',
              vipExpiresAt: null,
              sessionVersion: 0,
            }
          }
        }

        if (operation === 'update') {
          const nextData = { ...data }
          const currentUser = getVerifiedReqUser(req)
          // 禁止普通用户通过 Payload 原生 /api/users/<id> 免密篡改绑定邮箱
          if (
            currentUser &&
            currentUser.role !== 'admin' &&
            typeof originalDoc?.email === 'string' &&
            typeof nextData.email === 'string' &&
            nextData.email.trim().toLowerCase() !== originalDoc.email.trim().toLowerCase()
          ) {
            nextData.email = originalDoc.email
          }
          if (typeof nextData.password === 'string' && nextData.password.length > 0) {
            const prevVersion = Number((originalDoc as { sessionVersion?: number } | undefined)?.sessionVersion ?? 0)
            nextData.sessionVersion = (Number.isFinite(prevVersion) ? prevVersion : 0) + 1
          }
          return nextData
        }

        return data
      },
    ],
    afterChange: [
      ({ doc, previousDoc, operation }) => {
        if (doc?.id !== undefined && doc?.id !== null) {
          invalidateCreatorProfileCache(doc.id)
        } else {
          invalidateCreatorProfileCache()
        }
        // 新注册用户尚无已发布作品与评论，仅失效后台统计缓存，跳过全站内容列表/分类统计/评论缓存失效，避免新用户注册引发缓存雪崩
        if (operation === 'create') {
          invalidateAdminAnalyticsCache()
          return
        }
        const prevAvatar = typeof previousDoc?.avatar === 'object' ? previousDoc?.avatar?.id : previousDoc?.avatar
        const nextAvatar = typeof doc?.avatar === 'object' ? doc?.avatar?.id : doc?.avatar
        const profileChanged =
          !previousDoc ||
          previousDoc.nickname !== doc?.nickname ||
          previousDoc.bio !== doc?.bio ||
          prevAvatar !== nextAvatar
        const badgeChanged =
          !previousDoc ||
          previousDoc.role !== doc?.role ||
          previousDoc.vipExpiresAt !== doc?.vipExpiresAt
        if (profileChanged) {
          invalidateTaxonomyStatsCache()
          invalidateContentListCache()
        }
        if (badgeChanged) {
          invalidateAdminAnalyticsCache()
        }
        if (profileChanged || badgeChanged) {
          invalidateCommentsCache()
        }
      },
    ],
    afterDelete: [
      ({ doc }) => {
        if (doc?.id !== undefined && doc?.id !== null) {
          invalidateCreatorProfileCache(doc.id)
        } else {
          invalidateCreatorProfileCache()
        }
        invalidateAdminAnalyticsCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
        invalidateCommentsCache()
      },
    ],
  },
  fields: [
    {
      name: 'nickname',
      label: '昵称',
      type: 'text',
      maxLength: 32,
    },
    {
      name: 'avatar',
      label: '头像',
      type: 'upload',
      relationTo: 'media',
      access: {
        update: isAdminField,
      },
    },
    {
      name: 'bio',
      label: '个人简介',
      type: 'textarea',
      maxLength: 300,
    },
    {
      name: 'role',
      label: '角色权限',
      type: 'select',
      required: true,
      index: true,
      defaultValue: 'member',
      saveToJWT: true,
      options: [
        { label: '管理员 (Admin)', value: 'admin' },
        { label: 'VIP 会员', value: 'vip' },
        { label: '普通用户', value: 'member' },
      ],
      access: {
        update: isAdminField,
      },
      admin: {
        description: '管理员可进入后台管理内容，VIP 会员在有效期内可浏览 VIP 专属内容',
      },
    },
    {
      name: 'vipExpiresAt',
      label: 'VIP 到期时间',
      type: 'date',
      index: true,
      access: {
        update: isAdminField,
      },
      admin: {
        description: '留空且角色为 VIP 时视为永久 VIP；使用兑换码开通时将自动顺延到期时间',
        date: {
          pickerAppearance: 'dayAndTime',
        },
      },
    },
    {
      name: 'followersCount',
      label: '粉丝数',
      type: 'number',
      defaultValue: 0,
      access: {
        update: isAdminField,
      },
      admin: {
        readOnly: true,
        position: 'sidebar',
      },
    },
    {
      name: 'sessionVersion',
      label: '会话版本号',
      type: 'number',
      defaultValue: 0,
      saveToJWT: true,
      access: {
        update: isAdminField,
      },
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: '修改或重置密码时自动递增，使其他设备上的旧登录态立即失效',
      },
    },
  ],
}
