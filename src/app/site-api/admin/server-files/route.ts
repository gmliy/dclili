import fs from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'

import { getArchiveExt, getImportRootDir, isImageExt } from '@/lib/galleryImportQueue'
import { getCurrentUser } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可浏览服务器导入目录' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'admin:server-files:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rootDir = getImportRootDir()
    await fs.mkdir(rootDir, { recursive: true })
    const rootReal = await fs.realpath(rootDir)

    const { searchParams } = new URL(request.url)
    const rawRel = (searchParams.get('dir') || '').trim().replace(/^\/+/, '')
    if (rawRel.length > 512 || rawRel.includes('\0')) {
      return NextResponse.json({ error: '非法目录路径' }, { status: 400, headers: ADMIN_NO_STORE_HEADERS })
    }

    const candidate = path.resolve(rootReal, rawRel)
    const targetReal = await fs.realpath(candidate).catch(() => null)
    if (!targetReal || (targetReal !== rootReal && !targetReal.startsWith(rootReal + path.sep))) {
      return NextResponse.json({ error: '非法目录路径' }, { status: 400, headers: ADMIN_NO_STORE_HEADERS })
    }

    const dirEntries = await fs.readdir(targetReal, { withFileTypes: true })
    const items: Array<{
      name: string
      relPath: string
      kind: 'folder' | 'archive' | 'image'
      size: number
      mtime: string
    }> = []

    for (const entry of dirEntries) {
      if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue
      const fullPath = path.join(targetReal, entry.name)
      const stat = await fs.lstat(fullPath).catch(() => null)
      if (!stat || stat.isSymbolicLink()) continue

      const relPath = path.relative(rootReal, fullPath).split(path.sep).join('/')
      if (stat.isDirectory()) {
        items.push({
          name: entry.name,
          relPath,
          kind: 'folder',
          size: 0,
          mtime: stat.mtime.toISOString(),
        })
      } else if (stat.isFile()) {
        if (getArchiveExt(entry.name)) {
          items.push({
            name: entry.name,
            relPath,
            kind: 'archive',
            size: stat.size,
            mtime: stat.mtime.toISOString(),
          })
        } else if (isImageExt(entry.name)) {
          items.push({
            name: entry.name,
            relPath,
            kind: 'image',
            size: stat.size,
            mtime: stat.mtime.toISOString(),
          })
        }
      }
    }

    const kindRank = { folder: 0, archive: 1, image: 2 }
    items.sort((a, b) => {
      if (kindRank[a.kind] !== kindRank[b.kind]) return kindRank[a.kind] - kindRank[b.kind]
      return a.name.localeCompare(b.name, 'zh-CN', { numeric: true })
    })

    const currentRel = targetReal === rootReal ? '' : path.relative(rootReal, targetReal).split(path.sep).join('/')
    const parentRel =
      currentRel === '' ? null : path.posix.dirname(currentRel) === '.' ? '' : path.posix.dirname(currentRel)

    return NextResponse.json({
      ok: true,
      rootDir: 'imports',
      currentDir: currentRel,
      parentDir: parentRel,
      items,
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[admin/server-files] error:', err)
    return NextResponse.json({ error: '读取服务器导入目录失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}
