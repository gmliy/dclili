import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import type { Where } from 'payload'

import { detectImageMimeFromBuffer, getEffectiveImageSettings, optimizeImageBuffer } from '@/lib/imageOptimizer'
import { createNotification } from '@/lib/notifications'
import { getPayloadClient } from '@/lib/payload'
import { sendAdminAlert } from '@/lib/webhook'
import type { Gallery, Media } from '@/payload-types'
import { toSlug } from '@/utils/slugify'

const execFileAsync = promisify(execFile)

const ARCHIVE_EXTS = ['.tar.gz', '.tgz', '.zip', '.tar', '.7z', '.rar'] as const
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'] as const
const MAX_IMPORT_IMAGES = Math.min(
  2000,
  Math.max(50, Number.parseInt(process.env.GALLERY_IMPORT_MAX_IMAGES || '500', 10) || 500),
)
const MAX_ARCHIVE_ENTRIES = 2500
const MAX_SINGLE_ARCHIVE_FILE_BYTES = 50 * 1024 * 1024 // 50MB
const MAX_TOTAL_ARCHIVE_UNCOMPRESSED_BYTES = 2 * 1024 * 1024 * 1024 // 2GB
const MAX_ARCHIVE_COMPRESSION_RATIO = 80

function assertSafeArchiveEntryPath(rawEntryPath: string): void {
  const entry = rawEntryPath.replace(/\\/g, '/')
  if (!entry || entry.includes('\0')) {
    throw new Error('压缩包包含非法空路径或空字节条目，已拦截')
  }
  if (entry.startsWith('/') || /^[a-zA-Z]:\//.test(entry)) {
    throw new Error(`压缩包包含绝对路径条目（${entry.slice(0, 80)}），疑似路径穿越攻击，已拦截`)
  }
  const parts = entry.split('/')
  if (parts.some((seg) => seg === '..')) {
    throw new Error(`压缩包包含上级目录跳转条目（${entry.slice(0, 80)}），疑似 Zip Slip 攻击，已拦截`)
  }
}

/**
 * 解压前强制校验归档目录头，防止 Zip Slip（路径穿越/软链）与 Zip Bomb（条目数/体积/高压缩比爆炸）。
 */
async function validateArchiveBeforeExtract(archivePath: string, ext: string): Promise<void> {
  if (ext === '.zip') {
    const pyScript = `
import json, sys, zipfile
zf = zipfile.ZipFile(sys.argv[1])
infos = zf.infolist()
out = []
for i in infos:
    mode = (i.external_attr >> 16) & 0o170000
    is_symlink = (mode == 0o120000)
    out.append([i.filename, i.file_size, i.compress_size, is_symlink])
print(json.dumps(out))
`
    try {
      const { stdout } = await execFileAsync('python3', ['-c', pyScript, archivePath], {
        timeout: 60_000,
        maxBuffer: 20 * 1024 * 1024,
      })
      const entries = JSON.parse(stdout) as Array<[string, number, number, boolean]>
      if (entries.length > MAX_ARCHIVE_ENTRIES) {
        throw new Error(`压缩包条目数（${entries.length}）超过安全上限（${MAX_ARCHIVE_ENTRIES}），已拦截`)
      }
      let totalUncompressed = 0
      for (const [name, fileSize, compressSize, isSymlink] of entries) {
        assertSafeArchiveEntryPath(name)
        if (isSymlink) {
          throw new Error(`压缩包包含符号链接条目（${name.slice(0, 80)}），已拦截`)
        }
        if (fileSize > MAX_SINGLE_ARCHIVE_FILE_BYTES) {
          throw new Error(
            `压缩包单文件体积超过 ${Math.round(MAX_SINGLE_ARCHIVE_FILE_BYTES / 1024 / 1024)}MB 安全上限，已拦截`,
          )
        }
        if (fileSize > 1024 * 1024 && compressSize > 0 && fileSize / compressSize > MAX_ARCHIVE_COMPRESSION_RATIO) {
          throw new Error('检测到疑似 Zip Bomb（异常超高压缩比），已拦截')
        }
        totalUncompressed += fileSize
        if (totalUncompressed > MAX_TOTAL_ARCHIVE_UNCOMPRESSED_BYTES) {
          throw new Error('压缩包总解压体积超过 2GB 安全上限，已拦截')
        }
      }
      return
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err
      }
      // python3 不可用时降级用 unzip -Z -t
      const { stdout } = await execFileAsync('unzip', ['-Z', '-l', archivePath], {
        timeout: 60_000,
        maxBuffer: 20 * 1024 * 1024,
      })
      const lines = stdout.split(/\r?\n/).filter((l) => /^[-dlbcpsrwxtST]{10}\s/.test(l))
      if (lines.length > MAX_ARCHIVE_ENTRIES) {
        throw new Error(`压缩包条目数超过安全上限（${MAX_ARCHIVE_ENTRIES}），已拦截`)
      }
      let totalUncompressed = 0
      for (const line of lines) {
        if (line.startsWith('l')) {
          throw new Error('压缩包包含符号链接条目，已拦截')
        }
        const m = line.match(/^\S+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+\S+\s+(.+)$/)
        if (!m) continue
        const size = Number(m[1]) || 0
        const name = m[2]
        assertSafeArchiveEntryPath(name)
        if (size > MAX_SINGLE_ARCHIVE_FILE_BYTES) {
          throw new Error('压缩包单文件体积超过 50MB 安全上限，已拦截')
        }
        totalUncompressed += size
        if (totalUncompressed > MAX_TOTAL_ARCHIVE_UNCOMPRESSED_BYTES) {
          throw new Error('压缩包总解压体积超过 2GB 安全上限，已拦截')
        }
      }
      return
    }
  }

  if (ext === '.tar.gz' || ext === '.tgz' || ext === '.tar') {
    const flag = ext === '.tar' ? '-tvf' : '-tzvf'
    const { stdout } = await execFileAsync('tar', [flag, archivePath], {
      timeout: 60_000,
      maxBuffer: 20 * 1024 * 1024,
    })
    const lines = stdout.split(/\r?\n/).filter((l) => l.trim().length > 0)
    if (lines.length > MAX_ARCHIVE_ENTRIES) {
      throw new Error(`归档条目数（${lines.length}）超过安全上限（${MAX_ARCHIVE_ENTRIES}），已拦截`)
    }
    let totalUncompressed = 0
    for (const line of lines) {
      if (line.startsWith('l') || line.startsWith('h')) {
        throw new Error('归档包含符号链接或硬链接条目，已拦截')
      }
      const m = line.match(/^\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+(.+)$/)
      if (!m) continue
      const size = Number(m[1]) || 0
      const name = m[2]
      assertSafeArchiveEntryPath(name)
      if (size > MAX_SINGLE_ARCHIVE_FILE_BYTES) {
        throw new Error('归档单文件体积超过 50MB 安全上限，已拦截')
      }
      totalUncompressed += size
      if (totalUncompressed > MAX_TOTAL_ARCHIVE_UNCOMPRESSED_BYTES) {
        throw new Error('归档总解压体积超过 2GB 安全上限，已拦截')
      }
    }
    return
  }

  if (ext === '.7z' || ext === '.rar') {
    const cmd = ext === '.7z' ? '7z' : 'unrar'
    const args = ext === '.7z' ? ['l', '-slt', '--', archivePath] : ['lt', '--', archivePath]
    const { stdout } = await execFileAsync(cmd, args, {
      timeout: 60_000,
      maxBuffer: 20 * 1024 * 1024,
    }).catch((err) => {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        throw new Error(`服务器未安装 ${cmd}，请改用 .zip 或 .tar.gz 格式`)
      }
      throw err
    })
    let entryCount = 0
    let totalUncompressed = 0
    for (const line of stdout.split(/\r?\n/)) {
      const pathMatch = line.match(/^\s*(?:Path|Name)\s*[:=]\s*(.+)$/)
      if (pathMatch) {
        const entryName = pathMatch[1].trim()
        if (entryName !== archivePath && entryName !== path.basename(archivePath)) {
          assertSafeArchiveEntryPath(entryName)
          entryCount += 1
          if (entryCount > MAX_ARCHIVE_ENTRIES) {
            throw new Error(`归档条目数超过安全上限（${MAX_ARCHIVE_ENTRIES}），已拦截`)
          }
        }
      }
      if (/^\s*Type\s*:\s*.*Link/i.test(line) || /^\s*Attributes\s*=\s*.*L/i.test(line)) {
        throw new Error('归档包含符号链接条目，已拦截')
      }
      const sizeMatch = line.match(/^\s*Size\s*[:=]\s*(\d+)\s*$/)
      if (sizeMatch) {
        const size = Number(sizeMatch[1]) || 0
        if (size > MAX_SINGLE_ARCHIVE_FILE_BYTES) {
          throw new Error('归档单文件体积超过 50MB 安全上限，已拦截')
        }
        totalUncompressed += size
        if (totalUncompressed > MAX_TOTAL_ARCHIVE_UNCOMPRESSED_BYTES) {
          throw new Error('归档总解压体积超过 2GB 安全上限，已拦截')
        }
      }
    }
  }
}

export function getImportRootDir(): string {
  const configured = process.env.GALLERY_IMPORT_DIR?.trim()
  if (configured) {
    return path.resolve(configured)
  }
  return path.resolve(process.cwd(), 'imports')
}

export function getArchiveExt(filename: string): string | null {
  const lower = filename.toLowerCase()
  for (const ext of ARCHIVE_EXTS) {
    if (lower.endsWith(ext)) return ext
  }
  return null
}

export function isImageExt(filename: string): boolean {
  const lower = filename.toLowerCase()
  return IMAGE_EXTS.some((ext) => lower.endsWith(ext))
}

async function extractArchive(archivePath: string, ext: string, destDir: string): Promise<void> {
  await validateArchiveBeforeExtract(archivePath, ext)
  if (ext === '.zip') {
    try {
      await execFileAsync('unzip', ['-qq', '-o', archivePath, '-d', destDir], {
        timeout: 600_000,
        maxBuffer: 20 * 1024 * 1024,
      })
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') {
        await execFileAsync(
          'python3',
          [
            '-c',
            'import os, sys, zipfile; zf = zipfile.ZipFile(sys.argv[1]); root = os.path.realpath(sys.argv[2]); [zf.extract(m, root) for m in zf.infolist() if os.path.realpath(os.path.join(root, m.filename)).startswith(root + os.sep)]',
            archivePath,
            destDir,
          ],
          { timeout: 600_000 },
        )
        return
      }
      throw err
    }
  }

  if (ext === '.tar.gz' || ext === '.tgz') {
    await execFileAsync(
      'tar',
      ['-xzf', archivePath, '--no-same-owner', '--no-same-permissions', '-C', destDir],
      { timeout: 600_000 },
    )
    return
  }

  if (ext === '.tar') {
    await execFileAsync(
      'tar',
      ['-xf', archivePath, '--no-same-owner', '--no-same-permissions', '-C', destDir],
      { timeout: 600_000 },
    )
    return
  }

  if (ext === '.7z') {
    try {
      await execFileAsync('7z', ['x', '-y', `-o${destDir}`, archivePath], { timeout: 600_000 })
      return
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        throw new Error(
          '服务器未安装 7z，请先执行 sudo apt-get install -y p7zip-full 或改用 .zip / .tar.gz',
        )
      }
      throw err
    }
  }

  if (ext === '.rar') {
    try {
      await execFileAsync('unrar', ['x', '-y', archivePath, `${destDir}/`], { timeout: 600_000 })
      return
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        try {
          await execFileAsync('7z', ['x', '-y', `-o${destDir}`, archivePath], { timeout: 600_000 })
          return
        } catch {
          throw new Error(
            '服务器未安装 unrar 或 7z，请先执行 sudo apt-get install -y unrar 或改用 .zip / .tar.gz',
          )
        }
      }
      throw err
    }
  }
}

async function collectFilesRecursively(
  dir: string,
  rootRealPath: string,
  out: Array<{ fullPath: string; relPath: string }>,
): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === '__MACOSX' || entry.name.startsWith('._') || entry.name === '.DS_Store') {
      continue
    }
    const fullPath = path.join(dir, entry.name)
    const stat = await fs.lstat(fullPath).catch(() => null)
    if (!stat || stat.isSymbolicLink()) continue

    const real = await fs.realpath(fullPath).catch(() => null)
    if (!real || (!real.startsWith(rootRealPath + path.sep) && real !== rootRealPath)) {
      continue
    }

    if (stat.isDirectory()) {
      await collectFilesRecursively(fullPath, rootRealPath, out)
    } else if (stat.isFile() && stat.size > 12 && stat.size <= MAX_SINGLE_ARCHIVE_FILE_BYTES) {
      out.push({
        fullPath: real,
        relPath: path.relative(rootRealPath, real),
      })
    }
  }
}

type GalleryImportJobStatus = 'queued' | 'extracting' | 'importing' | 'completed' | 'failed'

type GalleryImportJobPublic = {
  id: string
  title: string
  source: 'upload' | 'server'
  status: GalleryImportJobStatus
  stageText: string
  totalImages: number
  processedImages: number
  galleryId: number | null
  gallerySlug: string | null
  adminUrl: string | null
  viewUrl: string | null
  error: string | null
  canRetry: boolean
  createdAt: string
  updatedAt: string
  finishedAt: string | null
}

type GalleryImportTaskInput = {
  userId: number
  title: string
  modelName?: string
  description: string
  galleryType: 'photo' | 'portrait'
  accessLevel: 'public' | 'login' | 'vip'
  freePreviewCount: number
  status: 'published' | 'draft'
  categoryId: number | null
  source: 'upload' | 'server'
  /** 仅 upload 模式使用：由接口落盘的临时目录（任务结束后自动删除） */
  uploadTmpDir?: string
  /** 原始待处理的本地文件/压缩包/目录绝对路径列表 */
  inputPaths: string[]
  /** 仅 server 模式有效：导入成功后是否自动删除服务器源文件 */
  deleteSourceAfterImport?: boolean
}

type InternalJob = GalleryImportJobPublic & {
  task: GalleryImportTaskInput | null
  retryTask: GalleryImportTaskInput | null
}

const MAX_RETAINED_JOBS = 30
const jobs: InternalJob[] = []
const pendingQueue: InternalJob[] = []
let workerRunning = false

function toPublicJob(job: InternalJob): GalleryImportJobPublic {
  return {
    id: job.id,
    title: job.title,
    source: job.source,
    status: job.status,
    stageText: job.stageText,
    totalImages: job.totalImages,
    processedImages: job.processedImages,
    galleryId: job.galleryId,
    gallerySlug: job.gallerySlug,
    adminUrl: job.adminUrl,
    viewUrl: job.viewUrl,
    error: job.error,
    canRetry: Boolean(job.status === 'failed' && job.source === 'server' && job.retryTask),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    finishedAt: job.finishedAt,
  }
}

export function listGalleryImportJobs(): GalleryImportJobPublic[] {
  return jobs.map(toPublicJob)
}

export function hasActiveGalleryImportJobs(): boolean {
  return (
    workerRunning ||
    pendingQueue.length > 0 ||
    jobs.some((job) => job.status === 'queued' || job.status === 'extracting' || job.status === 'importing')
  )
}

export function enqueueGalleryImportJob(input: GalleryImportTaskInput): GalleryImportJobPublic {
  const now = new Date().toISOString()
  const id = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  const job: InternalJob = {
    id,
    title: input.title,
    source: input.source,
    status: 'queued',
    stageText: '已进入后台队列，等待处理...',
    totalImages: 0,
    processedImages: 0,
    galleryId: null,
    gallerySlug: null,
    adminUrl: null,
    viewUrl: null,
    error: null,
    canRetry: false,
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
    task: input,
    retryTask: null,
  }

  jobs.unshift(job)
  if (jobs.length > MAX_RETAINED_JOBS) {
    jobs.length = MAX_RETAINED_JOBS
  }

  pendingQueue.push(job)
  if (!workerRunning) {
    void runWorkerLoop()
  }

  return toPublicJob(job)
}

export function retryGalleryImportJob(
  jobId: string,
  operatorUserId: number,
): { ok: true; job: GalleryImportJobPublic } | { ok: false; error: string } {
  const job = jobs.find((item) => item.id === jobId)
  if (!job) {
    return { ok: false, error: '未找到对应的后台导入任务（可能已过期或服务已重启）' }
  }
  if (job.status !== 'failed') {
    return { ok: false, error: '仅失败的任务支持重试' }
  }
  if (job.source !== 'server' || !job.retryTask) {
    return { ok: false, error: '仅服务器本地导入任务支持一键重试，浏览器上传任务请重新选择文件提交' }
  }

  const nextTask: GalleryImportTaskInput = {
    ...job.retryTask,
    userId: operatorUserId,
    inputPaths: [...job.retryTask.inputPaths],
  }
  job.task = nextTask
  job.retryTask = null
  touchJob(job, {
    status: 'queued',
    stageText: '已重新加入后台队列，等待处理...',
    totalImages: 0,
    processedImages: 0,
    galleryId: null,
    gallerySlug: null,
    adminUrl: null,
    viewUrl: null,
    error: null,
    canRetry: false,
    finishedAt: null,
  })

  pendingQueue.push(job)
  if (!workerRunning) {
    void runWorkerLoop()
  }

  return { ok: true, job: toPublicJob(job) }
}

function touchJob(job: InternalJob, patch: Partial<GalleryImportJobPublic>) {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() })
}

async function runWorkerLoop(): Promise<void> {
  if (workerRunning) return
  workerRunning = true
  try {
    while (pendingQueue.length > 0) {
      const job = pendingQueue.shift()
      if (!job) continue
      await processSingleJob(job)
    }
  } finally {
    workerRunning = false
  }
}

async function processSingleJob(job: InternalJob): Promise<void> {
  const task = job.task
  if (!task) return
  const workTmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dclili-extract-'))
  const createdMediaIds: number[] = []
  let payload: Awaited<ReturnType<typeof getPayloadClient>> | null = null

  try {
    payload = await getPayloadClient()
    const imgSettings = await getEffectiveImageSettings(payload)
    const duplicateStrategy = imgSettings.bulkImportDuplicateStrategy
    const candidateSlug = toSlug(task.title)
    const duplicateWhere: Where = candidateSlug
      ? {
          or: [
            { title: { equals: task.title } },
            { slug: { equals: candidateSlug } },
          ],
        }
      : { title: { equals: task.title } }

    const existingRes = await payload.find({
      collection: 'galleries',
      where: duplicateWhere,
      sort: '-createdAt',
      limit: 1,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, status: true, publishedAt: true } as never,
      overrideAccess: true,
    })
    const existingGallery = (existingRes.docs[0] as Pick<Gallery, 'id' | 'title' | 'slug' | 'status' | 'publishedAt'> | undefined) ?? null

    if (existingGallery && duplicateStrategy === 'skip') {
      const adminUrl = `/admin/collections/galleries/${existingGallery.id}`
      const viewUrl =
        existingGallery.status === 'published' && existingGallery.slug
          ? `/photos/${encodeURIComponent(existingGallery.slug)}`
          : null
      job.retryTask = null
      touchJob(job, {
        status: 'completed',
        stageText: `检测到已存在同名图集「${existingGallery.title}」(ID: ${existingGallery.id})，已按「跳过已存在」策略跳过入库`,
        galleryId: existingGallery.id,
        gallerySlug: existingGallery.slug,
        adminUrl,
        viewUrl,
        canRetry: false,
        finishedAt: new Date().toISOString(),
      })

      await Promise.allSettled([
        createNotification({
          recipientId: task.userId,
          type: 'system',
          title: `图集导入已跳过（已存在）：${task.title.slice(0, 40)}`,
          message: `检测到已存在图集「${existingGallery.title}」(ID: ${existingGallery.id})，按去重策略跳过本次导入。`,
          link: viewUrl || adminUrl,
        }),
      ])
      return
    }

    touchJob(job, {
      status: 'extracting',
      stageText: '正在解压压缩包并扫描有效图片...',
    })

    const discovered: Array<{ fullPath: string; relPath: string }> = []

    for (let idx = 0; idx < task.inputPaths.length; idx += 1) {
      const inputPath = task.inputPaths[idx]
      const stat = await fs.lstat(inputPath).catch(() => null)
      if (!stat || stat.isSymbolicLink()) continue

      if (stat.isDirectory()) {
        const realDir = await fs.realpath(inputPath)
        const dirFiles: Array<{ fullPath: string; relPath: string }> = []
        await collectFilesRecursively(realDir, realDir, dirFiles)
        for (const item of dirFiles) {
          discovered.push({
            fullPath: item.fullPath,
            relPath: `${String(idx).padStart(3, '0')}/${item.relPath}`,
          })
        }
        continue
      }

      if (stat.isFile()) {
        const archiveExt = getArchiveExt(path.basename(inputPath))
        if (archiveExt) {
          const extractSubDir = path.join(workTmpDir, `pack-${String(idx).padStart(3, '0')}`)
          await fs.mkdir(extractSubDir, { recursive: true })
          touchJob(job, {
            stageText: `正在解压：${path.basename(inputPath)}...`,
          })
          await extractArchive(inputPath, archiveExt, extractSubDir)
          const realExtract = await fs.realpath(extractSubDir)
          const packFiles: Array<{ fullPath: string; relPath: string }> = []
          await collectFilesRecursively(realExtract, realExtract, packFiles)
          for (const item of packFiles) {
            discovered.push({
              fullPath: item.fullPath,
              relPath: `${String(idx).padStart(3, '0')}/${item.relPath}`,
            })
          }
        } else {
          const realFile = await fs.realpath(inputPath)
          discovered.push({
            fullPath: realFile,
            relPath: `${String(idx).padStart(5, '0')}-${path.basename(inputPath)}`,
          })
        }
      }
    }

    discovered.sort((a, b) => a.relPath.localeCompare(b.relPath, 'zh-CN', { numeric: true }))

    const imageCandidates: Array<{ fullPath: string; mimetype: string; ext: string }> = []
    for (const entry of discovered) {
      const fh = await fs.open(entry.fullPath, 'r').catch(() => null)
      if (!fh) continue
      try {
        const header = Buffer.alloc(16)
        const { bytesRead } = await fh.read(header, 0, 16, 0)
        if (bytesRead >= 12) {
          const detected = detectImageMimeFromBuffer(header)
          if (detected) {
            imageCandidates.push({
              fullPath: entry.fullPath,
              mimetype: detected.mimetype,
              ext: detected.ext,
            })
          }
        }
      } finally {
        await fh.close()
      }
    }

    if (imageCandidates.length === 0) {
      throw new Error('未检测到有效图片（支持 JPG / PNG / WebP / GIF / AVIF）')
    }
    if (imageCandidates.length > MAX_IMPORT_IMAGES) {
      throw new Error(
        `单次图集导入最多支持 ${MAX_IMPORT_IMAGES} 张图片（当前检测到 ${imageCandidates.length} 张），请分批导入或调整 GALLERY_IMPORT_MAX_IMAGES`,
      )
    }

    touchJob(job, {
      status: 'importing',
      totalImages: imageCandidates.length,
      processedImages: 0,
      stageText: `已识别 ${imageCandidates.length} 张图片，正在逐张优化入库...`,
    })

    let validCategoryId: number | null = null
    if (task.categoryId && Number.isInteger(task.categoryId) && task.categoryId > 0) {
      const cat = await payload
        .findByID({ collection: 'categories', id: task.categoryId, depth: 0, overrideAccess: true })
        .catch(() => null)
      if (cat) validCategoryId = task.categoryId
    }

    const stamp = Date.now()
    let totalSavedBytes = 0

    for (let i = 0; i < imageCandidates.length; i += 1) {
      const item = imageCandidates[i]
      const rawBuffer = await fs.readFile(item.fullPath)
      const optimized = await optimizeImageBuffer(rawBuffer, item.mimetype, item.ext, {
        enabled: imgSettings.autoCompress,
        maxDimension: imgSettings.maxDimension,
        quality: imgSettings.webpQuality,
        keepOriginal: imgSettings.keepOriginal,
        filenameHint: path.basename(item.fullPath),
      })
      totalSavedBytes += Math.max(0, optimized.originalBytes - optimized.optimizedBytes)

      const initialLevel =
        task.status === 'draft'
          ? 'private'
          : task.accessLevel === 'public' || i === 0 || i < task.freePreviewCount
            ? 'public'
            : task.accessLevel

      const mediaDoc = (await payload.create({
        collection: 'media',
        data: {
          alt: `${task.title} - 图 ${i + 1}`,
          accessLevel: initialLevel,
        },
        file: {
          data: optimized.buffer,
          mimetype: optimized.mimetype,
          name: `gallery-${stamp}-${i + 1}.${optimized.ext}`,
          size: optimized.buffer.length,
        },
        context: { skipImageOptimizer: true },
        overrideAccess: true,
      })) as Media

      createdMediaIds.push(mediaDoc.id)
      touchJob(job, {
        processedImages: i + 1,
        stageText: `正在入库图片 (${i + 1} / ${imageCandidates.length})...`,
      })
    }

    const isOverwrite = Boolean(existingGallery && duplicateStrategy === 'overwrite')
    touchJob(job, {
      stageText: isOverwrite
        ? `图片入库完毕，正在覆盖更新已有图集 (ID: ${existingGallery!.id})...`
        : '图片入库完毕，正在创建图集记录...',
    })

    const savedGallery = isOverwrite
      ? await payload.update({
          collection: 'galleries',
          id: existingGallery!.id,
          data: {
            title: task.title,
            ...(task.modelName ? { modelName: task.modelName } : {}),
            author: task.userId,
            coverImage: createdMediaIds[0],
            description: task.description,
            galleryType: task.galleryType,
            images: createdMediaIds.map((mediaId) => ({ image: mediaId })),
            ...(validCategoryId ? { categories: [validCategoryId] } : {}),
            accessLevel: task.accessLevel,
            freePreviewCount: task.freePreviewCount,
            status: task.status,
            ...(task.status === 'published' && !existingGallery!.publishedAt
              ? { publishedAt: new Date().toISOString() }
              : {}),
          },
          context: { skipMediaAccessSync: true, skipApprovalNotification: true },
          overrideAccess: true,
        })
      : await payload.create({
          collection: 'galleries',
          data: {
            title: task.title,
            slug: '',
            ...(task.modelName ? { modelName: task.modelName } : {}),
            author: task.userId,
            coverImage: createdMediaIds[0],
            description: task.description,
            galleryType: task.galleryType,
            images: createdMediaIds.map((mediaId) => ({ image: mediaId })),
            ...(validCategoryId ? { categories: [validCategoryId] } : {}),
            accessLevel: task.accessLevel,
            freePreviewCount: task.freePreviewCount,
            status: task.status,
            ...(task.status === 'published' ? { publishedAt: new Date().toISOString() } : {}),
          },
          context: { skipMediaAccessSync: true, skipApprovalNotification: true },
          overrideAccess: true,
        })

    // 若为服务器本地导入且勾选了“导入完成后删除源文件”，仅清理 IMPORT_ROOT 内的源文件
    if (task.source === 'server' && task.deleteSourceAfterImport) {
      const importRoot = await fs.realpath(/* turbopackIgnore: true */ getImportRootDir()).catch(() => null)
      if (importRoot) {
        for (const srcPath of task.inputPaths) {
          const realSrc = await fs.realpath(srcPath).catch(() => null)
          if (realSrc && realSrc.startsWith(importRoot + path.sep)) {
            await fs.rm(realSrc, { recursive: true, force: true }).catch(() => {})
          }
        }
      }
    }

    const adminUrl = `/admin/collections/galleries/${savedGallery.id}`
    const viewUrl =
      task.status === 'published' ? `/photos/${encodeURIComponent(savedGallery.slug)}` : null

    job.retryTask = null
    touchJob(job, {
      status: 'completed',
      stageText: `${isOverwrite ? `已覆盖更新图集 (ID: ${savedGallery.id})` : '全部完成'}，共导入 ${createdMediaIds.length} 张图片${totalSavedBytes > 1024 ? `（自动压缩节省 ${(totalSavedBytes / 1024 / 1024).toFixed(1)} MB）` : ''}${task.source === 'upload' || task.deleteSourceAfterImport ? '，已自动清理源压缩包' : ''}`,
      galleryId: savedGallery.id,
      gallerySlug: savedGallery.slug,
      adminUrl,
      viewUrl,
      canRetry: false,
      finishedAt: new Date().toISOString(),
    })

    await Promise.allSettled([
      createNotification({
        recipientId: task.userId,
        type: 'system',
        title: `${isOverwrite ? '图集覆盖更新完成' : '图集后台导入完成'}：${task.title.slice(0, 40)}`,
        message: `共成功${isOverwrite ? '覆盖替换' : '导入'} ${createdMediaIds.length} 张图片。`,
        link: viewUrl || adminUrl,
      }),
      sendAdminAlert({
        title: `${isOverwrite ? '图集覆盖更新完成' : '图集后台导入完成'}：${task.title}`,
        message: `共${isOverwrite ? '覆盖替换' : '导入'} ${createdMediaIds.length} 张图片（来源：${task.source === 'server' ? '服务器本地文件' : '浏览器上传'}）`,
        link: viewUrl || adminUrl,
      }),
    ])
  } catch (err) {
    if (payload && createdMediaIds.length > 0) {
      const CLEANUP_BATCH_SIZE = 5
      for (let i = 0; i < createdMediaIds.length; i += CLEANUP_BATCH_SIZE) {
        const batch = createdMediaIds.slice(i, i + CLEANUP_BATCH_SIZE)
        await Promise.all(
          batch.map((id) =>
            payload!.delete({ collection: 'media', id, overrideAccess: true }).catch(() => {}),
          ),
        )
      }
    }
    const errMsg = err instanceof Error ? err.message : '后台解压或入库失败'
    console.error(`[galleryImportQueue] job ${job.id} failed:`, err)
    const canRetry = task.source === 'server'
    job.retryTask = canRetry ? { ...task, inputPaths: [...task.inputPaths] } : null
    touchJob(job, {
      status: 'failed',
      stageText: '任务执行失败',
      error: errMsg,
      canRetry,
      finishedAt: new Date().toISOString(),
    })

    await Promise.allSettled([
      createNotification({
        recipientId: task.userId,
        type: 'system',
        title: `图集后台导入失败：${task.title.slice(0, 40)}`,
        message: errMsg.slice(0, 200),
        link: '/admin/batch?tab=bulk',
      }),
      sendAdminAlert({
        title: `图集后台导入失败：${task.title}`,
        message: errMsg.slice(0, 200),
        link: '/admin/batch?tab=bulk',
      }),
    ])
  } finally {
    job.task = null
    await fs.rm(workTmpDir, { recursive: true, force: true }).catch(() => {})
    if (task.uploadTmpDir) {
      await fs.rm(task.uploadTmpDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}
