import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { getEffectiveImageSettings, getOriginalsArchiveDir } from '@/lib/imageOptimizer'
import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可查看图片压缩设置' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'admin:image-settings:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const settings = await getEffectiveImageSettings()
    return NextResponse.json({
      ok: true,
      settings,
      originalsDir: getOriginalsArchiveDir(),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[admin/image-settings] 读取失败:', error)
    return NextResponse.json({ error: '读取图片压缩设置失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可修改图片压缩设置' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:image-settings', {
    limit: 30,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  let body: {
    autoCompress?: boolean
    maxDimension?: number
    webpQuality?: number
    keepOriginal?: boolean
    deleteImportArchiveAfterSuccess?: boolean
    bulkImportDuplicateStrategy?: 'skip' | 'overwrite'
  } = {}
  try {
    const raw = await request.json()
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return NextResponse.json({ error: '请求格式无效' }, { status: 400 })
    }
    body = raw as typeof body
  } catch {
    return NextResponse.json({ error: '请求格式无效' }, { status: 400 })
  }

  const rawDim = Number(body.maxDimension ?? 2400)
  const rawQual = Number(body.webpQuality ?? 80)
  const maxDimension = Number.isFinite(rawDim) ? Math.min(Math.max(Math.floor(rawDim), 800), 4096) : 2400
  const webpQuality = Number.isFinite(rawQual) ? Math.min(Math.max(Math.floor(rawQual), 50), 95) : 80

  try {
    const payload = await getPayloadClient()
    const updateData: Record<string, unknown> = {
      imageAutoCompress: body.autoCompress !== false,
      imageMaxDimension: maxDimension,
      imageWebpQuality: webpQuality,
      imageKeepOriginal: body.keepOriginal === true,
      deleteImportArchiveAfterSuccess: body.deleteImportArchiveAfterSuccess !== false,
    }
    if (body.bulkImportDuplicateStrategy === 'skip' || body.bulkImportDuplicateStrategy === 'overwrite') {
      updateData.bulkImportDuplicateStrategy = body.bulkImportDuplicateStrategy
    }
    await payload.updateGlobal({
      slug: 'site-settings',
      data: updateData,
      overrideAccess: true,
    })

    const updated = await getEffectiveImageSettings()
    await recordAdminAudit({
      payload,
      operator: user,
      action: 'image_settings_update',
      targetType: 'site-settings',
      targetCount: 1,
      summary: `更新图片压缩设置：${updated.autoCompress ? '开启' : '关闭'}自动压缩，最大边长 ${updated.maxDimension}px，WebP 质量 ${updated.webpQuality}`,
    })
    return NextResponse.json({
      ok: true,
      settings: updated,
      originalsDir: getOriginalsArchiveDir(),
    })
  } catch (error) {
    console.error('[admin/image-settings] 保存失败:', error)
    return NextResponse.json({ error: '保存图片压缩设置失败' }, { status: 500 })
  }
}
