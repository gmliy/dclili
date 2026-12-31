import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'
import { withLock } from '../lib/lock'
import { createNotification } from '../lib/notifications'
import { computeNextVipState } from '../lib/payment'
import { invalidateAdminAnalyticsCache } from '../lib/runtimeCache'
import type { User } from '../payload-types'

const ORDER_DATE_FORMATTER_ZH = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function formatOrderDate(dateString: string | null | undefined): string {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  return ORDER_DATE_FORMATTER_ZH.format(date)
}

export const Orders: CollectionConfig = {
  slug: 'orders',
  labels: {
    singular: '支付订单',
    plural: '支付订单',
  },
  admin: {
    useAsTitle: 'orderNo',
    group: '互动与会员',
    defaultColumns: ['orderNo', 'user', 'provider', 'amountCents', 'status', 'paidAt'],
    components: {
      beforeListTable: ['/components/payload/OrderListActions#OrderListActions'],
    },
  },
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    beforeChange: [
      ({ data, operation, originalDoc }) => {
        if (
          (operation === 'create' || originalDoc?.status !== 'paid') &&
          data.status === 'paid' &&
          !data.paidAt &&
          !originalDoc?.paidAt
        ) {
          return {
            ...data,
            paidAt: new Date().toISOString(),
          }
        }
        return data
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        invalidateAdminAnalyticsCache()
        if (req.context?.skipOrderVipSync) return
        const prevStatus = operation === 'update' ? previousDoc?.status : undefined
        const nextStatus = doc.status
        if (operation === 'create') {
          if (nextStatus !== 'paid') return
        } else if (operation === 'update') {
          if (prevStatus === nextStatus) return
        } else {
          return
        }

        const userId =
          typeof doc.user === 'object' && doc.user ? Number(doc.user.id) : Number(doc.user)
        if (!Number.isFinite(userId) || userId <= 0) return

        // 与在线支付履约和卡密兑换共享 user:vip:<userId> 锁，防止并发覆写 VIP 有效期
        await withLock(`user:vip:${userId}`, async () => {
          const user = (await req.payload
            .findByID({
              collection: 'users',
              id: userId,
              overrideAccess: true,
              req,
            })
            .catch(() => null)) as User | null
          if (!user) return

          const durationDays = Math.max(0, Number(doc.durationDays ?? 0))

          // 管理员后台手动建单（直接已支付）或手动补单（非已支付 -> 已支付）：自动补发 VIP 权益
          if (nextStatus === 'paid' && (operation === 'create' || prevStatus !== 'paid')) {
            const { nextRole, nextExpiry } = computeNextVipState(user, durationDays)
            await req.payload.update({
              collection: 'users',
              id: user.id,
              data: {
                role: nextRole,
                vipExpiresAt: nextExpiry,
              },
              overrideAccess: true,
              req,
            })

            await createNotification({
              recipientId: user.id,
              type: 'vip',
              title: `订单已确认到账：${doc.planName}`,
              message: nextExpiry
                ? `订单 ${doc.orderNo} 已由管理员确认，VIP 有效期至 ${formatOrderDate(nextExpiry)}`
                : `订单 ${doc.orderNo} 已由管理员确认，您已获得永久 VIP 权限`,
              link: '/account',
              req,
            })
            return
          }

          // 管理员后台操作退款：已支付 -> 已退款，自动扣减或收回对应 VIP 权益
          if (prevStatus === 'paid' && nextStatus === 'refunded') {
            let nextRole: User['role'] = user.role
            let nextExpiry: string | null = user.vipExpiresAt ?? null

            if (durationDays === 0) {
              // 回收永久 VIP 前，核查用户是否仍持有其他有效的永久订单或已兑换的永久卡密
              const [otherLifetimeOrders, otherLifetimeCodes] = await Promise.all([
                req.payload.count({
                  collection: 'orders',
                  where: {
                    and: [
                      { user: { equals: user.id } },
                      { id: { not_equals: doc.id } },
                      { status: { equals: 'paid' } },
                      { durationDays: { equals: 0 } },
                    ],
                  },
                  overrideAccess: true,
                  req,
                }),
                req.payload.count({
                  collection: 'redeem-codes',
                  where: {
                    and: [
                      { usedBy: { equals: user.id } },
                      { status: { equals: 'used' } },
                      { durationDays: { equals: 0 } },
                    ],
                  },
                  overrideAccess: true,
                  req,
                }),
              ])
              const stillHasLifetime =
                otherLifetimeOrders.totalDocs > 0 || otherLifetimeCodes.totalDocs > 0
              if (!stillHasLifetime) {
                if (user.role !== 'admin') {
                  nextRole = 'member'
                }
                nextExpiry = null
              }
            } else if (user.vipExpiresAt) {
              const currentMs = new Date(user.vipExpiresAt).getTime()
              if (Number.isFinite(currentMs)) {
                const reducedMs = currentMs - durationDays * 24 * 60 * 60 * 1000
                if (reducedMs <= Date.now()) {
                  if (user.role !== 'admin') {
                    nextRole = 'member'
                  }
                  nextExpiry = null
                } else {
                  nextExpiry = new Date(reducedMs).toISOString()
                }
              }
            }

            await req.payload.update({
              collection: 'users',
              id: user.id,
              data: {
                role: nextRole,
                vipExpiresAt: nextExpiry,
              },
              overrideAccess: true,
              req,
            })

            const stillLifetime = nextRole === 'admin' || (nextRole === 'vip' && !nextExpiry)
            await createNotification({
              recipientId: user.id,
              type: 'vip',
              title: `订单已退款：${doc.planName}`,
              message: nextExpiry
                ? `订单 ${doc.orderNo} 已完成退款，对应 VIP 时长已扣减，当前有效期至 ${formatOrderDate(nextExpiry)}`
                : stillLifetime
                  ? `订单 ${doc.orderNo} 已完成退款，你仍保留其他有效 VIP 权益`
                  : `订单 ${doc.orderNo} 已完成退款，对应 VIP 权益已回收`,
              link: '/account',
              req,
            })
          }
        })
      },
    ],
    afterDelete: [
      () => {
        invalidateAdminAnalyticsCache()
      },
    ],
  },
  indexes: [
    { fields: ['status', 'paidAt'] },
  ],
  fields: [
    {
      name: 'orderNo',
      label: '订单号',
      type: 'text',
      required: true,
      unique: true,
      index: true,
    },
    {
      name: 'user',
      label: '下单用户',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      index: true,
    },
    {
      name: 'plan',
      label: '购买套餐',
      type: 'relationship',
      relationTo: 'plans',
      required: true,
    },
    {
      name: 'planName',
      label: '套餐名称快照',
      type: 'text',
      required: true,
    },
    {
      name: 'durationDays',
      label: '有效天数快照（0 为永久）',
      type: 'number',
      required: true,
    },
    {
      type: 'row',
      fields: [
        {
          name: 'amountCents',
          label: '实付金额（分）',
          type: 'number',
          required: true,
          admin: { width: '50%' },
        },
        {
          name: 'currency',
          label: '币种',
          type: 'select',
          required: true,
          defaultValue: 'CNY',
          options: [
            { label: '人民币 (CNY)', value: 'CNY' },
            { label: '美元 (USD)', value: 'USD' },
          ],
          admin: { width: '50%' },
        },
      ],
    },
    {
      name: 'provider',
      label: '支付渠道',
      type: 'select',
      required: true,
      options: [
        { label: 'Stripe', value: 'stripe' },
        { label: '易支付（支付宝）', value: 'epay_alipay' },
        { label: '易支付（微信）', value: 'epay_wxpay' },
      ],
    },
    {
      name: 'providerTradeNo',
      label: '第三方交易单号',
      type: 'text',
      index: true,
    },
    {
      name: 'status',
      label: '订单状态',
      type: 'select',
      required: true,
      defaultValue: 'pending',
      index: true,
      options: [
        { label: '待支付', value: 'pending' },
        { label: '已支付', value: 'paid' },
        { label: '已关闭/失败', value: 'failed' },
        { label: '已退款', value: 'refunded' },
      ],
    },
    {
      name: 'paidAt',
      label: '支付时间',
      type: 'date',
      index: true,
      admin: {
        date: {
          pickerAppearance: 'dayAndTime',
          displayFormat: 'yyyy-MM-dd HH:mm',
        },
      },
    },
  ],
}
