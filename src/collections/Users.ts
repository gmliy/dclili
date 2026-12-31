import { APIError, type CollectionConfig } from 'payload'

import { getVerifiedReqUser, isAdmin, isAdminField, isAdminOrSelf } from '../access/roles'
import {
  getSiteSettingsCacheEntry,
  invalidateAdminAnalyticsCache,
  invalidateCommentsCache,
  invalidateContentListCache,
  invalidateCreatorProfileCache,
  invalidateTaxonomyStatsCache,
} from '../lib/runtimeCache'
import { escapeHtml } from '../lib/security'
import { getAccountBanStatus } from '../lib/userRestrictions'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: {
    singular: '用户',
    plural: '用户管理',
  },
  admin: {
    useAsTitle: 'email',
    group: '系统管理',
    defaultColumns: ['email', 'nickname', 'role', 'emailVerified', 'vipExpiresAt', 'createdAt'],
    components: {
      beforeListTable: ['/components/payload/UserListActions#UserListActions'],
    },
  },
  indexes: [
    { fields: ['role', 'vipExpiresAt'] },
  ],
  auth: {
    tokenExpiration: 60 * 60 * 24 * 7, // 7 天登录态
    maxLoginAttempts: 10,
    lockTime: 15 * 60 * 1000, // 连续输错 10 次锁定 15 分钟，防止 /admin 与 /api/users/login 暴力撞库
    cookies: {
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Lax',
    },
    forgotPassword: {
      generateEmailSubject: () => '重置你的 dclili 管理后台登录密码',
      generateEmailHTML: (args) => {
        const token = args?.token || ''
        const serverUrl = (
          process.env.SERVER_URL ||
          process.env.NEXT_PUBLIC_SERVER_URL ||
          'http://localhost:3000'
        ).replace(/\/+$/, '')
        const resetUrl = `${serverUrl}/admin/reset/${encodeURIComponent(token)}`
        const safeUrl = escapeHtml(resetUrl)
        return `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif; max-width: 520px; margin: 0 auto; padding: 28px 24px; color: #111111; background: #ffffff; border: 1px solid #ebebeb; border-radius: 10px;">
            <p style="margin: 0 0 8px; font-size: 12px; letter-spacing: 0.12em; color: #737373;">DCLILI 管理后台</p>
            <h2 style="margin: 0 0 14px; font-size: 20px; font-weight: 600; color: #111111;">重置登录密码</h2>
            <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.7; color: #404040;">
              我们收到了你的密码重置请求，请点击下方按钮设置新密码：
            </p>
            <p style="margin: 24px 0;">
              <a href="${safeUrl}" style="display: inline-block; background: #111111; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-size: 14px; font-weight: 500;">
                立即重置密码
              </a>
            </p>
            <p style="margin: 0 0 8px; font-size: 12px; color: #737373;">如果按钮无法点击，请复制以下链接到浏览器打开：</p>
            <p style="margin: 0 0 20px; font-size: 12px; line-height: 1.6; word-break: break-all; color: #525252;">${safeUrl}</p>
            <p style="margin: 0; font-size: 12px; color: #8a8a8a;">如非本人操作，请忽略此邮件。</p>
          </div>
        `
      },
    },
  },
  access: {
    read: isAdminOrSelf,
    // 禁止匿名直接调用 Payload 原生 POST /api/users 绕过限流与人机验证；
    // 后台首个管理员初始化与前台 /site-api/auth/register 均通过内部通道创建。
    create: isAdmin,
    update: isAdminOrSelf,
    delete: isAdmin,
    unlock: isAdmin,
    admin: ({ req }) => {
      const user = getVerifiedReqUser(req)
      return user?.role === 'admin'
    },
  },
  hooks: {
    beforeLogin: [
      async ({ req, user }) => {
        const typedUser = user as {
          role?: string | null
          bannedUntil?: string | null
          lockUntil?: string | null
          emailVerified?: boolean | null
        } | null
        if (!typedUser || typedUser.role === 'admin') {
          return user
        }
        const ban = getAccountBanStatus(typedUser as never)
        if (ban.active) {
          throw new APIError('账号已被封禁，无法登录', 403)
        }
        if (typedUser.lockUntil) {
          const lockMs = Date.parse(typedUser.lockUntil)
          if (Number.isFinite(lockMs) && lockMs > Date.now()) {
            throw new APIError('账号已被临时锁定，请稍后再试', 403)
          }
        }
        const cachedSettings = getSiteSettingsCacheEntry<{ requireEmailVerification?: boolean }>()
        let requireEmailVerification = cachedSettings?.data?.requireEmailVerification
        if (requireEmailVerification === undefined) {
          const settingsDoc = (await req.payload
            .findGlobal({
              slug: 'site-settings',
              depth: 0,
              overrideAccess: true,
            })
            .catch(() => null)) as { requireEmailVerification?: boolean } | null
          requireEmailVerification = settingsDoc?.requireEmailVerification === true
        }
        if (requireEmailVerification && typedUser.emailVerified === false) {
          throw new APIError('请先完成邮箱验证后再登录', 403)
        }
        return user
      },
    ],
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
            if (currentUser && currentUser.role !== 'admin' && !req.context?.allowPasswordChange) {
              throw new APIError('请通过账户安全页面校验原密码后修改密码', 403)
            }
            const prevVersion = Number((originalDoc as { sessionVersion?: number } | undefined)?.sessionVersion ?? 0)
            nextData.sessionVersion = (Number.isFinite(prevVersion) ? prevVersion : 0) + 1
            nextData.sessions = []
          }
          // 设置未来封禁时间时，同步递增 sessionVersion 并清空 sessions 立即吊销旧会话
          if (typeof nextData.bannedUntil === 'string' && nextData.bannedUntil.trim().length > 0) {
            const banMs = Date.parse(nextData.bannedUntil)
            const prevBan = (originalDoc as { bannedUntil?: string | null } | undefined)?.bannedUntil
            if (Number.isFinite(banMs) && banMs > Date.now() && nextData.bannedUntil !== prevBan) {
              const prevVersion = Number(
                (nextData.sessionVersion ?? (originalDoc as { sessionVersion?: number } | undefined)?.sessionVersion) ?? 0,
              )
              nextData.sessionVersion = (Number.isFinite(prevVersion) ? prevVersion : 0) + 1
              nextData.sessions = []
            }
          }
          // 管理员手动勾选已验证时自动补全验证时间并清理旧令牌
          const prevVerified = (originalDoc as { emailVerified?: boolean | null } | undefined)?.emailVerified
          if (nextData.emailVerified === true && prevVerified === false) {
            if (!nextData.emailVerifiedAt) {
              nextData.emailVerifiedAt = new Date().toISOString()
            }
            nextData.emailVerifyTokenHash = null
            nextData.emailVerifyExpiresAt = null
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
        { label: '管理员', value: 'admin' },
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
          displayFormat: 'yyyy-MM-dd HH:mm',
        },
        components: {
          Cell: '/components/payload/UserVipExpiresCell#UserVipExpiresCell',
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
      name: 'emailVerified',
      label: '邮箱已验证',
      type: 'checkbox',
      defaultValue: true,
      access: {
        update: isAdminField,
      },
      admin: {
        position: 'sidebar',
        description: '开启「注册需验证邮箱」后，新注册用户需点击验证邮件链接才会变为已验证；管理员可在此手动切换',
      },
    },
    {
      name: 'emailVerifiedAt',
      label: '邮箱验证时间',
      type: 'date',
      access: {
        update: isAdminField,
      },
      admin: {
        readOnly: true,
        position: 'sidebar',
        date: {
          pickerAppearance: 'dayAndTime',
          displayFormat: 'yyyy-MM-dd HH:mm',
        },
      },
    },
    {
      name: 'emailVerifyTokenHash',
      label: '邮箱验证令牌哈希',
      type: 'text',
      hidden: true,
      access: {
        read: () => false,
        update: () => false,
      },
    },
    {
      name: 'emailVerifyExpiresAt',
      label: '邮箱验证令牌过期时间',
      type: 'date',
      hidden: true,
      access: {
        read: () => false,
        update: () => false,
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
    {
      name: 'bannedUntil',
      label: '账号封禁到期时间',
      type: 'date',
      access: {
        update: isAdminField,
      },
      admin: {
        position: 'sidebar',
        description: '为空表示未封禁；设置为远期时间（如 2099 年）表示永久封禁，到期后自动恢复登录',
        date: {
          pickerAppearance: 'dayAndTime',
          displayFormat: 'yyyy-MM-dd HH:mm',
        },
      },
    },
    {
      name: 'commentBannedUntil',
      label: '禁止评论到期时间',
      type: 'date',
      access: {
        update: isAdminField,
      },
      admin: {
        position: 'sidebar',
        description: '在到期时间前禁止发表评论；设置为 2099 年表示永久禁言',
        date: {
          pickerAppearance: 'dayAndTime',
          displayFormat: 'yyyy-MM-dd HH:mm',
        },
      },
    },
    {
      name: 'submitBannedUntil',
      label: '禁止投稿到期时间',
      type: 'date',
      access: {
        update: isAdminField,
      },
      admin: {
        position: 'sidebar',
        description: '在到期时间前禁止前台投稿；设置为 2099 年表示永久禁投',
        date: {
          pickerAppearance: 'dayAndTime',
          displayFormat: 'yyyy-MM-dd HH:mm',
        },
      },
    },
  ],
}
