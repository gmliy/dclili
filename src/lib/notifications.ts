import type { PayloadRequest } from 'payload'

import { getPayloadClient } from '@/lib/payload'
import { getCachedOrCompute, invalidateUnreadCountCache } from '@/lib/runtimeCache'
import { sendAdminAlert } from '@/lib/webhook'

type CreateNotificationInput = {
  recipientId: number
  actorId?: number | null
  type: 'comment' | 'follow' | 'vip' | 'system'
  title: string
  message?: string
  link?: string
  req?: PayloadRequest
}

const UNREAD_COUNT_CACHE_TTL_MS = 20_000

export async function createNotification(input: CreateNotificationInput): Promise<void> {
  try {
    if (input.actorId && input.actorId === input.recipientId) return
    const payload = input.req?.payload ?? (await getPayloadClient())
    await payload.create({
      collection: 'notifications',
      data: {
        recipient: input.recipientId,
        ...(input.actorId ? { actor: input.actorId } : {}),
        type: input.type,
        title: input.title,
        message: input.message || '',
        link: input.link || '',
        read: false,
      },
      overrideAccess: true,
      ...(input.req ? { req: input.req } : {}),
    })
    invalidateUnreadCountCache(input.recipientId)
  } catch (err) {
    console.error('[notifications] create error:', err)
  }
}

/**
 * 批量通知站点管理员（用于新投稿、新举报、待审核评论等后台待办提醒）
 */
export async function notifyAdmins(input: {
  actorId?: number | null
  type?: 'comment' | 'follow' | 'vip' | 'system'
  title: string
  message?: string
  link?: string
}): Promise<void> {
  try {
    const payload = await getPayloadClient()
    const adminsRes = await payload.find({
      collection: 'users',
      where: { role: { equals: 'admin' } },
      limit: 10,
      pagination: false,
      depth: 0,
      select: {},
      overrideAccess: true,
    })
    await Promise.all([
      ...adminsRes.docs.map((admin) =>
        createNotification({
          recipientId: admin.id,
          actorId: input.actorId ?? null,
          type: input.type ?? 'system',
          title: input.title,
          message: input.message,
          link: input.link,
        }),
      ),
      sendAdminAlert({
        title: input.title,
        message: input.message,
        link: input.link,
      }),
    ])
  } catch (err) {
    console.error('[notifications] notifyAdmins error:', err)
  }
}

export async function getUnreadNotificationCount(userId: number | null | undefined): Promise<number> {
  if (!userId) return 0
  try {
    return await getCachedOrCompute(`unread:${userId}`, UNREAD_COUNT_CACHE_TTL_MS, async () => {
      const payload = await getPayloadClient()
      const res = await payload.count({
        collection: 'notifications',
        where: {
          and: [{ recipient: { equals: userId } }, { read: { equals: false } }],
        },
        overrideAccess: true,
      })
      return res.totalDocs
    }, { staleWhileRevalidateMs: 60_000 })
  } catch {
    return 0
  }
}
