import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { Payload } from 'payload'
import sharp from 'sharp'

sharp.cache({ memory: 20, files: 10, items: 40 })
sharp.concurrency(Math.min(2, Math.max(1, os.cpus().length)))

import type { SiteSetting } from '@/payload-types'

export function detectImageMimeFromBuffer(buf: Buffer): { mimetype: string; ext: string } | null {
  if (buf.length < 12) return null
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimetype: 'image/jpeg', ext: 'jpg' }
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mimetype: 'image/png', ext: 'png' }
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { mimetype: 'image/gif', ext: 'gif' }
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimetype: 'image/webp', ext: 'webp' }
  }
  const box = buf.subarray(4, 12).toString('ascii')
  if (box === 'ftypavif' || box === 'ftypavis' || box === 'ftypmif1') {
    return { mimetype: 'image/avif', ext: 'avif' }
  }
  return null
}

/**
 * 结合文件魔数与浏览器声明的 MIME 校验图片：
 * - 允许移动端/WebView 上报空字符串、application/octet-stream 或 image/jpg
 * - 若浏览器明确声明了非通用类型且与魔数不符，仍拦截防伪造
 */
export function resolveValidatedImageMime(
  buf: Buffer,
  declaredMime?: string | null,
): { mimetype: string; ext: string } | null {
  const detected = detectImageMimeFromBuffer(buf)
  if (!detected) return null

  const rawDeclared = (declaredMime || '').trim().toLowerCase()
  if (!rawDeclared || rawDeclared === 'application/octet-stream') {
    return detected
  }

  const normalizedDeclared = rawDeclared === 'image/jpg' ? 'image/jpeg' : rawDeclared
  if (normalizedDeclared !== detected.mimetype) {
    return null
  }
  return detected
}

type EffectiveImageSettings = {
  autoCompress: boolean
  maxDimension: number
  webpQuality: number
  keepOriginal: boolean
  deleteImportArchiveAfterSuccess: boolean
  bulkImportDuplicateStrategy: 'skip' | 'overwrite'
}

function getImageMaxDimension(): number {
  const raw = Number(process.env.IMAGE_MAX_DIMENSION ?? 2400)
  if (!Number.isFinite(raw)) return 2400
  return Math.min(Math.max(Math.floor(raw), 800), 4096)
}

function getImageWebpQuality(): number {
  const raw = Number(process.env.IMAGE_WEBP_QUALITY ?? 80)
  if (!Number.isFinite(raw)) return 80
  return Math.min(Math.max(Math.floor(raw), 50), 95)
}

export function getOriginalsArchiveDir(): string {
  const configured = process.env.MEDIA_ORIGINALS_DIR?.trim()
  if (configured) return path.resolve(configured)
  return path.resolve(process.cwd(), 'media-originals')
}

export async function getEffectiveImageSettings(
  payloadInstance?: Payload,
): Promise<EffectiveImageSettings> {
  let settings: Partial<SiteSetting> | null = null
  try {
    const { getSiteSettings } = await import('./payload')
    settings = await getSiteSettings()
  } catch {
    if (payloadInstance) {
      try {
        settings = (await payloadInstance.findGlobal({
          slug: 'site-settings',
          depth: 0,
          overrideAccess: true,
        })) as Partial<SiteSetting> | null
      } catch {
        settings = null
      }
    } else {
      settings = null
    }
  }

  const rawDim = Number(settings?.imageMaxDimension ?? getImageMaxDimension())
  const rawQual = Number(settings?.imageWebpQuality ?? getImageWebpQuality())

  return {
    autoCompress: settings?.imageAutoCompress !== false,
    maxDimension: Number.isFinite(rawDim) ? Math.min(Math.max(Math.floor(rawDim), 800), 4096) : 2400,
    webpQuality: Number.isFinite(rawQual) ? Math.min(Math.max(Math.floor(rawQual), 50), 95) : 80,
    keepOriginal: settings?.imageKeepOriginal === true,
    deleteImportArchiveAfterSuccess: settings?.deleteImportArchiveAfterSuccess !== false,
    bulkImportDuplicateStrategy:
      settings?.bulkImportDuplicateStrategy === 'overwrite' ? 'overwrite' : 'skip',
  }
}

function sanitizeArchiveName(name: string): string {
  const base = path.basename(name || 'image').replace(/[^a-zA-Z0-9._-]+/g, '_')
  return base.slice(0, 120) || 'image'
}

/**
 * 若后台开启了「保留未压缩原图备份」，将原始图片归档到 ./media-originals/YYYY-MM/ 目录
 */
export async function archiveOriginalImage(buffer: Buffer, filenameHint: string): Promise<string | null> {
  try {
    const now = new Date()
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const dir = path.join(getOriginalsArchiveDir(), ym)
    await fs.mkdir(dir, { recursive: true })
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${sanitizeArchiveName(filenameHint)}`
    const dest = path.join(dir, safeName)
    await fs.writeFile(dest, buffer)
    return dest
  } catch (err) {
    console.warn('[imageOptimizer] 原图归档失败（不影响正常入库）:', err instanceof Error ? err.message : err)
    return null
  }
}

type OptimizedImageResult = {
  buffer: Buffer
  mimetype: string
  ext: string
  originalBytes: number
  optimizedBytes: number
  compressed: boolean
  originalArchivedPath: string | null
}

/**
 * 上传/入库前预压缩图片（读取后台实时配置）：
 * - 若开启 keepOriginal，先将原始未压缩图片归档到 ./media-originals/
 * - 若关闭 autoCompress 或为 GIF 动图，直接原样返回
 * - 自动按 EXIF 方向旋转并剥离冗余相机元数据，长边限幅 + 转 WebP
 */
export async function optimizeImageBuffer(
  input: Buffer,
  mimetype: string,
  ext: string,
  options?: {
    enabled?: boolean
    maxDimension?: number
    quality?: number
    keepOriginal?: boolean
    filenameHint?: string
  },
): Promise<OptimizedImageResult> {
  const originalBytes = input.length
  const enabled = options?.enabled !== false
  const keepOriginal = options?.keepOriginal === true

  if (!enabled || mimetype === 'image/gif') {
    return {
      buffer: input,
      mimetype,
      ext,
      originalBytes,
      optimizedBytes: originalBytes,
      compressed: false,
      originalArchivedPath: null,
    }
  }

  const maxDimension = options?.maxDimension ?? getImageMaxDimension()
  const quality = options?.quality ?? getImageWebpQuality()

  let archivedPath: string | null = null
  if (keepOriginal) {
    archivedPath = await archiveOriginalImage(input, options?.filenameHint || `original.${ext}`)
  }

  try {
    const out = await sharp(input, { failOn: 'none', limitInputPixels: 268402689 })
      .rotate()
      .resize({
        width: maxDimension,
        height: maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality, effort: 4 })
      .toBuffer()

    if (mimetype === 'image/webp' && out.length >= originalBytes) {
      return {
        buffer: input,
        mimetype,
        ext: 'webp',
        originalBytes,
        optimizedBytes: originalBytes,
        compressed: false,
        originalArchivedPath: archivedPath,
      }
    }

    return {
      buffer: out,
      mimetype: 'image/webp',
      ext: 'webp',
      originalBytes,
      optimizedBytes: out.length,
      compressed: true,
      originalArchivedPath: archivedPath,
    }
  } catch (err) {
    console.warn('[imageOptimizer] 预压缩失败，已回退使用原图:', err instanceof Error ? err.message : err)
    return {
      buffer: input,
      mimetype,
      ext,
      originalBytes,
      optimizedBytes: originalBytes,
      compressed: false,
      originalArchivedPath: archivedPath,
    }
  }
}
