import { createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { NextResponse } from 'next/server'

import {
  enqueueGalleryImportJob,
  getImportRootDir,
  listGalleryImportJobs,
  retryGalleryImportJob,
} from '@/lib/galleryImportQueue'
import { recordAdminAudit } from '@/lib/auditLog'
import { getEffectiveImageSettings } from '@/lib/imageOptimizer'
import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'

export const dynamic = 'force-dynamic'

const MAX_SINGLE_UPLOAD_BYTES = 500 * 1024 * 1024 // 500MB
const MAX_TOTAL_UPLOAD_BYTES = 1024 * 1024 * 1024 // 1GB

async function writeWebFileToDisk(
  file: File,
  destPath: string,
  remainingTotalBytes: number,
): Promise<number> {
  const maxAllowed = Math.min(MAX_SINGLE_UPLOAD_BYTES, remainingTotalBytes)
  let written = 0
  const limiter = new Transform({
    transform(chunk, _enc, cb) {
      written += chunk.length
      if (written > maxAllowed) {
        cb(new Error('UPLOAD_SIZE_EXCEEDED'))
        return
      }
      cb(null, chunk)
    },
  })
  const webStream = file.stream() as unknown as import('node:stream/web').ReadableStream
  const nodeReadable = Readable.fromWeb(webStream)
  await pipeline(nodeReadable, limiter, createWriteStream(destPath))
  return written
}

async function resolveValidCategoryId(
  rawInput: unknown,
): Promise<{ ok: true; categoryId: number | null } | { ok: false; error: string }> {
  if (rawInput === undefined || rawInput === null || String(rawInput).trim() === '') {
    return { ok: true, categoryId: null }
  }
  const parsed = Number(rawInput)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return { ok: false, error: '所选分类参数无效' }
  }
  const payload = await getPayloadClient()
  const cat = await payload
    .findByID({ collection: 'categories', id: parsed, depth: 0, select: {}, overrideAccess: true })
    .catch(() => null)
  if (!cat) {
    return { ok: false, error: '所选分类不存在或已被删除，请刷新后重试' }
  }
  return { ok: true, categoryId: parsed }
}

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser()
    if (!user) {
      return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
    }
    if (user.role !== 'admin') {
      return NextResponse.json(
        { error: '仅管理员可查看导入任务' },
        { status: 403, headers: PRIVATE_NO_STORE },
      )
    }

    const rate = checkRateLimit(request, 'admin:bulk-gallery:get', {
      limit: 180,
      windowMs: 10 * 60 * 1000,
      keySuffix: `u:${user.id}`,
    })
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds)
    }

    return NextResponse.json(
      {
        ok: true,
        importRoot: 'imports',
        jobs: listGalleryImportJobs(),
      },
      { headers: PRIVATE_NO_STORE },
    )
  } catch (err) {
    console.error('[admin/bulk-gallery GET] error:', err)
    return NextResponse.json(
      { error: '获取图集导入任务失败，请稍后重试' },
      { status: 500, headers: PRIVATE_NO_STORE },
    )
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
    return NextResponse.json({ error: '仅管理员可执行此操作' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:bulk-gallery', {
    limit: 30,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const contentType = request.headers.get('content-type') || ''

    // 模式 A：从服务器本地 ./imports 目录直接选择压缩包 / 文件夹 / 图片进行后台导入
    if (contentType.includes('application/json')) {
      const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as {
        action?: 'retry'
        jobId?: string
        title?: string
        modelName?: string
        description?: string
        galleryType?: 'photo' | 'portrait'
        accessLevel?: 'public' | 'login' | 'vip'
        freePreviewCount?: number
        status?: 'published' | 'draft'
        categoryId?: number | null
        paths?: string[]
        deleteSourceAfterImport?: boolean
      }

      if (body.action === 'retry') {
        const jobId = String(typeof body.jobId === 'string' ? body.jobId : '').trim()
        if (!jobId) {
          return NextResponse.json({ error: '缺少任务 ID' }, { status: 400 })
        }
        const retried = retryGalleryImportJob(jobId, user.id)
        if (!retried.ok) {
          return NextResponse.json({ error: retried.error }, { status: 400 })
        }
        await recordAdminAudit({
          operator: user,
          action: 'bulk_gallery_retry',
          targetType: 'galleries',
          targetCount: 1,
          summary: `重试服务器图集导入任务「${retried.job.title}」（${jobId}）`,
        })
        return NextResponse.json(
          {
            ok: true,
            job: retried.job,
            message: '已重新加入后台导入队列，请稍候查看进度。',
          },
          { status: 202 },
        )
      }

      const title = (typeof body.title === 'string' ? body.title : '').trim()
      if (title.length < 2 || title.length > 120) {
        return NextResponse.json({ error: '图集标题长度需在 2 到 120 个字符之间' }, { status: 400 })
      }

      const relPaths = Array.isArray(body.paths)
        ? body.paths.map((p) => String(p || '').trim()).filter(Boolean)
        : []
      if (relPaths.length === 0) {
        return NextResponse.json({ error: '请至少选择一个服务器文件、压缩包或文件夹' }, { status: 400 })
      }
      if (relPaths.length > 500) {
        return NextResponse.json({ error: '单次最多选择 500 个服务器路径' }, { status: 400 })
      }
      if (relPaths.some((p) => p.length > 512 || p.includes('\0'))) {
        return NextResponse.json({ error: '包含过长或非法的服务器路径' }, { status: 400 })
      }

      const rootDir = getImportRootDir()
      await fs.mkdir(rootDir, { recursive: true })
      const rootReal = await fs.realpath(rootDir)

      const resolvedPaths: string[] = []
      for (const rel of relPaths) {
        const cleaned = rel.replace(/^\/+/, '')
        const candidate = path.resolve(rootReal, cleaned)
        const real = await fs.realpath(candidate).catch(() => null)
        if (!real || !real.startsWith(rootReal + path.sep)) {
          return NextResponse.json({ error: `非法或不存在的服务器路径：${rel}` }, { status: 400 })
        }
        resolvedPaths.push(real)
      }

      const catCheck = await resolveValidCategoryId(body.categoryId)
      if (!catCheck.ok) {
        return NextResponse.json({ error: catCheck.error }, { status: 400 })
      }

      const job = enqueueGalleryImportJob({
        userId: user.id,
        title,
        modelName: (typeof body.modelName === 'string' ? body.modelName : '').trim().slice(0, 60) || undefined,
        description: (typeof body.description === 'string' ? body.description : '').trim().slice(0, 1000),
        galleryType: body.galleryType === 'photo' ? 'photo' : 'portrait',
        accessLevel:
          body.accessLevel === 'vip' || body.accessLevel === 'login' ? body.accessLevel : 'public',
        freePreviewCount: Math.min(20, Math.max(0, Number(body.freePreviewCount ?? 2) || 0)),
        status: body.status === 'draft' ? 'draft' : 'published',
        categoryId: catCheck.categoryId,
        source: 'server',
        inputPaths: resolvedPaths,
        deleteSourceAfterImport: typeof body.deleteSourceAfterImport === 'boolean' ? body.deleteSourceAfterImport : (await getEffectiveImageSettings()).deleteImportArchiveAfterSuccess,
      })

      await recordAdminAudit({
        operator: user,
        action: 'bulk_gallery_import',
        targetType: 'galleries',
        targetCount: resolvedPaths.length,
        summary: `提交服务器图集导入任务「${title}」（${resolvedPaths.length} 个源路径）`,
      })

      return NextResponse.json(
        {
          ok: true,
          job,
          message: '已加入后台导入队列，现在可以关闭浏览器或锁屏，服务端会自动完成解压与入库。',
        },
        { status: 202 },
      )
    }

    // 模式 B：浏览器（手机/电脑）上传图片或压缩包，流式落盘后立即交由后台队列异步解压入库
    const uploadTmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dclili-upload-'))
    let jobEnqueued = false
    try {
      const formData = await request.formData().catch(() => null)
      if (!formData) {
        await fs.rm(uploadTmpDir, { recursive: true, force: true }).catch(() => {})
        return NextResponse.json({ error: '请求表单格式无效' }, { status: 400 })
      }
      const title = String(formData.get('title') || '').trim()
      const modelName = String(formData.get('modelName') || '').trim().slice(0, 60) || undefined
      const description = String(formData.get('description') || '').trim().slice(0, 1000)
      const galleryType: 'photo' | 'portrait' =
        String(formData.get('galleryType') || 'portrait') === 'photo' ? 'photo' : 'portrait'
      const rawLevel = String(formData.get('accessLevel') || 'public')
      const accessLevel: 'public' | 'login' | 'vip' =
        rawLevel === 'vip' || rawLevel === 'login' ? rawLevel : 'public'
      const status: 'published' | 'draft' =
        String(formData.get('status') || 'published') === 'draft' ? 'draft' : 'published'
      const freePreviewCount = Math.min(
        20,
        Math.max(0, Number.parseInt(String(formData.get('freePreviewCount') || '2'), 10) || 0),
      )
      const rawCat = String(formData.get('categoryId') || '').trim()

      if (title.length < 2 || title.length > 120) {
        await fs.rm(uploadTmpDir, { recursive: true, force: true }).catch(() => {})
        return NextResponse.json({ error: '图集标题长度需在 2 到 120 个字符之间' }, { status: 400 })
      }

      const catCheck = await resolveValidCategoryId(rawCat)
      if (!catCheck.ok) {
        await fs.rm(uploadTmpDir, { recursive: true, force: true }).catch(() => {})
        return NextResponse.json({ error: catCheck.error }, { status: 400 })
      }

      const rawFiles = formData
        .getAll('images')
        .filter((entry): entry is File => entry instanceof File && entry.size > 0)

      if (rawFiles.length === 0) {
        await fs.rm(uploadTmpDir, { recursive: true, force: true }).catch(() => {})
        return NextResponse.json({ error: '请至少选择 1 张图片或 1 个压缩包' }, { status: 400 })
      }
      if (rawFiles.length > 2000) {
        await fs.rm(uploadTmpDir, { recursive: true, force: true }).catch(() => {})
        return NextResponse.json({ error: '单次最多上传 2000 个文件，大批量图片建议打包为 ZIP 后上传' }, { status: 400 })
      }

      const savedPaths: string[] = []
      let totalUploadedBytes = 0
      for (let i = 0; i < rawFiles.length; i += 1) {
        const file = rawFiles[i]
        const remaining = MAX_TOTAL_UPLOAD_BYTES - totalUploadedBytes
        if (remaining <= 0) {
          await fs.rm(uploadTmpDir, { recursive: true, force: true }).catch(() => {})
          return NextResponse.json(
            { error: '单次上传总大小超过 1GB 上限，请改用服务器本地导入目录' },
            { status: 413 },
          )
        }
        const safeName = path
          .basename(file.name || `file-${i}`)
          .replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')
          .slice(-120)
        const destPath = path.join(uploadTmpDir, `${String(i).padStart(5, '0')}-${safeName}`)
        try {
          totalUploadedBytes += await writeWebFileToDisk(file, destPath, remaining)
        } catch (uploadErr) {
          await fs.rm(uploadTmpDir, { recursive: true, force: true }).catch(() => {})
          if (uploadErr instanceof Error && uploadErr.message === 'UPLOAD_SIZE_EXCEEDED') {
            return NextResponse.json(
              { error: '单文件超过 500MB 或总上传体积超过 1GB 上限，请改用服务器本地导入目录' },
              { status: 413 },
            )
          }
          throw uploadErr
        }
        savedPaths.push(destPath)
      }

      const job = enqueueGalleryImportJob({
        userId: user.id,
        title,
        modelName,
        description,
        galleryType,
        accessLevel,
        freePreviewCount,
        status,
        categoryId: catCheck.categoryId,
        source: 'upload',
        uploadTmpDir,
        inputPaths: savedPaths,
      })
      jobEnqueued = true

      await recordAdminAudit({
        operator: user,
        action: 'bulk_gallery_import',
        targetType: 'galleries',
        targetCount: savedPaths.length,
        summary: `提交上传图集导入任务「${title}」（${savedPaths.length} 个上传文件）`,
      })

      return NextResponse.json(
        {
          ok: true,
          job,
          message: '文件已传至服务器并加入后台队列，现在可以安全关闭浏览器，服务端会自动完成解压与入库。',
        },
        { status: 202 },
      )
    } catch (uploadErr) {
      if (!jobEnqueued) {
        await fs.rm(uploadTmpDir, { recursive: true, force: true }).catch(() => {})
      }
      throw uploadErr
    }
  } catch (err) {
    console.error('[admin/bulk-gallery] error:', err)
    return NextResponse.json({ error: '提交图集后台导入任务失败，请稍后重试' }, { status: 500 })
  }
}
