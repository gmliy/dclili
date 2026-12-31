import fs from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import type { Where } from 'payload'
import sharp, { type Sharp } from 'sharp'

import { recordAdminAudit } from '@/lib/auditLog'
import { archiveOriginalImage, getEffectiveImageSettings } from '@/lib/imageOptimizer'
import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { isS3Configured } from '@/lib/s3Presign'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Media } from '@/payload-types'

export const dynamic = 'force-dynamic'

const MEDIA_DIR = path.resolve(process.cwd(), 'media')
let compressInFlight = false

function isSafeFilename(name: string | null | undefined): name is string {
  return Boolean(name && !name.includes('/') && !name.includes('\\') && !name.includes('..'))
}

function isS3StorageEnabled(): boolean {
  return isS3Configured()
}

function encodeByExt(pipeline: Sharp, ext: string, quality: number): Sharp {
  if (ext === '.jpg' || ext === '.jpeg') {
    return pipeline.jpeg({ quality, mozjpeg: true })
  }
  if (ext === '.png') {
    return pipeline.png({ compressionLevel: 9, palette: true, quality })
  }
  if (ext === '.avif') {
    return pipeline.avif({ quality: Math.max(50, quality - 15) })
  }
  return pipeline.webp({ quality, effort: 4 })
}

async function writeFileAtomic(targetPath: string, data: Buffer): Promise<void> {
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`
  try {
    await fs.writeFile(tmpPath, data)
    await fs.rename(tmpPath, targetPath)
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {})
    throw err
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(req: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json(
      { error: '仅管理员可访问图片压缩工具' },
      { status: 403, headers: PRIVATE_NO_STORE },
    )
  }

  const rate = checkRateLimit(req, 'admin:compress-media:scan', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  const url = new URL(req.url)
  const rawMinKb = Number(url.searchParams.get('minKb') ?? 500)
  const minKb = Number.isFinite(rawMinKb) ? Math.min(Math.max(Math.floor(rawMinKb), 100), 10240) : 500
  const minBytes = minKb * 1024
  const s3Enabled = isS3StorageEnabled()

  try {
    const payload = await getPayloadClient()
    const oversized: Array<{
      id: number
      filename: string
      filesize: number
      width: number | null
      height: number | null
      mimeType: string
    }> = []

    let page = 1
    let totalBytes = 0
    let totalOversized = 0

    while (page <= 20) {
      const res = await payload.find({
        collection: 'media',
        where: {
          and: [
            { filesize: { greater_than: minBytes } },
            {
              or: [
                { mimeType: { not_equals: 'image/gif' } },
                { mimeType: { exists: false } },
              ],
            },
          ],
        },
        sort: '-filesize',
        limit: 100,
        page,
        depth: 0,
        select: { filename: true, filesize: true, width: true, height: true, mimeType: true } as never,
        overrideAccess: true,
      })

      for (const doc of res.docs as Media[]) {
        if (!isSafeFilename(doc.filename)) continue
        const size = Number(doc.filesize ?? 0)
        totalBytes += size
        totalOversized += 1
        if (oversized.length < 50) {
          oversized.push({
            id: doc.id,
            filename: doc.filename,
            filesize: size,
            width: doc.width ?? null,
            height: doc.height ?? null,
            mimeType: doc.mimeType || 'image/*',
          })
        }
      }

      if (!res.hasNextPage) break
      page += 1
    }

    return NextResponse.json({
      minKb,
      totalOversized,
      totalBytes,
      items: oversized,
      s3Enabled,
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[admin/compress-media] 扫描失败:', error)
    return NextResponse.json({ error: '大图扫描失败' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可执行图片压缩' }, { status: 403 })
  }

  const rate = checkRateLimit(req, 'admin:compress-media', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  if (isS3StorageEnabled()) {
    return NextResponse.json({
      ok: true,
      s3Enabled: true,
      processed: 0,
      skipped: 0,
      archivedOriginals: 0,
      bytesBefore: 0,
      bytesAfter: 0,
      savedBytes: 0,
      attemptedIds: [],
      skippedIds: [],
      remainingHint: 0,
      warning: '当前已启用 S3/R2 云存储，本地磁盘批量压缩工具不适用（新上传及批量导入的图片已在入库前自动压缩）。',
    })
  }

  if (compressInFlight) {
    return NextResponse.json(
      { error: '批量压缩任务正在进行中，请等待当前批次完成后再试' },
      { status: 409 },
    )
  }

  compressInFlight = true
  try {
    let body: {
      minKb?: number
      batchSize?: number
      quality?: number
      maxDimension?: number
      keepOriginal?: boolean
      excludeIds?: number[]
    } = {}
    try {
      const raw = await req.json()
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        body = raw as typeof body
      }
    } catch {
      body = {}
    }

    const liveSettings = await getEffectiveImageSettings()
    const rawMinKb = Number(body.minKb ?? 500)
    const minKb = Number.isFinite(rawMinKb) ? Math.min(Math.max(Math.floor(rawMinKb), 100), 10240) : 500
    const minBytes = minKb * 1024
    const rawBatch = Number(body.batchSize ?? 20)
    const batchSize = Number.isFinite(rawBatch) ? Math.min(Math.max(Math.floor(rawBatch), 1), 50) : 20
    const quality = Number.isFinite(Number(body.quality))
      ? Math.min(Math.max(Math.floor(Number(body.quality)), 50), 95)
      : liveSettings.webpQuality
    const maxDim = Number.isFinite(Number(body.maxDimension))
      ? Math.min(Math.max(Math.floor(Number(body.maxDimension)), 800), 4096)
      : liveSettings.maxDimension
    const keepOriginal =
      typeof body.keepOriginal === 'boolean' ? body.keepOriginal : liveSettings.keepOriginal
    const excludeIds = Array.isArray(body.excludeIds)
      ? Array.from(
          new Set(
            body.excludeIds
              .map((id) => Number(id))
              .filter((id) => Number.isInteger(id) && id > 0),
          ),
        ).slice(0, 5000)
      : []
    const payload = await getPayloadClient()
    const whereAnd: Where[] = [
      { filesize: { greater_than: minBytes } },
      {
        or: [
          { mimeType: { not_equals: 'image/gif' } },
          { mimeType: { exists: false } },
        ],
      },
    ]
    if (excludeIds.length > 0) {
      whereAnd.push({ id: { not_in: excludeIds } })
    }

    const res = await payload.find({
      collection: 'media',
      where: { and: whereAnd },
      sort: '-filesize',
      limit: batchSize,
      depth: 0,
      select: { filename: true, filesize: true, width: true, height: true, sizes: true } as never,
      overrideAccess: true,
    })

    let processed = 0
    let skipped = 0
    let archivedOriginals = 0
    let bytesBefore = 0
    let bytesAfter = 0
    const attemptedIds: number[] = []
    const skippedIds: number[] = []

    for (const doc of res.docs as Media[]) {
      attemptedIds.push(doc.id)

      if (!isSafeFilename(doc.filename)) {
        skipped += 1
        skippedIds.push(doc.id)
        continue
      }

      const filePath = path.join(MEDIA_DIR, doc.filename)
      if (!(await fileExists(filePath))) {
        skipped += 1
        skippedIds.push(doc.id)
        continue
      }

      try {
        const inputBuf = await fs.readFile(filePath)
        const beforeSize = inputBuf.length
        const ext = path.extname(doc.filename).toLowerCase()

        const basePipeline = sharp(inputBuf, { failOn: 'none', limitInputPixels: 268402689 })
          .rotate()
          .resize({
            width: maxDim,
            height: maxDim,
            fit: 'inside',
            withoutEnlargement: true,
          })

        const { data: outBuf, info } = await encodeByExt(basePipeline, ext, quality).toBuffer({
          resolveWithObject: true,
        })

        let updatedAny = false
        const updateData: Record<string, unknown> = {}

        if (outBuf.length < beforeSize) {
          if (keepOriginal) {
            const archived = await archiveOriginalImage(inputBuf, doc.filename)
            if (archived) archivedOriginals += 1
          }
          await writeFileAtomic(filePath, outBuf)
          bytesBefore += beforeSize
          bytesAfter += outBuf.length
          updateData.filesize = outBuf.length
          updateData.width = info.width || doc.width
          updateData.height = info.height || doc.height
          updatedAny = true
        }

        // 同步压缩前端详情页/灯箱实际加载的 large 衍生大图，按原文件扩展名编码避免格式错配
        const largeMeta = doc.sizes?.large
        if (largeMeta?.filename && isSafeFilename(largeMeta.filename)) {
          const largePath = path.join(MEDIA_DIR, largeMeta.filename)
          if (await fileExists(largePath)) {
            const largeBuf = await fs.readFile(largePath)
            if (largeBuf.length > 220 * 1024) {
              const largeExt = path.extname(largeMeta.filename).toLowerCase()
              const largePipeline = sharp(largeBuf, {
                failOn: 'none',
                limitInputPixels: 268402689,
              })
                .rotate()
                .resize({ width: 1440, height: 1920, fit: 'inside', withoutEnlargement: true })
              const { data: optLarge, info: largeInfo } = await encodeByExt(
                largePipeline,
                largeExt,
                quality,
              ).toBuffer({ resolveWithObject: true })
              if (optLarge.length < largeBuf.length) {
                await writeFileAtomic(largePath, optLarge)
                bytesBefore += largeBuf.length
                bytesAfter += optLarge.length
                updateData.sizes = {
                  ...(doc.sizes || {}),
                  large: {
                    ...largeMeta,
                    filesize: optLarge.length,
                    width: largeInfo.width || largeMeta.width,
                    height: largeInfo.height || largeMeta.height,
                  },
                }
                updatedAny = true
              }
            }
          }
        }

        if (updatedAny) {
          await payload.update({
            collection: 'media',
            id: doc.id,
            data: updateData,
            overrideAccess: true,
          })
          processed += 1
        } else {
          skipped += 1
          skippedIds.push(doc.id)
        }
      } catch {
        skipped += 1
        skippedIds.push(doc.id)
      }
    }

    const savedBytes = Math.max(0, bytesBefore - bytesAfter)
    if (processed > 0) {
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'compress_media',
        targetType: 'media',
        targetCount: processed,
        summary: `批量压缩历史媒体图片 ${processed} 张，节省 ${(savedBytes / 1024 / 1024).toFixed(2)} MB`,
      })
    }

    return NextResponse.json({
      ok: true,
      s3Enabled: false,
      processed,
      skipped,
      archivedOriginals,
      bytesBefore,
      bytesAfter,
      savedBytes: Math.max(0, bytesBefore - bytesAfter),
      attemptedIds,
      skippedIds,
      remainingHint: Math.max(0, res.totalDocs - attemptedIds.length),
    })
  } catch (error) {
    console.error('[admin/compress-media] 批量压缩失败:', error)
    return NextResponse.json({ error: '图片压缩执行失败' }, { status: 500 })
  } finally {
    compressInFlight = false
  }
}
