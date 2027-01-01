import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { invalidateIntegrationsCache } from '@/lib/integrations'
import { withLock } from '@/lib/lock'
import { invalidateMaintenanceGateCache } from '@/lib/maintenanceGate'
import { createNotification } from '@/lib/notifications'
import { formatDateTime, getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateAdminAnalyticsCache, invalidateAllRuntimeCaches } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'

function readSystemMetrics() {
  let disk: { usedBytes: number; totalBytes: number; usedPercent: number } | null = null
  try {
    const stat = fs.statfsSync(process.cwd())
    const totalBytes = Number(stat.blocks) * Number(stat.bsize)
    const availBytes = Number(stat.bavail) * Number(stat.bsize)
    const usedBytes = Math.max(0, totalBytes - availBytes)
    if (Number.isFinite(totalBytes) && totalBytes > 0) {
      disk = {
        usedBytes,
        totalBytes,
        usedPercent: Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100))),
      }
    }
  } catch {
    disk = null
  }

  const totalMemBytes = os.totalmem()
  const freeMemBytes = os.freemem()
  const usedMemBytes = Math.max(0, totalMemBytes - freeMemBytes)
  const rssBytes = process.memoryUsage().rss

  return {
    disk,
    memory: {
      rssBytes,
      usedBytes: usedMemBytes,
      totalBytes: totalMemBytes,
      usedPercent:
        totalMemBytes > 0
          ? Math.min(100, Math.max(0, Math.round((usedMemBytes / totalMemBytes) * 100)))
          : 0,
    },
    uptimeSeconds: Math.max(0, Math.floor(process.uptime())),
  }
}

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

function isCronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  const authHeader = req.headers.get('authorization') || ''
  const expected = `Bearer ${secret}`
  const actualBuf = Buffer.from(authHeader, 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  if (actualBuf.length !== expectedBuf.length) return false
  return crypto.timingSafeEqual(actualBuf, expectedBuf)
}

async function authorizeAdminOrCron(req: Request): Promise<'ok' | 'unauthenticated' | 'forbidden'> {
  if (isCronAuthorized(req)) return 'ok'
  const user = await getCurrentUser()
  if (!user) return 'unauthenticated'
  return user.role === 'admin' ? 'ok' : 'forbidden'
}

export async function GET(req: Request) {
  const isCron = isCronAuthorized(req)
  const user = isCron ? null : await getCurrentUser()
  if (!isCron && !user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (!isCron && user?.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可访问维护接口' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (!isCron && user) {
    const rate = checkRateLimit(req, 'admin:maintenance:get', {
      limit: 60,
      windowMs: 10 * 60 * 1000,
      keySuffix: `u:${user.id}`,
    })
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds)
    }
  }

  const url = new URL(req.url)
  const rawHours = Number(url.searchParams.get('orderHours') ?? 24)
  const orderHours = Number.isFinite(rawHours) ? Math.min(Math.max(Math.floor(rawHours), 1), 720) : 24
  const cutoffIso = new Date(Date.now() - orderHours * 3600 * 1000).toISOString()
  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const expiringWindowIso = new Date(nowMs + 3 * 24 * 3600 * 1000).toISOString()

  try {
    const payload = await getPayloadClient()

    const [
      staleOrdersRes,
      expiredVipRes,
      expiringVipRes,
      scheduledVideosRes,
      scheduledGalleriesRes,
      scheduledArticlesRes,
    ] = await Promise.all([
      payload.count({
        collection: 'orders',
        where: {
          and: [
            { status: { equals: 'pending' } },
            { createdAt: { less_than: cutoffIso } },
          ],
        },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'users',
        where: {
          and: [
            { role: { equals: 'vip' } },
            { vipExpiresAt: { exists: true } },
            { vipExpiresAt: { less_than: nowIso } },
          ],
        },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'users',
        where: {
          and: [
            { role: { equals: 'vip' } },
            { vipExpiresAt: { exists: true } },
            { vipExpiresAt: { greater_than_equal: nowIso } },
            { vipExpiresAt: { less_than_equal: expiringWindowIso } },
          ],
        },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'videos',
        where: {
          and: [
            { status: { equals: 'published' } },
            { publishedAt: { greater_than: nowIso } },
          ],
        },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'galleries',
        where: {
          and: [
            { status: { equals: 'published' } },
            { publishedAt: { greater_than: nowIso } },
          ],
        },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'articles',
        where: {
          and: [
            { status: { equals: 'published' } },
            { publishedAt: { greater_than: nowIso } },
          ],
        },
        overrideAccess: true,
      }),
    ])

    return NextResponse.json({
      orderHours,
      stalePendingOrders: staleOrdersRes.totalDocs,
      expiredVipUsers: expiredVipRes.totalDocs,
      expiringVipUsers: expiringVipRes.totalDocs,
      scheduledContent: {
        videos: scheduledVideosRes.totalDocs,
        galleries: scheduledGalleriesRes.totalDocs,
        articles: scheduledArticlesRes.totalDocs,
        total:
          scheduledVideosRes.totalDocs +
          scheduledGalleriesRes.totalDocs +
          scheduledArticlesRes.totalDocs,
      },
      systemMetrics: readSystemMetrics(),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[admin/maintenance] 查询失败:', error)
    return NextResponse.json({ error: '维护状态查询失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}

export async function POST(req: Request) {
  if (!isCronAuthorized(req) && !isSameOriginRequest(req)) {
    return forbiddenOriginResponse()
  }

  const auth = await authorizeAdminOrCron(req)
  if (auth === 'unauthenticated') {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }
  if (auth !== 'ok') {
    return NextResponse.json({ error: '仅管理员可执行清理操作' }, { status: 403 })
  }

  const rate = checkRateLimit(req, 'admin:maintenance', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  let body: {
    action?: 'revalidate' | 'cleanup'
    expirePendingOrders?: boolean
    demoteExpiredVips?: boolean
    notifyExpiringVips?: boolean
    orderHours?: number
  } = {}
  try {
    const raw = await req.json()
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      body = raw as typeof body
    }
  } catch {
    body = {}
  }

  if (body.action === 'revalidate') {
    try {
      invalidateAllRuntimeCaches()
      invalidateIntegrationsCache()
      invalidateMaintenanceGateCache()
      try {
        revalidatePath('/', 'layout')
      } catch {
        // 忽略非 RSC 渲染上下文中的 revalidatePath 异常
      }
      const adminUser = isCronAuthorized(req) ? null : await getCurrentUser()
      const payload = await getPayloadClient()
      await recordAdminAudit({
        payload,
        operator: adminUser ? { id: adminUser.id, email: adminUser.email } : { email: 'cron' },
        action: 'cache_revalidate',
        targetType: 'cache',
        targetCount: 1,
        summary: '手动刷新全站运行时与页面缓存',
      })
      return NextResponse.json(
        { ok: true, revalidatedAt: new Date().toISOString() },
        { headers: ADMIN_NO_STORE_HEADERS },
      )
    } catch (error) {
      console.error('[admin/maintenance] 缓存刷新失败:', error)
      return NextResponse.json({ error: '缓存刷新失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
    }
  }

  const expirePendingOrders = body.expirePendingOrders !== false
  const demoteExpiredVips = body.demoteExpiredVips !== false
  const notifyExpiringVips = body.notifyExpiringVips !== false
  const rawHours = Number(body.orderHours ?? 24)
  const orderHours = Number.isFinite(rawHours) ? Math.min(Math.max(Math.floor(rawHours), 1), 720) : 24
  const nowMs = Date.now()
  const cutoffIso = new Date(nowMs - orderHours * 3600 * 1000).toISOString()
  const nowIso = new Date(nowMs).toISOString()
  const expiringWindowIso = new Date(nowMs + 3 * 24 * 3600 * 1000).toISOString()
  const recentReminderCutoffIso = new Date(nowMs - 4 * 24 * 3600 * 1000).toISOString()

  return withLock('admin:maintenance', async () => {
  try {
    const payload = await getPayloadClient()
    let closedOrders = 0
    let demotedVips = 0
    let notifiedExpiringVips = 0

    if (expirePendingOrders) {
      for (let batchIdx = 0; batchIdx < 200; batchIdx += 1) {
        const batch = await payload.find({
          collection: 'orders',
          where: {
            and: [
              { status: { equals: 'pending' } },
              { createdAt: { less_than: cutoffIso } },
            ],
          },
          limit: 100,
          pagination: false,
          depth: 0,
          select: {},
          overrideAccess: true,
        })
        if (batch.docs.length === 0) break

        let closedInBatch = 0
        for (const order of batch.docs) {
          const updated = await payload.update({
            collection: 'orders',
            where: {
              and: [
                { id: { equals: order.id } },
                { status: { equals: 'pending' } },
              ],
            },
            data: { status: 'failed' },
            context: { skipOrderVipSync: true },
            overrideAccess: true,
          })
          if (updated.docs.length > 0) {
            closedOrders += 1
            closedInBatch += 1
          }
        }
        if (batch.docs.length < 100 || closedInBatch === 0) break
      }
    }

    if (demoteExpiredVips) {
      for (let batchIdx = 0; batchIdx < 200; batchIdx += 1) {
        const batch = await payload.find({
          collection: 'users',
          where: {
            and: [
              { role: { equals: 'vip' } },
              { vipExpiresAt: { exists: true } },
              { vipExpiresAt: { less_than: nowIso } },
            ],
          },
          limit: 100,
          pagination: false,
          depth: 0,
          select: {},
          overrideAccess: true,
        })
        if (batch.docs.length === 0) break

        let demotedInBatch = 0
        for (const u of batch.docs) {
          const updated = await withLock(`user:vip:${u.id}`, () =>
            payload.update({
              collection: 'users',
              where: {
                and: [
                  { id: { equals: u.id } },
                  { role: { equals: 'vip' } },
                  { vipExpiresAt: { exists: true } },
                  { vipExpiresAt: { less_than: nowIso } },
                ],
              },
              data: { role: 'member' },
              overrideAccess: true,
            }),
          )
          if (updated.docs.length > 0) {
            demotedVips += 1
            demotedInBatch += 1
          }
        }
        if (batch.docs.length < 100 || demotedInBatch === 0) break
      }
    }

    if (notifyExpiringVips) {
      let page = 1
      while (page <= 50) {
        const batch = await payload.find({
          collection: 'users',
          where: {
            and: [
              { role: { equals: 'vip' } },
              { vipExpiresAt: { exists: true } },
              { vipExpiresAt: { greater_than_equal: nowIso } },
              { vipExpiresAt: { less_than_equal: expiringWindowIso } },
            ],
          },
          limit: 100,
          page,
          depth: 0,
          select: { id: true, vipExpiresAt: true } as never,
          overrideAccess: true,
        })
        if (batch.docs.length === 0) break

        const batchUsers = batch.docs as Array<{ id: number; vipExpiresAt?: string | null }>
        const recentRes = await payload.find({
          collection: 'notifications',
          where: {
            and: [
              { recipient: { in: batchUsers.map((u) => u.id) } },
              { link: { equals: '/vip' } },
              { title: { contains: 'VIP 会员即将到期' } },
              { createdAt: { greater_than_equal: recentReminderCutoffIso } },
            ],
          },
          limit: 500,
          pagination: false,
          depth: 0,
          select: { recipient: true } as never,
          overrideAccess: true,
        })
        const recentlyNotified = new Set<number>()
        for (const n of recentRes.docs as Array<{ recipient?: number | { id?: number } }>) {
          const rid = typeof n.recipient === 'object' ? Number(n.recipient?.id) : Number(n.recipient)
          if (Number.isInteger(rid) && rid > 0) recentlyNotified.add(rid)
        }

        for (const u of batchUsers) {
          if (recentlyNotified.has(u.id)) continue

          await createNotification({
            recipientId: u.id,
            type: 'vip',
            title: 'VIP 会员即将到期提醒',
            message: `你的 VIP 会员将于 ${formatDateTime(u.vipExpiresAt)} 到期，提前续费可无缝顺延有效期并保留全站高清与打包下载特权。`,
            link: '/vip',
          })
          notifiedExpiringVips += 1
        }

        if (!batch.hasNextPage) break
        page += 1
      }
    }

    const affectedTotal = closedOrders + demotedVips + notifiedExpiringVips
    if (affectedTotal > 0) {
      invalidateAdminAnalyticsCache()
      const adminUser = isCronAuthorized(req) ? null : await getCurrentUser()
      await recordAdminAudit({
        payload,
        operator: adminUser ? { id: adminUser.id, email: adminUser.email } : { email: 'cron' },
        action: 'maintenance_run',
        targetType: 'mixed',
        targetCount: affectedTotal,
        summary: `执行系统维护：关闭超时订单 ${closedOrders} 笔，降级过期 VIP ${demotedVips} 人，发送到期提醒 ${notifiedExpiringVips} 人`,
        details: { closedOrders, demotedVips, notifiedExpiringVips, orderHours },
      })
    }

    return NextResponse.json({
      ok: true,
      closedOrders,
      demotedVips,
      notifiedExpiringVips,
      orderHours,
    })
  } catch (error) {
    console.error('[admin/maintenance] 清理失败:', error)
    return NextResponse.json({ error: '清理执行失败' }, { status: 500 })
  }
  })
}
